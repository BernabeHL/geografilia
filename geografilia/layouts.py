"""Charts as native print layout items: box, labels and picture that stay editable in QGIS."""

import json
import uuid

from qgis.core import (
    Qgis,
    QgsFillSymbol,
    QgsLayoutExporter,
    QgsLayoutItem,
    QgsLayoutItemLabel,
    QgsLayoutItemMap,
    QgsLayoutItemPage,
    QgsLayoutItemPicture,
    QgsLayoutItemShape,
    QgsLayoutMeasurement,
    QgsLayoutPoint,
    QgsLayoutSize,
    QgsPrintLayout,
    QgsTextFormat,
)
from qgis.PyQt.QtCore import QCoreApplication
from qgis.PyQt.QtGui import QColor, QFont

ID = "geografilia/id"
ROLE = "geografilia/role"
OPTIONS = "geografilia/options"
MARGIN = 10  # mm around the page of a new layout
GAP = 5


def tr(message):
    return QCoreApplication.translate("Geografilia", message)


def _parts(layout):
    """Items placed by the plugin, as {chart id: {role: item}}."""
    charts = {}
    for item in layout.items():
        if isinstance(item, QgsLayoutItem) and item.customProperty(ID):
            charts.setdefault(item.customProperty(ID), {})[item.customProperty(ROLE)] = item
    return charts


def placed_charts(project):
    """Charts already in the project's layouts, with the texts and sizes they have right now."""
    found = []
    for layout in project.layoutManager().printLayouts():
        for chart_id, parts in _parts(layout).items():
            if "box" not in parts or "chart" not in parts:
                continue
            box, picture = parts["box"].rect(), parts["chart"].rect()
            found.append({
                "id": chart_id,
                "layout": layout.name(),
                "size": [box.width(), box.height()],
                "pic": [picture.width(), picture.height()],
                "options": json.loads(parts["box"].customProperty(OPTIONS, "{}")),
                **{role: parts[role].text() if role in parts else ""
                   for role in ("title", "sub", "foot")},
            })
    return found


def _box_symbol(spec):
    frame = spec["frame"]
    return QgsFillSymbol.createSimple({
        "color": spec["fill"] or "0,0,0,0",
        "style": "solid" if spec["fill"] else "no",
        "outline_style": "solid" if frame else "no",
        "outline_color": frame["color"] if frame else "0,0,0,0",
        "outline_width": str(frame["width"] if frame else 0),
        "joinstyle": "round",
    })


def _place(item, x, y, width, height):
    item.attemptMove(QgsLayoutPoint(x, y, Qgis.LayoutUnit.Millimeters))
    item.attemptResize(QgsLayoutSize(width, height, Qgis.LayoutUnit.Millimeters))


def _set_picture(item, kind, data):
    # Embedded in the project: the layout needs neither loose files nor the plugin.
    vector = kind == "svg"
    item.setPicturePath("base64:" + data,
                        Qgis.PictureFormat.SVG if vector else Qgis.PictureFormat.Raster)


def _label(layout, text):
    font = QFont(text["font"])
    font.setBold(text["bold"])
    text_format = QgsTextFormat()
    text_format.setFont(font)
    text_format.setSize(text["pt"])
    text_format.setSizeUnit(Qgis.RenderUnit.Points)
    text_format.setColor(QColor(text["color"]))
    label = QgsLayoutItemLabel(layout)
    label.setText(text["text"])
    label.setTextFormat(text_format)
    label.setMarginX(0)
    label.setMarginY(0)
    return label


def add_chart(layout, spec, data, x, y):
    """Add box, picture and labels as one group, with its top left corner at x, y (mm)."""
    chart_id = uuid.uuid4().hex
    title = spec["values"]["title"].strip() or tr("Gráfico")
    items = []

    def add(item, role, name, left, top, width, height):
        item.setCustomProperty(ID, chart_id)
        item.setCustomProperty(ROLE, role)
        item.setId(f"{name}: {title}"[:80])
        layout.addLayoutItem(item)
        _place(item, x + left, y + top, width, height)
        items.append(item)
        return item

    box = QgsLayoutItemShape(layout)
    box.setShapeType(QgsLayoutItemShape.Shape.Rectangle)
    box.setCornerRadius(QgsLayoutMeasurement(spec["radius"], Qgis.LayoutUnit.Millimeters))
    box.setSymbol(_box_symbol(spec))
    box.setCustomProperty(OPTIONS, json.dumps(spec["options"]))
    add(box, "box", tr("Caja"), 0, 0, *spec["size"])

    area = spec["picture"]
    picture = QgsLayoutItemPicture(layout)
    picture.setResizeMode(QgsLayoutItemPicture.ResizeMode.Zoom)
    picture.setPictureAnchor(QgsLayoutItem.ReferencePoint.Middle)
    _set_picture(picture, area["kind"], data)
    add(picture, "chart", tr("Gráfico"), area["x"], area["y"], area["w"], area["h"])

    names = {"title": tr("Título"), "sub": tr("Subtítulo"), "foot": tr("Pie")}
    for text in spec["texts"]:
        # QGIS and the preview measure text slightly differently: leave some slack below.
        add(_label(layout, text), text["role"], names[text["role"]],
            text["x"], text["y"], text["w"], text["h"] + 0.8)
    group = layout.groupItems(items)
    if group is not None:
        group.setId(f"Geografilia: {title}"[:80])
    return items


def update_chart(layout, chart_id, spec, data):
    """Redraw a chart in place, keeping the position, size and lettering given to it in QGIS."""
    parts = _parts(layout).get(chart_id, {})
    if "box" not in parts or "chart" not in parts:
        return False
    box = parts["box"]
    before = json.loads(box.customProperty(OPTIONS, "{}"))
    same_fill = all(before.get(key) == spec["options"].get(key) for key in ("fill", "color"))
    box.setSymbol(_box_symbol(spec))
    box.setCornerRadius(QgsLayoutMeasurement(spec["radius"], Qgis.LayoutUnit.Millimeters))
    box.setCustomProperty(OPTIONS, json.dumps(spec["options"]))
    _set_picture(parts["chart"], spec["picture"]["kind"], data)
    for role in ("title", "sub", "foot"):
        label = parts.get(role)
        if label is None:
            continue
        label.setText(spec["values"][role].strip())
        if not same_fill:  # The new background may need lighter or darker lettering.
            text_format = label.textFormat()
            text_format.setColor(QColor(spec["colors"][role]))
            label.setTextFormat(text_format)
        label.update()
    for item in parts.values():
        item.update()
    return True


def new_layout(project, spec, extent):
    """Create a page for the chart, optionally sharing it with the current map view."""
    manager = project.layoutManager()
    title = spec["values"]["title"].strip().replace("\n", " ") or "Geografilia"
    taken = {layout.name() for layout in manager.layouts()}
    name, number = title, 2
    while name in taken:
        name, number = f"{title} {number}", number + 1

    layout = QgsPrintLayout(project)
    layout.initializeDefaults()
    layout.setName(name)
    page = layout.pageCollection().page(0)
    orientation = QgsLayoutItemPage.Orientation
    landscape = spec["page"]["landscape"]
    page.setPageSize(spec["page"]["size"], orientation.Landscape if landscape else orientation.Portrait)
    manager.addLayout(layout)

    width, height = page.pageSize().width(), page.pageSize().height()
    x = y = MARGIN
    if spec["map"]:
        chart_width, chart_height = spec["size"]
        if landscape:
            x = width - MARGIN - chart_width
            area = (MARGIN, MARGIN, x - GAP - MARGIN, height - 2 * MARGIN)
        else:
            y = height - MARGIN - chart_height
            area = (MARGIN, MARGIN, width - 2 * MARGIN, y - GAP - MARGIN)
        if min(area[2:]) > 20:  # Otherwise the chart takes the whole page.
            map_item = QgsLayoutItemMap(layout)
            map_item.setId(tr("Mapa"))
            layout.addLayoutItem(map_item)
            _place(map_item, *area)
            map_item.zoomToExtent(extent)
            if spec["frame"]:
                map_item.setFrameEnabled(True)
                map_item.setFrameStrokeColor(QColor(spec["frame"]["color"]))
                map_item.setFrameStrokeWidth(QgsLayoutMeasurement(
                    spec["frame"]["width"], Qgis.LayoutUnit.Millimeters))
    return layout, x, y


def centre(layout, spec):
    size = layout.pageCollection().page(0).pageSize()
    return (max(0, (size.width() - spec["size"][0]) / 2),
            max(0, (size.height() - spec["size"][1]) / 2))


def export_pdf(project, spec, data, path):
    """The chart alone, on a page of exactly its own size. Returns True if the file was written."""
    layout = QgsPrintLayout(project)
    layout.initializeDefaults()
    layout.pageCollection().page(0).setPageSize(
        QgsLayoutSize(*spec["size"], Qgis.LayoutUnit.Millimeters))
    add_chart(layout, spec, data, 0, 0)
    settings = QgsLayoutExporter.PdfExportSettings()
    settings.dpi = 300
    settings.textRenderFormat = Qgis.TextRenderFormat.AlwaysText
    result = QgsLayoutExporter(layout).exportToPdf(path, settings)
    return result == QgsLayoutExporter.ExportResult.Success
