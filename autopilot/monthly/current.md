---
month: 2026-12
source: autopilot/reports/monthly/2026-11.md
fallback: false
status: active
updated: 2026-12-01
---

# Directiva mensual — 2026-12

## Foco

1. **Higiene de la medición.** El +124,9 % de noviembre es todo directo (561 de
   722 sesiones) con geografía e idioma que no cuadran; hay que separar tráfico
   humano de centros de datos y automatizado (ASN y user-agent) y comprobar por
   qué `share` cayó a 0 tras 17 en octubre. Métrica: directo por debajo del 60 %
   de las sesiones externas y `share` > 0 en la primera semana del mes.
2. **News → mapa.** News es la única señal atribuible (220 sesiones externas,
   30,5 % del tráfico), pero no se mide qué hace el lector después: falta un
   evento de clic artículo→mapa y un CTA de mapa en cada pieza. Métrica:
   ≥120 `mapview` (desde 86) y ≥8 % de conversión artículo→mapa.
3. **Capturar búsqueda.** Buscadores sube solo de 56 a 60 y Bing sigue en el
   73,3 % del tráfico de búsqueda. Optimizar las 10 landings con más impresiones
   y enlazarlas desde News y desde las fichas de mapas relacionados. Métrica:
   ≥100 sesiones de buscadores (desde 60) y Bing por debajo del 65 %.

## Instrucciones por rol

- **ideator:** proponer primero tres acciones de medición (user-agent, ASN y
  evento de clic artículo→mapa) antes que cualquier idea de captación. Evitar
  cualquier plan apoyado en el volumen de noviembre o en abrir mercados por país:
  la geografía del mes no es fiable.
- **mapmaker:** no ampliar catálogo por el pico. Cerrar el único mapa con cero
  visitas y revisar leyenda, OG y metadata de los cinco mapas con menos tráfico;
  todo trabajo de mapa nuevo queda supeditado a que exista una tarea explícita y
  a que la medición esté arreglada.
- **blogger:** mantener una pieza diaria con un mapa ya publicado y enlace a la
  galería. Priorizar tecnología, economía, bolsa e IA, registrar `format` y
  `topic` para la rotación y añadir en el cuerpo del artículo un CTA de mapa
  medible (nunca dentro del pie `footer-cta-dark`, que solo lleva su CTA).
- **reviewer:** rechazar cualquier texto que presente el +124,9 % como
  crecimiento sin la salvedad del tráfico directo, y cualquier cifra que no
  proceda del JSON de métricas. Vigilar que no vuelvan el bloque de mapas
  relacionados en el pie de News, el «Caso de uso», el índice de mapas ni
  `.card-desc`/`.meta-source` visibles en la galería.

## Filtro de BACKLOG

- Priorizar: medición y analytics (eventos, user-agent, ASN, `share`),
  instrumentación del clic artículo→mapa, CTA de mapa en News, landings y OG
  cards de mapas existentes, enlaces internos, JSON-LD, sitemap, auditorías de
  calidad y correcciones de datos/leyenda en mapas ya publicados.
- Evitar: mapas nuevos y cualquier tarea que amplíe el catálogo por inercia,
  cambios que reabran bloques retirados por decisión de producto y tareas de
  captación basadas en el pico de noviembre.

## Métricas de éxito del mes

- Directo < 60 % de las sesiones externas y `share` > 0 en la primera semana.
- ≥120 `mapview` y ≥8 % de conversión artículo→mapa.
- ≥100 sesiones de buscadores y Bing < 65 % del tráfico de búsqueda.
