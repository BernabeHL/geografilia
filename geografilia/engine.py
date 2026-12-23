"""Starts QtWebEngine in a way that works on OSGeo4W builds of QGIS."""

import ctypes
import os
import sys

# - ANGLE: without it Chromium cannot share QGIS' desktop OpenGL context and there is no WebGL.
# - No GPU compositing: handing WebGL frames to Qt as shared textures loses the GPU context
#   (blank page). WebGL itself still runs on the graphics card.
GPU_FLAGS = (
    "--use-gl=angle --use-angle=d3d11 --ignore-gpu-blocklist --disable-gpu-compositing"
)


def prepare_environment():
    """Must run before the first web view of the session is created."""
    if sys.platform != "win32":
        return
    os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", GPU_FLAGS)
    _expose_osgeo4w_dlls()
    _leave_system_directory()


def _leave_system_directory():
    # Chromium aborts, taking QGIS with it, when the working directory is System32. Windows
    # starts QGIS there if the shortcut's folder does not exist, which happens when the
    # installer garbles a user name with accents.
    system = os.path.normcase(os.path.realpath(os.environ.get("SYSTEMROOT", r"C:\Windows")))
    current = os.path.normcase(os.path.realpath(os.getcwd()))
    if current == system or current.startswith(system + os.sep):
        os.chdir(os.path.expanduser("~"))


def _expose_osgeo4w_dlls():
    # The Chromium sandbox drops PATH for its child processes, so QtWebEngineProcess
    # cannot find the OSGeo4W DLLs and dies with 0xC0000135. The DLL directory is
    # inherited by children instead. It has to stay set: render and GPU processes
    # are launched asynchronously and may be relaunched at any time.
    bin_dir = os.path.join(os.environ.get("OSGEO4W_ROOT", ""), "bin")
    if not os.path.isfile(os.path.join(bin_dir, "qgis-bin.exe")):
        return
    kernel32 = ctypes.windll.kernel32
    if kernel32.GetDllDirectoryW(0, None) <= 1:
        kernel32.SetDllDirectoryW(os.path.normpath(bin_dir))
