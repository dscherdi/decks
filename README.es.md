<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Convierte tus notas de Obsidian en tarjetas de memoria. Sin sintaxis especial. Sin mazo aparte que construir." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · **Español** · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Convierte tus notas de Obsidian en tarjetas de memoria. Sin sintaxis especial. Sin mazo aparte que construir.**

Etiqueta una nota con `#decks`. Cada encabezado se convierte en el anverso de una tarjeta y el texto debajo, en el reverso. Las tablas, los `==highlights==` y las imágenes funcionan igual, y los repasos se programan con FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentación](https://decksmd.app/docs/) · [Sitio web](https://decksmd.app) · [Explorar mazos](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Notas de versión](./release-notes/) · [Invítame a un café](https://www.buymeacoffee.com/dscherdil0)

**También en iPhone, iPad y Android.** La app DecksMD abre el mismo vault, con los mismos mazos y un único historial de repasos.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Descargar en el App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Disponible en Google Play" height="60" align="middle"></a>

## Inicio rápido

1. Instala **Decks** desde los plugins de la comunidad y actívalo.
2. Añade `#decks` al frontmatter de una nota o como etiqueta en línea.
3. Escribe un encabezado `##` con un párrafo debajo. Cada uno es una tarjeta:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## ¿Qué significa "Hola"?

   Saludo.
   ```

4. Haz clic en el **icono del cerebro** en la barra lateral y pulsa **Repasar**.

Más en la [guía de inicio rápido](https://decksmd.app/docs/getting-started/quick-start/).

## Capturas de pantalla

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Una nota y sus tarjetas, lado a lado"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Tus mazos: lo que toca repasar y cuánto dominas cada uno"></td>
  </tr>
  <tr>
    <td align="center">Una nota y sus tarjetas, lado a lado</td>
    <td align="center">Tus mazos: lo que toca repasar y cuánto dominas cada uno</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Estadísticas"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Un examen de práctica"></td>
  </tr>
  <tr>
    <td align="center">Estadísticas</td>
    <td align="center">Un examen de práctica</td>
  </tr>
</table>

## Funciones

- **[Formatos de tarjeta](https://decksmd.app/docs/cards/overview/)**: encabezados, tablas de dos columnas, `==cloze==`, oclusión de imágenes, tarjetas de [canvas](https://decksmd.app/docs/cards/canvas/) y [tarjetas en línea](https://decksmd.app/docs/cards/inline/) opcionales con tu propio delimitador.
- **[Mazos de sección](https://decksmd.app/docs/organizing/section-decks/)**: etiqueta un solo encabezado en lugar de toda la nota, y solo esa sección se convierte en tarjetas.
- **[Exámenes](https://decksmd.app/docs/exams/overview/)**: exámenes de práctica a partir de las mismas notas, con preguntas de opción múltiple, de respuesta escrita y de rellenar huecos, y un límite de tiempo y una nota para aprobar opcionales.
- **[Planificación con FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)**, con un [optimizador](https://decksmd.app/docs/reviewing/optimizer/) que se entrena con tus propios repasos, en tu dispositivo.
- **[Perfiles](https://decksmd.app/docs/organizing/profiles/)** y **[mazos personalizados](https://decksmd.app/docs/organizing/custom-decks/)**: ajustes por etiqueta y mazos creados a partir de filtros en todo tu vault.
- **[Plantillas](https://decksmd.app/docs/cards/templates/)**: un solo diseño de tarjeta para cada fila de una tabla.
- **[Estadísticas](https://decksmd.app/docs/organizing/statistics/)**: mapa de calor, retención, previsión, simulación de estudio y más.
- **[Sincronización](https://decksmd.app/docs/sync/)**: repasa en varios dispositivos a través de iCloud, Obsidian Sync, Dropbox o Syncthing, y el historial se fusiona.
- **[Directorio de mazos](https://decksmd.app/decks)**: mazos ya hechos que añades con un clic.
- **[Asistencia con IA](https://decksmd.app/docs/ai/)** (opcional): genera, reescribe y divide tarjetas.

## Migrar desde Anki o Spaced Repetition

Importa un `.apkg` de Anki con su multimedia y su historial de repasos, o migra tarjetas y su programación desde el plugin Spaced Repetition. Tus originales nunca se modifican y los repasos continúan donde se quedaron. Consulta [Importar y exportar](https://decksmd.app/docs/import-export/).

## Uso de la red, cuentas y pagos

Decks funciona sin conexión y no envía telemetría. Solo usa la red para estas funciones:

- **Directorio de mazos.** Para descargar un mazo necesitas una cuenta gratuita de DecksMD, con la sesión iniciada en el sitio web. El plugin obtiene los detalles y el archivo del mazo de `decksmd.app`, y una imagen de mazo que falte mediante el hash de su contenido. No se envía nada de tu vault. [Términos del directorio de mazos](https://decksmd.app/legal/deck-directory).
- **Funciones de IA.** Desactivadas hasta que añadas una clave de API o vincules DecksMD Pro, una suscripción de pago con prueba gratuita. Con tu propia clave, las peticiones van directamente al proveedor que elijas; con Pro, al backend de DecksMD, que carga tu plan y tu cuota cuando abres los ajustes. Una petición lleva solo aquello con lo que trabaja esa función, nunca todo tu vault ni tu historial de repasos.
- **Las claves de API** se guardan en `ai-keys.json` en la carpeta del plugin, no en `data.json`. Un servicio que sincroniza toda la carpeta del vault, como iCloud Drive o Dropbox, también copia ese archivo; exclúyelo allí si no quieres que lo haga.
- **Enlace a la app del móvil.** El pie de la pestaña Decks enlaza a la página de la app DecksMD. Es texto incluido en el plugin: no se descarga nada para mostrarlo.

Más detalles en la [política de privacidad](https://decksmd.app/legal/privacy).

## Soporte

[Notas de versión](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Guía de traducción](./docs/TRANSLATING.md) · [Invítame a un café](https://www.buymeacoffee.com/dscherdil0)

## Licencia

Decks está construido sobre [`@decks/core`](https://github.com/dscherdi/decks-core) y se distribuye bajo la **GNU Affero General Public License v3.0 o posterior**. Copyright (C) 2026 Xherdi Lika. Consulta [LICENSE](./LICENSE).
