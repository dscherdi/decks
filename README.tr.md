<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Obsidian notlarınızı bilgi kartlarına (flashcard) dönüştürün. Özel bir sözdizimi yok. Oluşturulacak ayrı bir deste yok." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · **Türkçe** · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Obsidian notlarınızı bilgi kartlarına (flashcard) dönüştürün. Özel bir sözdizimi yok. Oluşturulacak ayrı bir deste yok.**

Bir notu `#decks` ile etiketleyin. Her başlık bir kartın ön yüzü, altındaki metin ise arka yüzü olur. Tablolar, `==highlights==` ve görseller de aynı şekilde çalışır; tekrarlar FSRS-7 ile planlanır.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Dokümantasyon](https://decksmd.app/docs/) · [Web sitesi](https://decksmd.app) · [Desteleri keşfet](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Sürüm notları](./release-notes/) · [Bana bir kahve ısmarla](https://www.buymeacoffee.com/dscherdil0)

**iPhone, iPad ve Android'de de var.** DecksMD uygulaması aynı kasayı, aynı destelerle ve tek bir tekrar geçmişiyle açar.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="App Store’dan indirin" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Google Play’den indirin" height="60" align="middle"></a>

## Hızlı başlangıç

1. Topluluk Eklentilerinden (Community Plugins) **Decks**'i kurun ve etkinleştirin.
2. Bir notun frontmatter'ına veya satır içi etiket olarak `#decks` ekleyin.
3. Bir `##` başlığı ve altına bir paragraf yazın. Her biri bir karttır:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## "Hola" ne anlama gelir?

   Merhaba.
   ```

4. Yan çubuktaki **beyin simgesine** tıklayın ve **Tekrara başla** düğmesine basın.

Ayrıntılar [hızlı başlangıç kılavuzunda](https://decksmd.app/docs/getting-started/quick-start/).

## Ekran görüntüleri

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Bir not ve kartları yan yana"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Desteleriniz: tekrar zamanı gelenler ve her birini ne kadar iyi bildiğiniz"></td>
  </tr>
  <tr>
    <td align="center">Bir not ve kartları yan yana</td>
    <td align="center">Desteleriniz: tekrar zamanı gelenler ve her birini ne kadar iyi bildiğiniz</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="İstatistikler"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Bir deneme sınavı"></td>
  </tr>
  <tr>
    <td align="center">İstatistikler</td>
    <td align="center">Bir deneme sınavı</td>
  </tr>
</table>

## Özellikler

- **[Kart biçimleri](https://decksmd.app/docs/cards/overview/)**: başlıklar, iki sütunlu tablolar, `==cloze==`, görsel örtme, [canvas](https://decksmd.app/docs/cards/canvas/) kartları ve kendi ayracınızla isteğe bağlı [satır içi kartlar](https://decksmd.app/docs/cards/inline/).
- **[Bölüm desteleri](https://decksmd.app/docs/organizing/section-decks/)**: notun tamamı yerine tek bir başlığı etiketleyin; yalnızca o bölüm karta dönüşür.
- **[Sınavlar](https://decksmd.app/docs/exams/overview/)**: aynı notlardan çoktan seçmeli, yazarak cevaplanan ve boşluk doldurmalı sorularla deneme sınavları; isteğe bağlı süre sınırı ve geçme puanıyla.
- **[FSRS-7 ile planlama](https://decksmd.app/docs/reviewing/scheduling/)**, kendi tekrarlarınızla cihazınızda eğitilen bir [optimizasyon aracıyla](https://decksmd.app/docs/reviewing/optimizer/).
- **[Profiller](https://decksmd.app/docs/organizing/profiles/)** ve **[özel desteler](https://decksmd.app/docs/organizing/custom-decks/)**: etiket başına ayarlar ve kasanızın tamamında filtrelerle oluşturulan desteler.
- **[Şablonlar](https://decksmd.app/docs/cards/templates/)**: bir tablonun her satırı için tek bir kart tasarımı.
- **[İstatistikler](https://decksmd.app/docs/organizing/statistics/)**: ısı haritası, akılda tutma, tahmin, çalışma simülasyonu ve daha fazlası.
- **[Senkronizasyon](https://decksmd.app/docs/sync/)**: iCloud, Obsidian Sync, Dropbox veya Syncthing üzerinden birden fazla cihazda tekrar yapın; geçmiş birleştirilir.
- **[Deste dizini](https://decksmd.app/decks)**: tek tıkla eklediğiniz hazır desteler.
- **[Yapay zekâ desteği](https://decksmd.app/docs/ai/)** (isteğe bağlı): kart oluşturun, yeniden yazın ve bölün.

## Anki'den veya Spaced Repetition'dan geçiş

Bir Anki `.apkg` dosyasını medyası ve tekrar geçmişiyle birlikte içe aktarın ya da kartları ve planlamaları Spaced Repetition eklentisinden taşıyın. Orijinalleriniz asla değiştirilmez ve tekrarlar kaldığı yerden devam eder. Bkz. [İçe ve dışa aktarma](https://decksmd.app/docs/import-export/).

## Ağ kullanımı, hesaplar ve ödemeler

Decks çevrimdışı çalışır ve telemetri göndermez. Ağı yalnızca şu özellikler için kullanır:

- **Deste dizini.** Bir desteyi indirmek için web sitesinde oturum açılmış ücretsiz bir DecksMD hesabı gerekir. Eklenti destenin bilgilerini ve dosyasını `decksmd.app` adresinden, eksik bir deste görselini ise içerik karmasıyla (hash) alır. Kasanızdan hiçbir şey gönderilmez. [Deste dizini koşulları](https://decksmd.app/legal/deck-directory).
- **Yapay zekâ özellikleri.** Bir API anahtarı ekleyene veya ücretsiz deneme sürümü olan ücretli bir abonelik olan DecksMD Pro'yu bağlayana kadar kapalıdır. Kendi anahtarınızla istekler doğrudan seçtiğiniz sağlayıcıya gider; Pro ile, ayarları açtığınızda planınızı ve kullanım hakkınızı yükleyen DecksMD arka ucuna gider. Bir istek yalnızca o özelliğin üzerinde çalıştığı içeriği taşır; asla kasanızın tamamını veya tekrar geçmişinizi taşımaz.
- **API anahtarları** `data.json` içinde değil, eklenti klasöründeki `ai-keys.json` içinde tutulur. iCloud Drive veya Dropbox gibi kasa klasörünün tamamını senkronize eden bir hizmet bu dosyayı da kopyalar; bunu istemiyorsanız dosyayı orada hariç tutun.
- **Telefon uygulamasına bağlantı.** Decks sekmesinin alt bilgisi DecksMD uygulamasının sayfasına bağlantı verir. Bu, eklentiyle birlikte gelen bir metindir: göstermek için hiçbir şey indirilmez.

Ayrıntılar [gizlilik politikasında](https://decksmd.app/legal/privacy).

## Destek

[Sürüm notları](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Çeviri rehberi](./docs/TRANSLATING.md) · [Bana bir kahve ısmarla](https://www.buymeacoffee.com/dscherdil0)

## Lisans

Decks, [`@decks/core`](https://github.com/dscherdi/decks-core) üzerine kuruludur ve **GNU Affero General Public License v3.0 veya sonrası** ile lisanslanmıştır. Copyright (C) 2026 Xherdi Lika. Bkz. [LICENSE](./LICENSE).
