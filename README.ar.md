<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — حول ملاحظات Obsidian الخاصة بك إلى بطاقات تعليمية (Flashcards). لا توجد صيغ معقدة. لا توجد رزم منفصلة لإنشائها." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · **العربية** · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**حول ملاحظات Obsidian الخاصة بك إلى بطاقات تعليمية (Flashcards). لا توجد صيغ معقدة. لا توجد رزم منفصلة لإنشائها.**

أضف العلامة `#decks` إلى ملاحظة. يصبح كل عنوان واجهة البطاقة، والنص الذي تحته ظهرها. تعمل الجداول و`==highlights==` والصور بالطريقة نفسها، وتُجدوَل المراجعات باستخدام FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[التوثيق](https://decksmd.app/docs/) · [الموقع](https://decksmd.app) · [استكشف الرزم](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [ملاحظات الإصدار](./release-notes/) · [اشترِ لي قهوة](https://www.buymeacoffee.com/dscherdil0)

**أيضًا على iPhone و iPad و Android.** يفتح تطبيق DecksMD الخزنة نفسها، بالرزم نفسها وسجل مراجعة واحد.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="التنزيل من App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="احصل عليه من Google Play" height="60" align="middle"></a>

## البدء السريع

1. قم بتثبيت **Decks** من إضافات المجتمع (Community Plugins) وقم بتمكينه.
2. أضف `#decks` إلى بداية الملاحظة (frontmatter)، أو كعلامة داخل النص.
3. اكتب عنوانًا من المستوى `##` وتحته فقرة. كل عنوان منها بطاقة:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## ماذا تعني "Hola"؟

   مرحبًا.
   ```

4. انقر على **أيقونة الدماغ** في الشريط الجانبي واضغط على **ابدأ المراجعة**.

المزيد في [دليل البدء السريع](https://decksmd.app/docs/getting-started/quick-start/).

## لقطات الشاشة

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="ملاحظة وبطاقاتها جنبًا إلى جنب"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="رزمك: ما حان موعد مراجعته ومدى إتقانك لكل رزمة"></td>
  </tr>
  <tr>
    <td align="center">ملاحظة وبطاقاتها جنبًا إلى جنب</td>
    <td align="center">رزمك: ما حان موعد مراجعته ومدى إتقانك لكل رزمة</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="الإحصائيات"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="امتحان تدريبي"></td>
  </tr>
  <tr>
    <td align="center">الإحصائيات</td>
    <td align="center">امتحان تدريبي</td>
  </tr>
</table>

## الميزات

- **[تنسيقات البطاقات](https://decksmd.app/docs/cards/overview/)**: العناوين، والجداول ذات العمودين، و`==cloze==`، وإخفاء أجزاء من الصور (image occlusion)، وبطاقات [canvas](https://decksmd.app/docs/cards/canvas/)، و[البطاقات داخل النص](https://decksmd.app/docs/cards/inline/) الاختيارية بفاصل من اختيارك.
- **[رزم الأقسام](https://decksmd.app/docs/organizing/section-decks/)**: أضف العلامة إلى عنوان واحد بدلًا من الملاحظة كلها، فيصبح ذلك القسم وحده بطاقات.
- **[الامتحانات](https://decksmd.app/docs/exams/overview/)**: امتحانات تدريبية من الملاحظات نفسها، بأسئلة الاختيار من متعدد والإجابات المكتوبة وملء الفراغات، مع حد زمني ودرجة نجاح اختياريين.
- **[جدولة FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)**، مع [مُحسِّن](https://decksmd.app/docs/reviewing/optimizer/) يتدرّب على مراجعاتك أنت، على جهازك.
- **[الملفات الشخصية](https://decksmd.app/docs/organizing/profiles/)** و**[الرزم المخصصة](https://decksmd.app/docs/organizing/custom-decks/)**: إعدادات لكل علامة، ورزم مبنية من عوامل تصفية عبر خزنتك.
- **[القوالب](https://decksmd.app/docs/cards/templates/)**: تصميم بطاقة واحد لكل صف في الجدول.
- **[الإحصائيات](https://decksmd.app/docs/organizing/statistics/)**: خريطة حرارية، ونسبة الاحتفاظ، والتوقعات، ومحاكاة الدراسة، والمزيد.
- **[المزامنة](https://decksmd.app/docs/sync/)**: راجع على عدة أجهزة عبر iCloud أو Obsidian Sync أو Dropbox أو Syncthing، ويندمج السجل.
- **[دليل الرزم](https://decksmd.app/decks)**: رزم جاهزة تضيفها بنقرة واحدة.
- **[مساعدة الذكاء الاصطناعي](https://decksmd.app/docs/ai/)** (اختيارية): توليد البطاقات وإعادة صياغتها وتقسيمها.

## الانتقال من Anki أو Spaced Repetition

استورد ملف `.apkg` من Anki مع وسائطه وسجل مراجعته، أو رحّل البطاقات وجدولتها من إضافة Spaced Repetition. لا تتغير ملفاتك الأصلية أبدًا، وتُستأنف المراجعات من حيث توقفت. راجع [الاستيراد والتصدير](https://decksmd.app/docs/import-export/).

## استخدام الشبكة والحسابات والمدفوعات

يعمل Decks دون اتصال بالإنترنت ولا يرسل أي بيانات قياس عن بُعد (telemetry). ولا يستخدم الشبكة إلا لهذه الميزات:

- **دليل الرزم.** يتطلب تنزيل رزمة حسابًا مجانيًا في DecksMD، مع تسجيل الدخول على الموقع. تجلب الإضافة تفاصيل الرزمة وملفها من `decksmd.app`، وصورة الرزمة المفقودة بواسطة تجزئة محتواها (hash). لا يُرسَل أي شيء من خزنتك. [شروط دليل الرزم](https://decksmd.app/legal/deck-directory).
- **ميزات الذكاء الاصطناعي.** معطّلة حتى تضيف مفتاح API أو تربط DecksMD Pro، وهو اشتراك مدفوع مع فترة تجريبية مجانية. مع مفتاحك الخاص، تذهب الطلبات مباشرة إلى المزوّد الذي تختاره؛ ومع Pro، إلى خادم DecksMD، الذي تُحمَّل منه خطتك وحصتك عند فتح الإعدادات. لا يحمل الطلب إلا ما تعمل عليه تلك الميزة، ولا يحمل أبدًا خزنتك كلها أو سجل مراجعتك.
- **مفاتيح API** تُحفَظ في `ai-keys.json` داخل مجلد الإضافة، وليس في `data.json`. الخدمة التي تزامن مجلد الخزنة بالكامل، مثل iCloud Drive أو Dropbox، تنسخ هذا الملف أيضًا؛ استبعده فيها إن كنت لا تريد ذلك.
- **رابط تطبيق الهاتف.** يحتوي تذييل علامة تبويب Decks على رابط إلى صفحة تطبيق DecksMD. وهو نص مضمَّن في الإضافة: لا يُجلَب أي شيء لعرضه.

التفاصيل في [سياسة الخصوصية](https://decksmd.app/legal/privacy).

## الدعم

[ملاحظات الإصدار](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [دليل الترجمة](./docs/TRANSLATING.md) · [اشترِ لي قهوة](https://www.buymeacoffee.com/dscherdil0)

## الترخيص

‏Decks مبني على [`@decks/core`](https://github.com/dscherdi/decks-core) ومرخّص بموجب **GNU Affero General Public License v3.0 أو أحدث**. Copyright (C) 2026 Xherdi Lika. راجع [LICENSE](./LICENSE).
