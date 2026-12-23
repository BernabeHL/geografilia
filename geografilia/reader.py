"""Background tasks that turn a vector layer into compact columns for the web view."""

import base64
import json
import math
from array import array

from qgis.core import (
    Qgis,
    QgsCoordinateReferenceSystem,
    QgsCoordinateTransform,
    QgsDistanceArea,
    QgsFeatureRequest,
    QgsProject,
    QgsTask,
    QgsVariantUtils,
    QgsVectorLayerFeatureSource,
)
from qgis.PyQt.QtCore import QDate, QDateTime, QMetaType, QTime, QTimeZone, pyqtSignal

MAX_ROWS = 150_000
MAX_POLYGONS = 30_000
GEOMETRY_CHUNK = 400

DATE_TYPES = (QMetaType.Type.QDate, QMetaType.Type.QDateTime)
TEXT_TYPES = (QMetaType.Type.QString, QMetaType.Type.Bool)


def data_crs(layer):
    """CRS used for drawing: the layer's own, or Web Mercator if it is in degrees."""
    crs = layer.crs()
    if crs.isValid() and crs.isGeographic():
        return QgsCoordinateReferenceSystem("EPSG:3857")
    return crs


def _encode(values, typecode):
    return base64.b64encode(array(typecode, values).tobytes()).decode("ascii")


def _to_epoch_ms(value):
    # Wall-clock time is kept as if it were UTC so that no date shifts by a day.
    if isinstance(value, QDate):
        wall = QDateTime(value, QTime(0, 0), QTimeZone.utc())
    else:
        wall = QDateTime(value.date(), value.time(), QTimeZone.utc())
    return float(wall.toMSecsSinceEpoch())


def field_kind(field):
    """How a field can be drawn: num, date, cat, or None if it cannot."""
    if field.isNumeric():
        return "num"
    if field.type() in DATE_TYPES:
        return "date"
    if field.type() in TEXT_TYPES:
        return "cat"
    return None


class LayerTask(QgsTask):
    """Common set-up. Everything touching the layer happens in the main thread."""

    failed = pyqtSignal(str)

    def __init__(self, description, layer):
        super().__init__(description, QgsTask.Flag.CanCancel)
        self.source = QgsVectorLayerFeatureSource(layer)
        self.count = max(0, layer.featureCount())
        self.transform = QgsCoordinateTransform(
            layer.crs(), data_crs(layer), QgsProject.instance()
        )
        self.error = None

    def run(self):
        try:
            return self.work()
        except Exception as error:  # An exception escaping run() would take QGIS down.
            self.error = str(error)
            return False

    def finished(self, result):
        if result:
            self.deliver()
        elif self.error:
            self.failed.emit(self.error)


class AttributeTask(LayerTask):
    done = pyqtSignal(object, list)

    def __init__(self, layer, chosen):
        super().__init__(f"Geografilia: {layer.name()}", layer)
        self.fields = [
            (i, field.name(), layer.attributeDisplayName(i), field_kind(field))
            for i, field in enumerate(layer.fields())
            if field.name() in chosen and field_kind(field)
        ]
        self.geometry_type = layer.geometryType()
        self.meta = {"id": layer.id(), "name": layer.name(), "geom": self._geometry_name()}
        self.area = QgsDistanceArea()
        self.area.setSourceCrs(layer.crs(), QgsProject.instance().transformContext())
        self.area.setEllipsoid(layer.crs().ellipsoidAcronym() or "WGS84")
        self.columns = []

    def _geometry_name(self):
        return {
            Qgis.GeometryType.Point: "point",
            Qgis.GeometryType.Line: "line",
            Qgis.GeometryType.Polygon: "polygon",
        }.get(self.geometry_type, "none")

    def work(self):
        step = max(1, math.ceil(self.count / MAX_ROWS))
        spatial = self.meta["geom"] != "none"
        request = QgsFeatureRequest()
        request.setSubsetOfAttributes([field[0] for field in self.fields])
        if not spatial:
            request.setFlags(Qgis.FeatureRequestFlag.NoGeometry)

        fids, xs, ys, sizes = [], [], [], []
        raw = [[] for _ in self.fields]
        books = [{} for _ in self.fields]
        nan = math.nan
        for position, feature in enumerate(self.source.getFeatures(request)):
            if position % 500 == 0:
                if self.isCanceled():
                    return False
                self.setProgress(100 * position / max(1, self.count))
            if position % step:
                continue
            if len(fids) == MAX_ROWS:  # Databases may not know, or underestimate, their row count.
                self.meta["cut"] = True
                break
            fids.append(float(feature.id()))
            attributes = feature.attributes()
            for slot, (index, _name, _label, kind) in enumerate(self.fields):
                value = attributes[index]
                missing = QgsVariantUtils.isNull(value)
                if kind == "cat":
                    if missing or value == "":
                        raw[slot].append(-1)
                    else:
                        if isinstance(value, bool):
                            value = "Sí" if value else "No"
                        book = books[slot]
                        raw[slot].append(book.setdefault(str(value), len(book)))
                elif missing:
                    raw[slot].append(nan)
                elif kind == "date":
                    raw[slot].append(_to_epoch_ms(value))
                else:
                    raw[slot].append(float(value))
            if spatial:
                self._read_geometry(feature.geometry(), xs, ys, sizes)

        for slot, (_index, name, label, kind) in enumerate(self.fields):
            column = {"key": name, "label": label, "type": kind}
            if kind == "cat":
                column["codes"] = _encode(raw[slot], "i")
                column["dict"] = list(books[slot])
            else:
                column["data"] = _encode(raw[slot], "d")
            self.columns.append(column)
        if self.meta["geom"] in ("line", "polygon"):
            polygon = self.meta["geom"] == "polygon"
            self.columns.append({
                "key": "@size",
                "label": "Superficie (m²)" if polygon else "Longitud (m)",
                "type": "num",
                "data": _encode(sizes, "d"),
            })
        self.meta.update(n=len(fids), total=max(self.count, len(fids)), step=step, fids=_encode(fids, "d"))
        if spatial:
            self.meta.update(x=_encode(xs, "d"), y=_encode(ys, "d"))
        return True

    def _read_geometry(self, geometry, xs, ys, sizes):
        x = y = size = math.nan
        if not geometry.isNull():
            if self.meta["geom"] == "polygon":
                size = self.area.convertAreaMeasurement(
                    self.area.measureArea(geometry), Qgis.AreaUnit.SquareMeters)
            elif self.meta["geom"] == "line":
                size = self.area.convertLengthMeasurement(
                    self.area.measureLength(geometry), Qgis.DistanceUnit.Meters)
            centroid = geometry.centroid()
            if not centroid.isEmpty():
                point = self.transform.transform(centroid.asPoint())
                x, y = point.x(), point.y()
        xs.append(x)
        ys.append(y)
        sizes.append(size)

    def deliver(self):
        self.done.emit(self.meta, self.columns)


class PolygonTask(LayerTask):
    """Simplified outlines of polygons and lines, for the scenes that draw real shapes."""

    done = pyqtSignal(str, list, bool)

    def __init__(self, layer):
        super().__init__(f"Geografilia 3D: {layer.name()}", layer)
        self.layer_id = layer.id()
        extent = layer.extent()
        # Coastlines can be coarse, but a building in a whole city must keep its corners.
        typical = math.sqrt(extent.width() * extent.height() / max(1, self.count))
        self.tolerance = min(max(extent.width(), extent.height()) / 2500, typical / 80)
        self.lines = layer.geometryType() == Qgis.GeometryType.Line
        self.chunks = []

    def work(self):
        request = QgsFeatureRequest()
        request.setNoAttributes()
        request.setLimit(MAX_POLYGONS)
        chunk = []
        for position, feature in enumerate(self.source.getFeatures(request)):
            if position % 100 == 0 and self.isCanceled():
                return False
            geometry = feature.geometry()
            if geometry.isNull():
                continue
            simple = geometry.simplify(self.tolerance)
            if simple.isEmpty():
                simple = geometry
            simple.transform(self.transform)
            simple.convertToMultiType()
            if self.lines:  # Same layout as polygons: one part with a single open ring.
                shapes = [[line] for line in simple.asMultiPolyline()]
            else:
                shapes = simple.asMultiPolygon()
            parts = [
                [[[round(p.x(), 2), round(p.y(), 2)] for p in ring] for ring in part]
                for part in shapes
            ]
            chunk.append({"fid": feature.id(), "parts": parts})
            if len(chunk) == GEOMETRY_CHUNK:
                self.chunks.append(json.dumps(chunk))
                chunk = []
        self.chunks.append(json.dumps(chunk))
        return True

    def deliver(self):
        self.done.emit(self.layer_id, self.chunks, self.count > MAX_POLYGONS)
