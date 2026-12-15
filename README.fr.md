<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Transformez vos notes Obsidian en cartes mémoire (flashcards). Aucune syntaxe spéciale. Aucun paquet séparé à construire." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · **Français** · [Italiano](./README.it.md) · [Português](./README.pt-BR.md) · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Transformez vos notes Obsidian en cartes mémoire (flashcards). Aucune syntaxe spéciale. Aucun paquet séparé à construire.**

Ajoutez l'étiquette `#decks` à une note. Chaque titre devient le recto d'une carte et le texte en dessous le verso. Les tableaux, les `==highlights==` et les images fonctionnent de la même manière, et les révisions sont planifiées avec FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentation](https://decksmd.app/docs/) · [Site web](https://decksmd.app) · [Explorer les paquets](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Notes de version](./release-notes/) · [Offrez-moi un café](https://www.buymeacoffee.com/dscherdil0)

**Aussi sur iPhone, iPad et Android.** L'application DecksMD ouvre le même coffre, avec les mêmes paquets et un seul historique de révision.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Télécharger dans l’App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Disponible sur Google Play" height="60" align="middle"></a>

## Démarrage rapide

1. Installez **Decks** depuis les plugins communautaires et activez-le.
2. Ajoutez `#decks` dans le frontmatter d'une note, ou comme étiquette dans le texte.
3. Écrivez un titre `##` avec un paragraphe en dessous. Chacun forme une carte :

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## Que signifie "Hola" ?

   Bonjour.
   ```

4. Cliquez sur l'**icône de cerveau** dans la barre latérale et appuyez sur **Réviser**.

Plus de détails dans le [guide de démarrage rapide](https://decksmd.app/docs/getting-started/quick-start/).

## Captures d'écran

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Une note et ses cartes, côte à côte"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Vos paquets : ce qui est à réviser et votre maîtrise de chacun"></td>
  </tr>
  <tr>
    <td align="center">Une note et ses cartes, côte à côte</td>
    <td align="center">Vos paquets : ce qui est à réviser et votre maîtrise de chacun</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Statistiques"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Un examen d'entraînement"></td>
  </tr>
  <tr>
    <td align="center">Statistiques</td>
    <td align="center">Un examen d'entraînement</td>
  </tr>
</table>

## Fonctionnalités

- **[Formats de cartes](https://decksmd.app/docs/cards/overview/)** : titres, tableaux à deux colonnes, `==cloze==`, occlusion d'image, cartes [canvas](https://decksmd.app/docs/cards/canvas/) et [cartes en ligne](https://decksmd.app/docs/cards/inline/) facultatives avec votre propre délimiteur.
- **[Paquets de section](https://decksmd.app/docs/organizing/section-decks/)** : étiquetez un seul titre au lieu de toute la note, et seule cette section est transformée en cartes.
- **[Examens](https://decksmd.app/docs/exams/overview/)** : des examens d'entraînement à partir des mêmes notes, avec choix multiple, réponses saisies et textes à trous, ainsi qu'une limite de temps et un score de réussite facultatifs.
- **[Planification FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)**, avec un [optimiseur](https://decksmd.app/docs/reviewing/optimizer/) qui s'entraîne sur vos propres révisions, sur votre appareil.
- **[Profils](https://decksmd.app/docs/organizing/profiles/)** et **[paquets personnalisés](https://decksmd.app/docs/organizing/custom-decks/)** : des paramètres par étiquette, et des paquets construits à partir de filtres sur tout votre coffre.
- **[Modèles](https://decksmd.app/docs/cards/templates/)** : un seul design de carte pour chaque ligne d'un tableau.
- **[Statistiques](https://decksmd.app/docs/organizing/statistics/)** : carte de chaleur, rétention, prévision, simulation d'étude et plus encore.
- **[Synchronisation](https://decksmd.app/docs/sync/)** : révisez sur plusieurs appareils via iCloud, Obsidian Sync, Dropbox ou Syncthing, et l'historique est fusionné.
- **[Annuaire de paquets](https://decksmd.app/decks)** : des paquets prêts à l'emploi que vous ajoutez en un clic.
- **[Assistance IA](https://decksmd.app/docs/ai/)** (facultative) : générez, réécrivez et scindez des cartes.

## Migration depuis Anki ou Spaced Repetition

Importez un `.apkg` Anki avec ses médias et son historique de révision, ou migrez les cartes et leur planification depuis le plugin Spaced Repetition. Vos originaux ne sont jamais modifiés, et les révisions reprennent là où elles s'étaient arrêtées. Voir [Import et export](https://decksmd.app/docs/import-export/).

## Utilisation du réseau, comptes et paiements

Decks fonctionne hors ligne et n'envoie aucune télémétrie. Il n'utilise le réseau que pour ces fonctionnalités :

- **Annuaire de paquets.** Télécharger un paquet nécessite un compte DecksMD gratuit, avec lequel vous êtes connecté sur le site web. Le plugin récupère les détails et le fichier du paquet depuis `decksmd.app`, ainsi qu'une image de paquet manquante par le hachage de son contenu. Rien de votre coffre n'est envoyé. [Conditions de l'annuaire de paquets](https://decksmd.app/legal/deck-directory).
- **Fonctionnalités IA.** Désactivées tant que vous n'ajoutez pas de clé API ou ne liez pas DecksMD Pro, un abonnement payant avec essai gratuit. Avec votre propre clé, les requêtes vont directement au fournisseur que vous choisissez ; avec Pro, au backend DecksMD, qui charge votre forfait et votre quota lorsque vous ouvrez les paramètres. Une requête ne contient que ce sur quoi la fonctionnalité travaille, jamais tout votre coffre ni votre historique de révision.
- **Les clés API** sont conservées dans `ai-keys.json` dans le dossier du plugin, pas dans `data.json`. Un service qui synchronise tout le dossier du coffre, comme iCloud Drive ou Dropbox, copie aussi ce fichier ; excluez-le dans ce service si vous ne le souhaitez pas.
- **Lien vers l'application mobile.** Le pied de l'onglet Decks renvoie vers la page de l'application DecksMD. C'est du texte intégré au plugin : rien n'est récupéré pour l'afficher.

Détails dans la [politique de confidentialité](https://decksmd.app/legal/privacy).

## Support

[Notes de version](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Guide de traduction](./docs/TRANSLATING.md) · [Offrez-moi un café](https://www.buymeacoffee.com/dscherdil0)

## Licence

Decks est construit sur [`@decks/core`](https://github.com/dscherdi/decks-core) et distribué sous licence **GNU Affero General Public License v3.0 ou ultérieure**. Copyright (C) 2026 Xherdi Lika. Voir [LICENSE](./LICENSE).
