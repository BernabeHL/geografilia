import os

from qgis.core import Qgis
from qgis.PyQt.QtCore import QCoreApplication, Qt
from qgis.PyQt.QtGui import QIcon
from qgis.PyQt.QtWidgets import QAction


class GeografiliaPlugin:
    def __init__(self, iface):
        self.iface = iface
        self.plugin_dir = os.path.dirname(__file__)
        self.menu = "&Geografilia"
        self.action = None
        self.panel = None
        self.designers = []  # (designer, action) of each open print layout window

    def initGui(self):
        icon = QIcon(os.path.join(self.plugin_dir, "icon.svg"))
        self.action = QAction(icon, self.tr("Abrir Geografilia"), self.iface.mainWindow())
        self.action.triggered.connect(self.open_panel)
        self.iface.addToolBarIcon(self.action)
        self.iface.addPluginToVectorMenu(self.menu, self.action)
        self.iface.layoutDesignerOpened.connect(self.designer_opened)
        self.iface.layoutDesignerWillBeClosed.connect(self.designer_closing)
        for designer in self.iface.openLayoutDesigners():
            self.designer_opened(designer)

    def unload(self):
        self.iface.layoutDesignerOpened.disconnect(self.designer_opened)
        self.iface.layoutDesignerWillBeClosed.disconnect(self.designer_closing)
        for designer, action in self.designers:
            designer.actionsToolbar().removeAction(action)
            action.deleteLater()
        self.designers = []
        if self.panel is not None:
            self.panel.shutdown()
            self.iface.removeDockWidget(self.panel)
            self.panel.deleteLater()
            self.panel = None
        self.action.triggered.disconnect(self.open_panel)
        self.iface.removePluginVectorMenu(self.menu, self.action)
        self.iface.removeToolBarIcon(self.action)
        self.action = None

    def designer_opened(self, designer):
        action = QAction(self.action.icon(), self.tr("Añadir gráfico de Geografilia"), designer.window())
        action.triggered.connect(lambda: self.add_to_layout(designer))
        designer.actionsToolbar().addAction(action)
        self.designers.append((designer, action))

    def designer_closing(self, designer):
        self.designers = [pair for pair in self.designers if pair[0] is not designer]

    def add_to_layout(self, designer):
        self.open_panel()
        if self.panel is not None:
            self.panel.activateWindow()
            # layout() may come back as a plain QgsLayout, which has no name.
            self.panel.bridge.compose_in(designer.masterLayout().name())

    def open_panel(self):
        # The browser engine is only started on first use, so QGIS startup stays fast.
        if self.panel is None:
            try:
                from .panel import GeografiliaPanel
            except ImportError as error:
                self.iface.messageBar().pushMessage(
                    "Geografilia",
                    self.tr("Esta instalación de QGIS no incluye QtWebEngine: {}").format(error),
                    level=Qgis.MessageLevel.Critical,
                )
                return
            self.panel = GeografiliaPanel(self.iface, self.iface.mainWindow())
            self.iface.addDockWidget(Qt.DockWidgetArea.RightDockWidgetArea, self.panel)
            self.iface.mainWindow().resizeDocks(
                [self.panel],
                [int(self.iface.mainWindow().width() * 0.58)],
                Qt.Orientation.Horizontal,
            )
        self.panel.show()
        self.panel.raise_()

    def tr(self, message):
        return QCoreApplication.translate("Geografilia", message)
