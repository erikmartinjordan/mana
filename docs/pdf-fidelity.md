# Fidelidad de los PDF del estudio

El estudio promete una hoja **nítida al ampliar e imprimir**: texto y geometría
vectoriales, fuentes incrustadas y un mapa con contenido real. El respaldo
raster (JPEG/300 DPI) sigue existiendo para mapas densos o navegadores sin
jsPDF, pero no debe colarse como resultado por defecto sin que nadie lo note.

Esta página reúne la comprobación automática y la manual. La identidad visual de
la hoja está en [`pdf-studio-identity.md`](pdf-studio-identity.md); aquí solo se
valida que el archivo entregado es fiel.

## Qué se comprueba automáticamente

`tests/predeploy/pdf-fidelity.spec.js` descarga un PDF real de cada plantilla y
lo abre con `scripts/lib/pdf-fidelity.js`, un lector sin dependencias que
inspecciona la estructura del PDF:

| Comprobación | Regla |
| --- | --- |
| Tamaño de página | Coincide con `TEMPLATES` de `site/js/pdf-export.js` (±0,02 pt): A4 vertical/lateral y 50×70 cm. |
| Número de páginas | Una por exportación. |
| Texto real | Se decodifica desde el `/ToUnicode` de las fuentes (`Tj`/`TJ`), no una imagen. |
| Fuentes incrustadas | Hay `FontFile2`; el texto no depende de las fuentes del sistema. |
| Cuerpo mínimo | Ningún texto por debajo de 6 pt (legible al 400 %). |
| Mapa no vacío | Operadores de trazado (`m`/`l`/`c`/`re`) y los rellenos de las features llegan al PDF. |
| Sin página rasterizada | Ninguna imagen ocupa el ancho/alto de la hoja; no aparece `DCTDecode` en la ruta vectorial. |

El mismo inspector distingue el respaldo raster y lo marca como no fiel
(`full-page-raster`, `no-text`): el test negativo comprueba que una hoja
borrosa **no pasa** el umbral, aunque se descargue correctamente.

La regresión también ejecuta la CLI sobre ambos archivos para garantizar que la
herramienta manual acepta el vectorial y rechaza el raster.

## Verificar un PDF descargado

```bash
node scripts/tools/check-pdf-fidelity.js ~/Downloads/mi-mapa-mana-maps.pdf --template=dossier
```

- `--template=dossier|atlas|ficha|cartel|minimal` exige el tamaño exacto de esa
  plantilla (sin él se valida solo la fidelidad genérica).
- `--pages=1` es el valor por defecto; cámbialo si algún día se añaden informes
  de varias páginas.
- Sale con código `0` si el PDF es fiel y `1` con la lista de problemas. Imprime
  plantilla detectada, tamaño, cuerpo mínimo, fuentes, operadores de dibujo e
  imágenes.

Ejemplo de salida correcta:

```
Página 1: 595.28 × 841.89 pt · A4 · vertical
Plantilla detectada: dossier (A4 · vertical)
Texto: 115 caracteres · cuerpo mínimo 7.5 pt
Fuentes: DM#20Sans, DM#20Mono · incrustadas
Mapa: 65 operadores de trazado · 20 de pintado
Imágenes: 0
Fidelidad: OK — texto y geometría vectoriales, nítidos al ampliar e imprimir.
```

## Prueba manual (400–800 % e impresión)

Antes de dar por buena una plantilla o un cambio del pipeline:

1. **Descargar** el PDF desde el estudio con la plantilla y las opciones por
   defecto (Vectorial, leyenda y tabla activas).
2. **Abrir en el visor** (Preview/Acrobat/Chrome) y ampliar al **400 %** y al
   **800 %**. El mapa, las etiquetas, las guías y la tabla deben seguir con
   bordes limpios; si aparece pixelado, la hoja se rasterizó.
3. **Seleccionar texto** con el ratón y buscarlo (`Cmd/Ctrl+F` por el título).
   Debe existir como texto real; un rectángulo de selección que cubre la hoja
   entera indica una imagen.
4. **Imprimir al 100 %** (sin «ajustar a la página») y comprobar que no hay
   recortes ni escalado: el A4 mide 210×297 mm y el cartel 50×70 cm.
5. Pasar la CLI del apartado anterior sobre el mismo archivo y adjuntar su
   salida a la revisión.

### Límites conocidos

- Un mapa de más de ~3.000 puntos densos cae al respaldo raster por diseño
  (más «Alta calidad (300 DPI)» para evitar pérdida). La CLI lo marcará como
  `full-page-raster`; es la señal para revisar el modo de calidad, no un fallo
  del inspector.
- El perfil de color sigue siendo `DeviceRGB`: la conversión a un perfil de
  imprenta se hace en el RIP/Acrobat (ver §11 de la identidad).
