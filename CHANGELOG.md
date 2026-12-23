# Cambios

## 0.3.2

- Corregido el error de Python al pulsar el botón de Geografilia en una composición creada desde el menú de QGIS.
- Ese botón funciona también si el panel aún no estaba abierto: la hoja de impresión aparece en cuanto hay un gráfico dibujado.

## 0.3.1

- Corregido un cierre inesperado de QGIS al abrir el panel en Windows. Ocurría cuando QGIS arrancaba con `System32` como carpeta de trabajo, algo que pasa si el acceso directo del instalador apunta a una carpeta que no existe (por ejemplo, con acentos en el nombre de usuario).

## 0.3.0

- Los gráficos se llevan al compositor de impresión como elementos nativos, con caja, fondo y textos editables, y se pueden actualizar sin perder los retoques.
- Exportación directa a PDF.
- Enjambre dibuja las calles y los edificios con su forma real.
- Mejor elección automática de campos: reconoce años con valores erróneos, no suma velocidades ni porcentajes y evita campos casi vacíos.
- Las fechas imposibles ya no aplastan los gráficos de tiempo; se indica cuántas quedan fuera.

## 0.2.0

- Selección de los campos con los que trabajar, guardada con cada capa.

## 0.1.0

- Primera versión: 19 gráficos 2D y 3D vinculados con el mapa.
