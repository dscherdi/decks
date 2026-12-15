<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Превратите ваши заметки Obsidian во флеш-карты. Никакого специального синтаксиса. Никаких отдельных колод для создания." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · **Русский** · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Превратите ваши заметки Obsidian во флеш-карты. Никакого специального синтаксиса. Никаких отдельных колод для создания.**

Пометьте заметку тегом `#decks`. Каждый заголовок становится лицевой стороной карточки, а текст под ним — обратной. Таблицы, `==highlights==` и изображения работают так же, а повторения планируются с помощью FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Документация](https://decksmd.app/docs/) · [Сайт](https://decksmd.app) · [Каталог колод](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Примечания к выпуску](./release-notes/) · [Купить мне кофе](https://www.buymeacoffee.com/dscherdil0)

**Также на iPhone, iPad и Android.** Приложение DecksMD открывает то же хранилище, с теми же колодами и единой историей повторений.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Загрузите в App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Доступно в Google Play" height="60" align="middle"></a>

## Быстрый старт

1. Установите **Decks** из Community Plugins и включите его.
2. Добавьте `#decks` во frontmatter заметки или как тег в тексте.
3. Напишите заголовок `##` с абзацем под ним. Каждый такой заголовок — это карточка:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## Что означает "Hola"?

   Привет.
   ```

4. Нажмите на **иконку мозга** на боковой панели, а затем — **Начать повтор**.

Подробнее — в [руководстве по быстрому старту](https://decksmd.app/docs/getting-started/quick-start/).

## Скриншоты

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Заметка и её карточки рядом"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Ваши колоды: что пора повторить и насколько хорошо вы знаете каждую"></td>
  </tr>
  <tr>
    <td align="center">Заметка и её карточки рядом</td>
    <td align="center">Ваши колоды: что пора повторить и насколько хорошо вы знаете каждую</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Статистика"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Пробный экзамен"></td>
  </tr>
  <tr>
    <td align="center">Статистика</td>
    <td align="center">Пробный экзамен</td>
  </tr>
</table>

## Возможности

- **[Форматы карточек](https://decksmd.app/docs/cards/overview/)**: заголовки, таблицы из двух колонок, `==cloze==`, скрытие частей изображения, карточки на [канвасе](https://decksmd.app/docs/cards/canvas/) и необязательные [строчные карточки](https://decksmd.app/docs/cards/inline/) с вашим собственным разделителем.
- **[Колоды-разделы](https://decksmd.app/docs/organizing/section-decks/)**: пометьте тегом один заголовок вместо всей заметки, и карточками станет только этот раздел.
- **[Экзамены](https://decksmd.app/docs/exams/overview/)**: пробные экзамены по тем же заметкам, с выбором ответа, вводом ответа и заполнением пропусков, а также с необязательным лимитом времени и проходным баллом.
- **[Планирование FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)** с [оптимизатором](https://decksmd.app/docs/reviewing/optimizer/), который обучается на ваших собственных повторениях прямо на вашем устройстве.
- **[Профили](https://decksmd.app/docs/organizing/profiles/)** и **[пользовательские колоды](https://decksmd.app/docs/organizing/custom-decks/)**: настройки для каждого тега и колоды, собранные по фильтрам со всего хранилища.
- **[Шаблоны](https://decksmd.app/docs/cards/templates/)**: один дизайн карточки для каждой строки таблицы.
- **[Статистика](https://decksmd.app/docs/organizing/statistics/)**: тепловая карта, удержание, прогноз, симуляция занятий и многое другое.
- **[Синхронизация](https://decksmd.app/docs/sync/)**: повторяйте на нескольких устройствах через iCloud, Obsidian Sync, Dropbox или Syncthing, а история объединяется.
- **[Каталог колод](https://decksmd.app/decks)**: готовые колоды, которые добавляются в один клик.
- **[Помощь ИИ](https://decksmd.app/docs/ai/)** (необязательно): создание, переписывание и разделение карточек.

## Переход с Anki или Spaced Repetition

Импортируйте `.apkg` из Anki вместе с медиа и историей повторений или перенесите карточки и расписания из плагина Spaced Repetition. Исходные файлы никогда не изменяются, а повторения продолжаются с того места, где вы остановились. См. [Импорт и экспорт](https://decksmd.app/docs/import-export/).

## Использование сети, аккаунты и платежи

Decks работает офлайн и не отправляет телеметрию. Сеть используется только для этих функций:

- **Каталог колод.** Для загрузки колоды нужен бесплатный аккаунт DecksMD, вход в который выполняется на сайте. Плагин получает сведения о колоде и её файл с `decksmd.app`, а недостающее изображение колоды — по хешу его содержимого. Ничего из вашего хранилища не отправляется. [Условия каталога колод](https://decksmd.app/legal/deck-directory).
- **Функции ИИ.** Отключены, пока вы не добавите API-ключ или не привяжете DecksMD Pro — платную подписку с бесплатным пробным периодом. С собственным ключом запросы идут напрямую к выбранному вами провайдеру; с Pro — на бэкенд DecksMD, который загружает ваш тариф и доступный лимит, когда вы открываете настройки. Запрос содержит только то, с чем работает данная функция, и никогда — всё хранилище или историю повторений.
- **API-ключи** хранятся в `ai-keys.json` в папке плагина, а не в `data.json`. Сервис, который синхронизирует всю папку хранилища, например iCloud Drive или Dropbox, копирует и этот файл; исключите его там, если не хотите этого.
- **Ссылка на мобильное приложение.** В нижней части вкладки Decks есть ссылка на страницу приложения DecksMD. Это встроенный текст: для его показа ничего не загружается.

Подробности — в [политике конфиденциальности](https://decksmd.app/legal/privacy).

## Поддержка

[Примечания к выпуску](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Руководство по переводу](./docs/TRANSLATING.md) · [Купить мне кофе](https://www.buymeacoffee.com/dscherdil0)

## Лицензия

Decks основан на [`@decks/core`](https://github.com/dscherdi/decks-core) и распространяется по лицензии **GNU Affero General Public License v3.0 или новее**. Copyright (C) 2026 Xherdi Lika. См. [LICENSE](./LICENSE).
