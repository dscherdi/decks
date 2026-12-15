<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Transforme suas notas do Obsidian em cartões. Sem sintaxe especial. Sem um baralho separado para montar." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · **Português** · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Transforme suas notas do Obsidian em cartões. Sem sintaxe especial. Sem um baralho separado para montar.**

Adicione a tag `#decks` a uma nota. Cada título vira a frente de um cartão, e o texto abaixo dele, o verso. Tabelas, `==highlights==` e imagens funcionam do mesmo jeito, e as revisões são agendadas com o FSRS-7.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentação](https://decksmd.app/docs/) · [Site](https://decksmd.app) · [Explorar baralhos](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Notas da versão](./release-notes/) · [Me pague um café](https://www.buymeacoffee.com/dscherdil0)

**Também no iPhone, iPad e Android.** O app DecksMD abre o mesmo cofre, com os mesmos baralhos e um único histórico de revisão.

<a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Baixar na App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Disponível no Google Play" height="60" align="middle"></a>

## Início rápido

1. Instale o **Decks** pelos plugins da comunidade e ative-o.
2. Adicione `#decks` ao frontmatter de uma nota ou como tag em linha.
3. Escreva um título `##` com um parágrafo abaixo dele. Cada um é um cartão:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## O que significa "Hola"?

   Olá.
   ```

4. Clique no **ícone de cérebro** na barra lateral e pressione **Começar a revisar**.

Mais no [guia de início rápido](https://decksmd.app/docs/getting-started/quick-start/).

## Capturas de tela

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/note-and-review.png" alt="Uma nota e seus cartões, lado a lado"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/decks.png" alt="Seus baralhos: o que está pendente e quanto você domina cada um"></td>
  </tr>
  <tr>
    <td align="center">Uma nota e seus cartões, lado a lado</td>
    <td align="center">Seus baralhos: o que está pendente e quanto você domina cada um</td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/statistics.png" alt="Estatísticas"></td>
    <td><img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/screenshots/exam.png" alt="Uma prova de treino"></td>
  </tr>
  <tr>
    <td align="center">Estatísticas</td>
    <td align="center">Uma prova de treino</td>
  </tr>
</table>

## Recursos

- **[Formatos de cartão](https://decksmd.app/docs/cards/overview/)**: títulos, tabelas de duas colunas, `==cloze==`, oclusão de imagem, cartões de [canvas](https://decksmd.app/docs/cards/canvas/) e [cartões em linha](https://decksmd.app/docs/cards/inline/) opcionais, com o seu próprio delimitador.
- **[Baralhos de seção](https://decksmd.app/docs/organizing/section-decks/)**: aplique a tag a um único título em vez da nota inteira, e só essa seção vira cartões.
- **[Provas](https://decksmd.app/docs/exams/overview/)**: provas de treino a partir das mesmas notas, com múltipla escolha, respostas digitadas e preenchimento de lacunas, além de limite de tempo e nota mínima para aprovação opcionais.
- **[Agendamento FSRS-7](https://decksmd.app/docs/reviewing/scheduling/)**, com um [otimizador](https://decksmd.app/docs/reviewing/optimizer/) que treina com as suas próprias revisões, no seu dispositivo.
- **[Perfis](https://decksmd.app/docs/organizing/profiles/)** e **[baralhos personalizados](https://decksmd.app/docs/organizing/custom-decks/)**: configurações por tag e baralhos montados a partir de filtros em todo o cofre.
- **[Modelos](https://decksmd.app/docs/cards/templates/)**: um design de cartão para todas as linhas de uma tabela.
- **[Estatísticas](https://decksmd.app/docs/organizing/statistics/)**: mapa de calor, retenção, previsão, simulação de estudo e mais.
- **[Sincronização](https://decksmd.app/docs/sync/)**: revise em vários dispositivos via iCloud, Obsidian Sync, Dropbox ou Syncthing, e o histórico é mesclado.
- **[Diretório de baralhos](https://decksmd.app/decks)**: baralhos prontos que você adiciona com um clique.
- **[Assistência de IA](https://decksmd.app/docs/ai/)** (opcional): gere, reescreva e divida cartões.

## Vindo do Anki ou do Spaced Repetition

Importe um `.apkg` do Anki com a mídia e o histórico de revisão, ou migre cartões e agendamentos do plugin Spaced Repetition. Seus originais nunca são alterados, e as revisões continuam de onde pararam. Veja [Importação e exportação](https://decksmd.app/docs/import-export/).

## Uso de rede, contas e pagamentos

O Decks funciona offline e não envia telemetria. Ele usa a rede apenas para estes recursos:

- **Diretório de baralhos.** Baixar um baralho exige uma conta DecksMD gratuita, com login feito no site. O plugin busca os dados e o arquivo do baralho em `decksmd.app`, e uma imagem de baralho que esteja faltando, pelo hash do conteúdo. Nada do seu cofre é enviado. [Termos do diretório de baralhos](https://decksmd.app/legal/deck-directory).
- **Recursos de IA.** Desativados até você adicionar uma chave de API ou vincular o DecksMD Pro, uma assinatura paga com teste gratuito. Com sua própria chave, as solicitações vão direto para o provedor que você escolher; com o Pro, para o backend do DecksMD, que carrega seu plano e sua cota quando você abre as configurações. Uma solicitação leva apenas aquilo com que o recurso trabalha, nunca o seu cofre inteiro nem o seu histórico de revisão.
- **Chaves de API** ficam em `ai-keys.json` na pasta do plugin, não em `data.json`. Um serviço que sincroniza a pasta inteira do cofre, como iCloud Drive ou Dropbox, também copia esse arquivo; exclua-o nesse serviço se não quiser isso.
- **Link para o app de celular.** O rodapé da aba Decks leva à página do app DecksMD. É um texto incluído no plugin: nada é buscado para exibi-lo.

Detalhes na [política de privacidade](https://decksmd.app/legal/privacy).

## Suporte

[Notas da versão](./release-notes/) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Guia de tradução](./docs/TRANSLATING.md) · [Me pague um café](https://www.buymeacoffee.com/dscherdil0)

## Licença

O Decks é construído sobre o [`@decks/core`](https://github.com/dscherdi/decks-core) e licenciado sob a **GNU Affero General Public License v3.0 ou posterior**. Copyright (C) 2026 Xherdi Lika. Veja [LICENSE](./LICENSE).
