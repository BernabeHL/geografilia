import os

from qgis.core import Qgis, QgsMessageLog
from qgis.PyQt.QtCore import Qt, QTimer, QUrl
from qgis.PyQt.QtWidgets import QDockWidget

from .engine import prepare_environment

prepare_environment()

from qgis.PyQt.QtWebChannel import QWebChannel  # noqa: E402
from qgis.PyQt.QtWebEngineCore import QWebEnginePage  # noqa: E402
from qgis.PyQt.QtWebEngineWidgets import QWebEngineView  # noqa: E402

from .bridge import Bridge  # noqa: E402

INDEX = os.path.join(os.path.dirname(__file__), "web", "index.html")


class GeografiliaPage(QWebEnginePage):
    def javaScriptConsoleMessage(self, level, message, line, source):
        if level != QWebEnginePage.JavaScriptConsoleMessageLevel.InfoMessageLevel:
            QgsMessageLog.logMessage(
                f"{os.path.basename(source)}:{line} {message}", "Geografilia",
                Qgis.MessageLevel.Warning)


class GeografiliaPanel(QDockWidget):
    def __init__(self, iface, parent=None):
        super().__init__("Geografilia", parent)
        self.iface = iface
        self.setObjectName("GeografiliaPanel")
        self.retries = 0

        self.bridge = Bridge(iface, self)
        self.view = QWebEngineView(self)
        self.view.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        self.view.setMinimumSize(420, 360)
        self.page = GeografiliaPage(self.view)
        self.channel = QWebChannel(self.page)
        self.channel.registerObject("qgis", self.bridge)
        self.page.setWebChannel(self.channel)
        self.page.renderProcessTerminated.connect(self.on_crash)
        self.view.setPage(self.page)
        self.setWidget(self.view)
        self.load_page()

    def load_page(self):
        self.view.load(QUrl.fromLocalFile(INDEX))

    def on_crash(self, status, code):
        QgsMessageLog.logMessage(
            f"QtWebEngine: {status} ({code})", "Geografilia", Qgis.MessageLevel.Critical)
        if self.retries < 1:
            self.retries += 1
            QTimer.singleShot(500, self.load_page)
            return
        self.iface.messageBar().pushMessage(
            "Geografilia",
            self.tr("El motor gráfico no arranca. Consulta el registro de mensajes de Geografilia."),
            level=Qgis.MessageLevel.Critical)

    def shutdown(self):
        self.page.renderProcessTerminated.disconnect(self.on_crash)
        self.bridge.shutdown()
        self.view.stop()
        # The page must go before its profile, or Qt warns and may crash on exit.
        self.view.setPage(None)
        self.page.deleteLater()
