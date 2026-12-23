"""Two-way link between QGIS and the page (exposed through QWebChannel)."""

import base64
import json
import os

from qgis.core import (
    Qgis,
    QgsApplication,
    QgsCoordinateTransform,
    QgsMapLayer,
    QgsMessageLog,
    QgsProject,
    QgsSettings,
)
from qgis.PyQt import sip
from qgis.PyQt.QtCore import QObject, QTimer, QUrl, pyqtSignal, pyqtSlot
from qgis.PyQt.QtGui import QDesktopServices, QFontDatabase
from qgis.PyQt.QtWidgets import QFileDialog

from . import layouts
from .reader import AttributeTask, PolygonTask, data_crs, field_kind

FIELDS_PROPERTY = "geografilia/fields"

FILTERS = {
    "png": "Imagen PNG (*.png)",
    "pdf": "Documento PDF (*.pdf)",
    "svg": "Dibujo SVG (*.svg)",
    "html": "Página interactiva (*.html)",
}


class Bridge(QObject):
    layersChanged = pyqtSignal(str)
    fieldsReady = pyqtSignal(str)
    datasetStarted = pyqtSignal(str)
    columnReady = pyqtSignal(str)
    datasetReady = pyqtSignal()
    polygonsReady = pyqtSignal(str, bool)
    selectionChanged = pyqtSignal(str)
    extentChanged = pyqtSignal(str)
    layerEdited = pyqtSignal()
    layoutsReady = pyqtSignal(str)
    composeIn = pyqtSignal(str)
    problem = pyqtSignal(str)

    def __init__(self, iface, parent=None):
        super().__init__(parent)
        self.iface = iface
        self.layer = None
        self.task = None
        self.polygon_task = None
        self.page_ready = False
        self.waiting_layout = None  # asked for before the page could listen
        self.project = QgsProject.instance()
        self.canvas = iface.mapCanvas()

        self.extent_timer = QTimer(self)
        self.extent_timer.setSingleShot(True)
        self.extent_timer.setInterval(180)
        self.extent_timer.timeout.connect(self.send_extent)

        self.layers_timer = QTimer(self)
        self.layers_timer.setSingleShot(True)
        self.layers_timer.setInterval(100)
        self.layers_timer.timeout.connect(self.send_layers)

        # One saved edit can emit several signals: read again once, when they settle.
        self.edit_timer = QTimer(self)
        self.edit_timer.setSingleShot(True)
        self.edit_timer.setInterval(500)
        self.edit_timer.timeout.connect(self.layerEdited)

        self.canvas.extentsChanged.connect(self.extent_timer.start)
        self.project.layersAdded.connect(self._layers_touched)
        self.project.layersRemoved.connect(self._layers_touched)
        self.project.layerWillBeRemoved.connect(self._layer_leaving)

    def shutdown(self):
        self.extent_timer.stop()
        self.layers_timer.stop()
        self.edit_timer.stop()
        self.canvas.extentsChanged.disconnect(self.extent_timer.start)
        self.project.layersAdded.disconnect(self._layers_touched)
        self.project.layersRemoved.disconnect(self._layers_touched)
        self.project.layerWillBeRemoved.disconnect(self._layer_leaving)
        self._drop_layer()

    # ---- QGIS -> page -------------------------------------------------

    def _layers_touched(self, *_args):
        self.layers_timer.start()

    def _layer_leaving(self, layer_id):
        if self.layer is not None and self.layer.id() == layer_id:
            self._drop_layer()

    def _drop_layer(self):
        for task in (self.task, self.polygon_task):
            # The task manager destroys each task as soon as it ends.
            if task is not None and not sip.isdeleted(task):
                task.cancel()
        self.task = self.polygon_task = None
        if self.layer is not None:
            self.layer.selectionChanged.disconnect(self.send_selection)
            self.layer.dataChanged.disconnect(self._layer_edited)
            self.layer.afterCommitChanges.disconnect(self._layer_edited)
            self.layer.subsetStringChanged.disconnect(self._layer_edited)
            self.edit_timer.stop()
            self.layer = None

    def _layer_edited(self):
        self.edit_timer.start()

    def send_layers(self):
        active = self.iface.activeLayer()
        layers = [
            {"id": layer.id(), "name": layer.name(), "n": layer.featureCount()}
            for layer in (node.layer() for node in self.project.layerTreeRoot().findLayers())
            if layer is not None
            and layer.type() == QgsMapLayer.LayerType.VectorLayer and layer.isValid()
        ]
        self.layersChanged.emit(json.dumps({
            "layers": layers,
            "active": active.id() if active is not None else None,
        }))

    def send_selection(self, *_args):
        if self.layer is not None:
            self.selectionChanged.emit(json.dumps(self.layer.selectedFeatureIds()))

    def send_extent(self):
        if self.layer is None:
            return
        transform = QgsCoordinateTransform(
            self.canvas.mapSettings().destinationCrs(), data_crs(self.layer), self.project)
        transform.setBallparkTransformsAreAppropriate(True)
        try:
            box = transform.transformBoundingBox(self.canvas.extent())
        except Exception as error:  # Views reaching beyond the CRS limits cannot be projected.
            self.log(error)
            return
        self.extentChanged.emit(json.dumps(
            [box.xMinimum(), box.yMinimum(), box.xMaximum(), box.yMaximum()]))

    def compose_in(self, layout_name):
        if self.page_ready:
            self.composeIn.emit(layout_name)
        else:
            self.waiting_layout = layout_name

    def _task_failed(self, message):
        self.log(message)
        self.problem.emit(self.tr("No se ha podido leer la capa: {}").format(message))

    def log(self, message):
        QgsMessageLog.logMessage(str(message), "Geografilia", Qgis.MessageLevel.Warning)

    # ---- page -> QGIS -------------------------------------------------

    @pyqtSlot()
    def ready(self):
        self.page_ready = True
        self.send_layers()
        if self.waiting_layout is not None:
            self.composeIn.emit(self.waiting_layout)
            self.waiting_layout = None

    @pyqtSlot(str)
    def load(self, layer_id):
        self._drop_layer()
        layer = self.project.mapLayer(layer_id)
        if layer is None:
            return
        self.layer = layer
        layer.selectionChanged.connect(self.send_selection)
        layer.dataChanged.connect(self._layer_edited)
        layer.afterCommitChanges.connect(self._layer_edited)
        layer.subsetStringChanged.connect(self._layer_edited)
        fields = [
            {"key": field.name(), "label": layer.attributeDisplayName(i),
             "type": field_kind(field), "native": field.typeName()}
            for i, field in enumerate(layer.fields()) if field_kind(field)
        ]
        known = {field["key"] for field in fields}
        saved = json.loads(layer.customProperty(FIELDS_PROPERTY, "[]"))
        self.fieldsReady.emit(json.dumps({
            "id": layer.id(), "name": layer.name(), "n": layer.featureCount(),
            "source": layer.dataProvider().storageType() or layer.providerType(),
            "fields": fields, "chosen": [key for key in saved if key in known],
        }))

    @pyqtSlot(str)
    def read(self, keys):
        """Read only the given fields; the choice is remembered with the layer."""
        layer = self.layer
        if layer is None:
            return
        if self.task is not None and not sip.isdeleted(self.task):
            self.task.cancel()
        layer.setCustomProperty(FIELDS_PROPERTY, keys)
        task = AttributeTask(layer, set(json.loads(keys)))
        task.done.connect(self._send_dataset)
        task.failed.connect(self._task_failed)
        self.task = task
        QgsApplication.taskManager().addTask(task)

    def _send_dataset(self, meta, columns):
        if self.layer is None or self.layer.id() != meta["id"]:
            return
        self.datasetStarted.emit(json.dumps(meta))
        for column in columns:
            self.columnReady.emit(json.dumps(column))
        self.datasetReady.emit()
        self.send_selection()
        self.send_extent()

    @pyqtSlot()
    def loadPolygons(self):
        if self.layer is None:
            return
        task = PolygonTask(self.layer)
        task.done.connect(self._send_polygons)
        task.failed.connect(self._task_failed)
        self.polygon_task = task
        QgsApplication.taskManager().addTask(task)

    def _send_polygons(self, layer_id, chunks, truncated):
        if self.layer is None or self.layer.id() != layer_id:
            return
        if truncated:
            self.problem.emit(self.tr(
                "La capa es muy grande: solo se dibuja la forma de las primeras 30 000 entidades."))
        for position, chunk in enumerate(chunks):
            self.polygonsReady.emit(chunk, position == len(chunks) - 1)

    @pyqtSlot(str)
    def select(self, fids):
        if self.layer is not None:
            self.layer.selectByIds([int(fid) for fid in json.loads(fids)])

    @pyqtSlot()
    def zoomToSelection(self):
        if self.layer is not None and self.layer.selectedFeatureCount():
            self.canvas.zoomToSelected(self.layer)

    @pyqtSlot(str, str, str)
    def save(self, kind, name, content):
        path = self._ask_path(kind, name)
        if path:
            self.write(kind, path, content)

    # ---- print layouts ------------------------------------------------

    @pyqtSlot()
    def listLayouts(self):
        manager = self.project.layoutManager()
        self.layoutsReady.emit(json.dumps({
            "layouts": [layout.name() for layout in manager.printLayouts()],
            "items": layouts.placed_charts(self.project),
            "fonts": [name for name in QFontDatabase.families() if not name.startswith("@")],
        }))

    @pyqtSlot(str, str)
    def compose(self, spec, picture):
        """Put the chart in a print layout, or redraw the one it was sent to before."""
        spec = json.loads(spec)
        manager = self.project.layoutManager()
        if spec["update"]:
            layout = next((layout for layout in manager.printLayouts() if layouts.update_chart(
                layout, spec["update"], spec, picture)), None)
        elif spec["page"]:
            layout, x, y = layouts.new_layout(self.project, spec, self.canvas.extent())
            layouts.add_chart(layout, spec, picture, x, y)
        else:
            layout = manager.layoutByName(spec["layout"])
            if layout is not None:
                layouts.add_chart(layout, spec, picture, *layouts.centre(layout, spec))
        if layout is None:
            self.problem.emit(self.tr("Esa composición ya no existe en el proyecto."))
            return
        self.project.setDirty(True)
        self.iface.openLayoutDesigner(layout)

    @pyqtSlot(str, str)
    def savePdf(self, spec, picture):
        spec = json.loads(spec)
        name = "".join(c if c.isalnum() else "-" for c in spec["values"]["title"].lower())
        path = self._ask_path("pdf", "-".join(filter(None, name.split("-")))[:60] or "grafico")
        if path:
            self.write_pdf(path, spec, picture)

    def write_pdf(self, path, spec, picture):
        if layouts.export_pdf(self.project, spec, picture, path):
            self._saved(path)
        else:
            self.problem.emit(self.tr("No se ha podido guardar: {}").format(path))

    def _ask_path(self, kind, name):
        settings = QgsSettings()
        folder = settings.value("geografilia/folder", os.path.expanduser("~"), type=str)
        path, _selected = QFileDialog.getSaveFileName(
            self.iface.mainWindow(), self.tr("Guardar gráfico"),
            os.path.join(folder, f"{name}.{kind}"), FILTERS[kind])
        if path:
            settings.setValue("geografilia/folder", os.path.dirname(path))
        return path

    def _saved(self, path):
        self.iface.messageBar().pushMessage(
            "Geografilia", self.tr("Guardado en {}").format(path), level=Qgis.MessageLevel.Success)

    def write(self, kind, path, content):
        data = base64.b64decode(content) if kind == "png" else content.encode("utf-8")
        try:
            with open(path, "wb") as handle:
                handle.write(data)
        except OSError as error:
            self.problem.emit(self.tr("No se ha podido guardar: {}").format(error))
            return
        self._saved(path)
        if kind == "html":
            QDesktopServices.openUrl(QUrl.fromLocalFile(path))
