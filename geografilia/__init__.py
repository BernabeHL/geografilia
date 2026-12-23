def classFactory(iface):
    from .plugin import GeografiliaPlugin

    return GeografiliaPlugin(iface)
