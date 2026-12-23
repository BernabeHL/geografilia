# Geografilia

**Gráficos espectaculares para QGIS 4: en 3D, animados, vinculados con el mapa y listos para imprimir.**

![Los 9.762 edificios de Girona vuelan del mapa a las columnas y a las islas](docs/enjambre.gif)

*Cada punto es un edificio real de Girona. Las mismas entidades pasan del mapa a columnas, a islas y vuelven a su sitio.*

> **In English:** Geografilia is a QGIS 4 plugin that turns any vector layer into animated 2D and 3D charts linked to the map. Select in the chart and QGIS selects on the map, and the other way round. Charts can be sent to the print layout as native, editable items, or exported to PDF, PNG, SVG and interactive HTML. It works offline. The interface is in Spanish for now.

**[Descargar la última versión](https://github.com/BernabeHL/geografilia/releases/latest)** · [Instalación](#instalación) · [Los 19 gráficos](#los-19-gráficos) · [Compositor de impresión](#al-compositor-de-impresión) · [Límites](#límites-conocidos)

---

## Por qué existe

Un SIG guarda datos magníficos y suele enseñarlos con gráficos de hoja de cálculo. Geografilia parte de otra idea: el gráfico y el mapa son la misma cosa vista de dos maneras, y los dos merecen verse bien.

El nombre sale de ahí: **geo** (tierra), **graf** (dibujar, escribir) y **filia** (amor). Amor por dibujar la tierra.

## Qué hace

![Geografilia acoplado en QGIS, junto al mapa](docs/qgis.png)

- **Usa cualquier capa vectorial del proyecto**: shapefile, GeoPackage, SpatiaLite, capas temporales… Tú eliges con qué campos trabajar y la elección se guarda con la capa.
- **Está vinculado con el mapa en los dos sentidos.** Lo que seleccionas en el gráfico se selecciona en QGIS, y al revés.
- **Sigue lo que miras.** Puede usar toda la capa, solo lo que se ve en el mapa o solo la selección.
- **Se actualiza solo** cuando guardas una edición o cambias el filtro de la capa.
- **Entiende los datos reales.** Reconoce los años, no suma velocidades ni porcentajes, evita los campos casi vacíos y avisa cuando deja fuera fechas imposibles.
- **Funciona sin conexión.** Tus datos no salen del ordenador.

## Los 19 gráficos

### Escenas 3D

| Enjambre: calles reales, coloreadas por sentido | Enjambre: 146.222 árboles de Barcelona por distrito |
|---|---|
| ![Calles de Girona](docs/calles.png) | ![Árboles de Barcelona](docs/arboles.png) |
| **Relieve: los edificios se levantan según su valor** | **Torres: densidad en hexágonos** |
| ![Relieve de edificios](docs/relieve.png) | ![Torres de densidad](docs/torres.png) |

**Enjambre** convierte cada entidad en una partícula que vuela entre siete disposiciones: mapa, columnas, montaña, islas, espiral, cruce y nube 3D. En el mapa, las calles y los edificios recuperan su forma real.

### Distribución y relación

| Cordillera | Lluvia |
|---|---|
| ![Cordillera](docs/cordillera.png) | ![Lluvia](docs/lluvia.png) |
| **Constelación** | **Acordes** |
| ![Constelación](docs/constelacion.png) | ![Acordes](docs/acordes.png) |

### Flujo, partes y tiempo

| Caudal (Sankey) | Girasol |
|---|---|
| ![Caudal](docs/caudal.png) | ![Girasol](docs/girasol.png) |
| **Río** | **Calendario** |
| ![Río](docs/rio.png) | ![Calendario](docs/calendario.png) |
| **Mosaico** | **Corona** |
| ![Mosaico](docs/mosaico.png) | ![Corona](docs/corona.png) |

<details>
<summary>La lista completa</summary>

| Grupo | Gráfico | Para qué sirve |
|---|---|---|
| Escenas 3D | Enjambre | Ver cada entidad y cómo se reagrupa |
| | Relieve | Levantar polígonos según un valor |
| | Torres | Ver dónde se concentra algo |
| Distribución | Cordillera | Comparar la forma de muchas categorías |
| | Lluvia | Densidad, mediana y entidades a la vez |
| | Colmena | Cada entidad como una burbuja que no tapa a otra |
| Relación | Constelación | Dispersión con tendencia y distribuciones |
| | Panal | Dispersión para miles de puntos |
| | Telar | Muchas variables a la vez, con filtros |
| | Afinidad | Qué variables se mueven juntas |
| Flujo y partes | Acordes | Qué comparten dos campos |
| | Caudal | Cómo se reparte un total por etapas |
| | Girasol | Jerarquías en anillos |
| | Mosaico | Jerarquías en parcelas |
| Comparación | Corona | Un ranking en círculo |
| | Ranking | El orden, con la media como referencia |
| Tiempo | Río | Cómo crece y mengua cada categoría |
| | Carrera | Las categorías compiten año a año |
| | Calendario | Un año entero, día a día |

</details>

## Al compositor de impresión

Un gráfico que no se puede llevar a un plano se queda a medias. Desde **Exportar › Composición de impresión** preparas la caja viendo el resultado a escala real:

![Ventana para preparar la caja, los textos y el fondo](docs/hoja-de-impresion.png)

- **Caja:** marco, grosor, esquinas redondeadas y margen interior.
- **Fondo:** blanco, marfil, niebla, noche, abisal, sin fondo o el color que quieras. Los textos y las líneas se adaptan para que siempre se lean.
- **Textos:** título, subtítulo, pie, tipo de letra y tamaño.
- **Destino:** una composición nueva (A4 o A3, con el mapa al lado si quieres), una que ya tengas o un PDF suelto.

![El compositor de QGIS con el mapa y dos gráficos](docs/compositor.png)

En QGIS llegan como **elementos nativos**: caja, etiquetas y gráfico. Puedes moverlos, cambiar su tamaño o reescribir un título como en cualquier otro plano. Van incrustados en el proyecto, así que se ven aunque quien lo abra no tenga Geografilia.

Si cambian los datos, elige el gráfico en **Actualizar un gráfico ya puesto**: se redibuja y conserva la posición, el tamaño y los textos que hayas editado. También puedes empezar desde el compositor, con el botón del corazón de su barra.

Y este es el PDF que sale. Los gráficos 2D son vectoriales; las escenas 3D van como imagen de alta resolución:

![PDF exportado](docs/pdf.png)

También exporta **PNG** en alta resolución, **SVG** editable y una **página HTML interactiva** en un solo archivo.

## Instalación

Necesitas **QGIS 4.0 o posterior**. No funciona en QGIS 3.

1. Descarga `geografilia.zip` de la [última versión](https://github.com/BernabeHL/geografilia/releases/latest).
2. En QGIS, abre **Complementos › Administrar e instalar complementos › Instalar a partir de ZIP** y elige el archivo.
3. Pulsa el corazón de la barra de herramientas, o ve a **Vectorial › Geografilia**.

## Primeros pasos

1. Elige la capa arriba a la izquierda y marca los campos que te interesan.
2. Pulsa un gráfico de la tira inferior. Geografilia propone unos campos; cámbialos en el panel lateral.
3. Pulsa cualquier elemento para seleccionarlo en el mapa. En las escenas 3D, **Mayús + arrastrar** selecciona una zona.
4. Pulsa el título para escribir el tuyo.

## Límites conocidos

Es una versión experimental, y prefiero decirlo claro:

- Solo se ha probado en **Windows con QGIS 4.0.2**. En Linux y macOS debería funcionar, pero nadie lo ha comprobado.
- **PostGIS** debería leerse como cualquier otra capa, pero aún no se ha probado.
- Lee hasta 150.000 entidades; por encima toma una muestra y lo indica. La forma real se dibuja para las primeras 30.000.
- Necesita **QtWebEngine**, que viene con el instalador oficial de Windows. En algunas distribuciones de Linux va en un paquete aparte.
- En escenas 3D con miles de edificios, la animación baja a unos 18-30 fotogramas por segundo.

Si algo falla, [abre una incidencia](https://github.com/BernabeHL/geografilia/issues) con tu versión de QGIS y lo que aparezca en la pestaña **Geografilia** del registro de mensajes.

## Cómo está hecho

| Parte | Tecnología |
|---|---|
| Lectura de capas en segundo plano, selección y composiciones | PyQGIS y PyQt6 |
| Gráficos 2D | [Apache ECharts](https://echarts.apache.org/) |
| Escenas 3D | [three.js](https://threejs.org/) y sombreadores propios |
| Unión entre QGIS y los gráficos | QtWebEngine y QWebChannel |

```
geografilia/
  plugin.py      Botones, menú y ventanas de composición
  panel.py       Panel acoplable
  bridge.py      Comunicación entre QGIS y los gráficos
  reader.py      Lectura de datos y geometrías
  layouts.py     Compositor de impresión y PDF
  web/           Gráficos, escenas 3D y hoja de impresión
```

El desarrollo se ha hecho con ayuda de inteligencia artificial y se ha probado dentro de QGIS: datos públicos de ciudades reales, capas extremas (vacías, sin geometría, con valores nulos o textos hostiles) y comparación de los cálculos con otros independientes.

## Autor

**Bernabé Hinojosa**, experto en GIS e inteligencia artificial. Creo herramientas que unen los datos geográficos, la automatización y la IA.

[bernabehinojosa.com](https://bernabehinojosa.com) · [GitHub](https://github.com/BernabeHL)

## Licencia y datos

Geografilia es software libre bajo licencia [GPL-3.0 o posterior](LICENSE). Incluye Apache ECharts (Apache 2.0), three.js (MIT) y la tipografía Archivo (OFL); sus licencias están en `geografilia/web/lib`.

Las capturas usan datos abiertos, transformados para estos ejemplos:

- **Edificios de Girona:** Dirección General del Catastro, servicio INSPIRE.
- **Árboles de Barcelona:** Open Data BCN, Ajuntament de Barcelona, CC BY 4.0.
- **Calles de Girona:** © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), ODbL.
