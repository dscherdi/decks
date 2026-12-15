<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — अपने Obsidian नोट्स को फ़्लैशकार्ड में बदलें। कोई विशेष सिंटैक्स नहीं। बनाने के लिए कोई अलग डेक नहीं।" width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · **हिन्दी** · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**अपने Obsidian नोट्स को फ़्लैशकार्ड में बदलें। कोई विशेष सिंटैक्स नहीं। बनाने के लिए कोई अलग डेक नहीं।**

किसी नोट को `#decks` से टैग करें। हर हैडर कार्ड का सामने का हिस्सा (front) बन जाता है और उसके नीचे का टेक्स्ट पीछे का हिस्सा (back)। टेबल, `==highlights==` और इमेज भी इसी तरह काम करते हैं, और समीक्षाएँ FSRS-7 से शेड्यूल की जाती हैं।

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[दस्तावेज़](https://decksmd.app/docs/) · [वेबसाइट](https://decksmd.app) · [डेक देखें](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [रिलीज़ नोट्स](./release-notes/) · [मुझे एक कॉफ़ी पिलाएं](https://www.buymeacoffee.com/dscherdil0)

**iPhone, iPad और Android पर भी।** DecksMD ऐप वही वॉल्ट खोलता है, उन्हीं डेक और एक ही समीक्षा इतिहास के साथ।

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="App Store से डाउनलोड करें" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="इसे Google Play पर पाएं" height="60" align="middle"></a>

## त्वरित आरंभ

1. कम्युनिटी प्लगइन्स से **Decks** इंस्टॉल करें और इसे सक्षम करें।
2. किसी नोट के फ़्रंटमैटर में, या इनलाइन टैग के रूप में, `#decks` जोड़ें।
3. एक `##` हैडर लिखें और उसके नीचे एक पैराग्राफ। हर ऐसा हैडर एक कार्ड है:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## "Hola" का क्या अर्थ है?

   नमस्ते।
   ```

4. रिबन में **ब्रेन आइकन** पर क्लिक करें और **समीक्षा शुरू करें** दबाएँ।

अधिक जानकारी [त्वरित आरंभ गाइड](https://decksmd.app/docs/getting-started/quick-start/) में।

## स्क्रीनशॉट

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="एक नोट और उसके कार्ड, साथ-साथ"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="आपके डेक: क्या दोहराना है और आप हर डेक को कितना जानते हैं"></td>
  </tr>
  <tr>
    <td align="center">एक नोट और उसके कार्ड, साथ-साथ</td>
    <td align="center">आपके डेक: क्या दोहराना है और आप हर डेक को कितना जानते हैं</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="आँकड़े"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="एक अभ्यास परीक्षा"></td>
  </tr>
  <tr>
    <td align="center">आँकड़े</td>
    <td align="center">एक अभ्यास परीक्षा</td>
  </tr>
</table>

## सुविधाएँ

- **[कार्ड प्रारूप](https://decksmd.app/docs/cards/overview/)**: हैडर, दो-कॉलम वाली टेबल, `==cloze==`, इमेज ऑक्लूज़न, [canvas](https://decksmd.app/docs/cards/canvas/) कार्ड और आपके अपने विभाजक (delimiter) वाले वैकल्पिक [इनलाइन कार्ड](https://decksmd.app/docs/cards/inline/)।
- **[अनुभाग डेक](https://decksmd.app/docs/organizing/section-decks/)**: पूरे नोट के बजाय एक हैडर को टैग करें, और केवल वही अनुभाग कार्डों में बदलता है।
- **[परीक्षाएँ](https://decksmd.app/docs/exams/overview/)**: उन्हीं नोट्स से अभ्यास परीक्षाएँ, बहुविकल्पीय, टाइप किए गए उत्तर और रिक्त स्थान भरने वाले प्रश्नों के साथ, तथा वैकल्पिक समय सीमा और पास स्कोर।
- **[FSRS-7 शेड्यूलिंग](https://decksmd.app/docs/reviewing/scheduling/)**, एक [ऑप्टिमाइज़र](https://decksmd.app/docs/reviewing/optimizer/) के साथ जो आपकी अपनी समीक्षाओं पर, आपके डिवाइस पर ही प्रशिक्षित होता है।
- **[प्रोफ़ाइल](https://decksmd.app/docs/organizing/profiles/)** और **[कस्टम डेक](https://decksmd.app/docs/organizing/custom-decks/)**: प्रति-टैग सेटिंग्स, और आपके पूरे वॉल्ट में फ़िल्टर से बने डेक।
- **[टेम्पलेट](https://decksmd.app/docs/cards/templates/)**: तालिका की हर पंक्ति के लिए एक कार्ड डिज़ाइन।
- **[आँकड़े](https://decksmd.app/docs/organizing/statistics/)**: हीटमैप, प्रतिधारण (retention), पूर्वानुमान, अध्ययन सिमुलेशन और बहुत कुछ।
- **[सिंक](https://decksmd.app/docs/sync/)**: iCloud, Obsidian Sync, Dropbox या Syncthing के ज़रिए कई डिवाइसों पर समीक्षा करें, और इतिहास मर्ज हो जाता है।
- **[डेक डायरेक्टरी](https://decksmd.app/decks)**: तैयार डेक जिन्हें आप एक क्लिक में जोड़ते हैं।
- **[AI सहायता](https://decksmd.app/docs/ai/)** (वैकल्पिक): कार्ड जनरेट करें, दोबारा लिखें और विभाजित करें।

## Anki या Spaced Repetition से आ रहे हैं

Anki की `.apkg` फ़ाइल को उसके मीडिया और समीक्षा इतिहास के साथ इम्पोर्ट करें, या Spaced Repetition प्लगइन से कार्ड और शेड्यूल माइग्रेट करें। आपकी मूल फ़ाइलें कभी नहीं बदली जातीं, और समीक्षाएँ वहीं से जारी रहती हैं जहाँ आपने छोड़ी थीं। देखें [इम्पोर्ट और एक्सपोर्ट](https://decksmd.app/docs/import-export/)।

## नेटवर्क उपयोग, खाते और भुगतान

Decks ऑफ़लाइन काम करता है और कोई टेलीमेट्री नहीं भेजता। यह केवल इन सुविधाओं के लिए नेटवर्क का उपयोग करता है:

- **डेक डायरेक्टरी।** डेक डाउनलोड करने के लिए एक मुफ़्त DecksMD खाता चाहिए, जिससे वेबसाइट पर साइन इन किया गया हो। प्लगइन डेक का विवरण और फ़ाइल `decksmd.app` से लाता है, और डेक की कोई अनुपलब्ध छवि उसके कंटेंट हैश के ज़रिए। आपके वॉल्ट से कुछ भी नहीं भेजा जाता। [डेक डायरेक्टरी की शर्तें](https://decksmd.app/legal/deck-directory)।
- **AI सुविधाएँ।** तब तक बंद रहती हैं जब तक आप API कुंजी न जोड़ें या DecksMD Pro लिंक न करें, जो मुफ़्त ट्रायल वाली एक सशुल्क सदस्यता है। अपनी कुंजी के साथ, अनुरोध सीधे आपके चुने हुए प्रदाता के पास जाते हैं; Pro के साथ, DecksMD बैकएंड के पास, जिससे सेटिंग्स खोलने पर आपका प्लान और आपकी उपयोग सीमा लोड होती है। किसी अनुरोध में केवल वही होता है जिस पर वह सुविधा काम करती है, कभी आपका पूरा वॉल्ट या समीक्षा इतिहास नहीं।
- **API कुंजियाँ** प्लगइन फ़ोल्डर में `ai-keys.json` में रखी जाती हैं, `data.json` में नहीं। जो सेवा पूरे वॉल्ट फ़ोल्डर को सिंक करती है, जैसे iCloud Drive या Dropbox, वह इस फ़ाइल को भी कॉपी करती है; यदि आप ऐसा नहीं चाहते तो उसे वहाँ बाहर (exclude) कर दें।
- **फ़ोन ऐप का लिंक।** Decks टैब के फ़ुटर में DecksMD ऐप के पेज का लिंक है। यह प्लगइन में शामिल टेक्स्ट है: इसे दिखाने के लिए कुछ भी फ़ेच नहीं किया जाता।

विवरण [गोपनीयता नीति](https://decksmd.app/legal/privacy) में।

## समर्थन

[रिलीज़ नोट्स](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [अनुवाद गाइड](./docs/TRANSLATING.md) · [मुझे एक कॉफ़ी पिलाएं](https://www.buymeacoffee.com/dscherdil0)

## लाइसेंस

Decks [`@decks/core`](https://github.com/dscherdi/decks-core) पर आधारित है और **GNU Affero General Public License v3.0 या उसके बाद** के तहत लाइसेंस प्राप्त है। Copyright (C) 2026 Xherdi Lika. [LICENSE](./LICENSE) देखें।
