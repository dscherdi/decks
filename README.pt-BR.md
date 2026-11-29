<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner.jpg">
    <img src="https://raw.githubusercontent.com/dscherdi/decks/HEAD/decksmd-banner-light.jpg" alt="DecksMD — Transforme suas notas do Obsidian em cartões. Sem sintaxe especial. Sem um baralho separado para montar." width="100%">
  </picture>
</p>

# Decks ![Downloads](https://img.shields.io/github/downloads/dscherdi/decks/total) ![Downloads Latest](https://img.shields.io/github/downloads/dscherdi/decks/latest/total?style=flat-square) ![Release](https://img.shields.io/github/v/release/dscherdi/decks)

[English](./README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Italiano](./README.it.md) · **Português** · [Русский](./README.ru.md) · [Türkçe](./README.tr.md) · [Shqip](./README.sq.md) · [العربية](./README.ar.md) · [हिन्दी](./README.hi.md) · [中文](./README.zh.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

**Transforme suas notas do Obsidian em cartões. Sem sintaxe especial. Sem um baralho separado para montar.**

> **Novo — [Decks Pro](https://decksmd.app/pricing/)** · Gere cartões a partir das suas notas, PDFs e slides digitalizados sem configurar uma chave de API. Experimente grátis — cerca de 100 cartões ou 10 páginas de PDF, sem cartão de crédito. Todo o resto do Decks continua gratuito, e usar sua própria chave de API continua funcionando.

> **Agora no iPhone, iPad e Android — [DecksMD](https://decksmd.app/mobile/)** · Seu cofre, seus cartões, no seu celular — o mesmo markdown, revisado em qualquer lugar.
>
> <a href="https://apps.apple.com/app/id6801156953"><img src="https://developer.apple.com/assets/elements/badges/download-on-the-app-store.svg" alt="Baixar na App Store" height="40" align="middle"></a> <a href="https://play.google.com/store/apps/details?id=app.decksmd"><img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Disponível no Google Play" height="60" align="middle"></a>

> **Baralhos prontos — [explore o diretório de baralhos](https://decksmd.app/decks)** · Baralhos completos que você pode adicionar ao Obsidian com um clique, como cursos de alemão por nível. Veja [Diretório de baralhos](#diretório-de-baralhos).

> **Vem do plugin Spaced Repetition?** Passe para o Decks sem perder seu progresso — o migrador integrado de um clique extrai seus cartões `::` para baralhos limpos do Decks, reescreve cada nota em prosa legível e traz junto seu histórico de revisão, tudo isso sem mexer nas suas notas originais. Você retoma suas revisões exatamente de onde parou. Veja [Vindo do Spaced Repetition](#vindo-do-spaced-repetition).

> **Vem do Anki?** Importe uma exportação `.apkg` do Anki com um clique — seus baralhos, cartões, mídia e histórico de revisão vêm junto, e seus cartões continuam no FSRS-6 exatamente de onde o Anki parou. Veja [Vindo do Anki](#vindo-do-anki).

Adicione a tag `#decks` a um arquivo. Cada título `##` vira a frente de um cartão; o texto abaixo dele vira o verso. Tabelas, oclusão de imagem e destaques `==cloze==` funcionam do mesmo jeito. O agendamento fica a cargo do FSRS-6 — o algoritmo moderno de repetição espaçada.

![Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_showcase.gif)

[Documentação](https://decksmd.app/docs/) · [Site](https://decksmd.app) · [Explorar baralhos](https://decksmd.app/decks) · [Discord](https://discord.com/channels/686053708261228577/1497268419861418035) · [Notas da versão](./release-notes/) · [Me pague um café](https://www.buymeacoffee.com/dscherdil0)

## Por que o Decks

- **Suas notas já são o baralho.** Adicione uma tag a um arquivo; cada título no nível que você escolher vira uma frente, e o texto abaixo dele vira o verso. Se você vem do Anki, não há nada para escrever duas vezes.
- **Quatro formatos, nenhuma sintaxe para aprender.** Títulos, tabelas de duas colunas, oclusão de imagem e `==cloze==` a partir dos destaques que você já usa.
- **Agendamento nativo do FSRS.** Três perfis (Padrão / Intensivo / Treinado), metas de retenção por tag, sem a bagagem do SM-2.
- **Ajuste do algoritmo.** Um otimizador de um clique treina os pesos do FSRS com o seu próprio histórico de revisão — um agendamento melhor para a sua curva de esquecimento, tudo do lado do cliente.
- **Sincronização real entre dispositivos.** O banco de dados é mesclado automaticamente via iCloud/Dropbox — revise no celular e no computador, sem perder histórico.
- **Feito para celular.** Interface de revisão ajustada para toque, que respeita as áreas seguras da tela, testada todos os dias em celulares.

## Início rápido em 60 segundos

1. Instale o **Decks** pelos plugins da comunidade e ative-o.
2. Abra qualquer nota. Adicione `#decks` ao frontmatter dela ou como tag em linha.
3. Escreva um título `##` e, abaixo dele, um parágrafo. Repita para quantos cartões quiser:

   ```markdown
   ---
   tags: [decks/spanish]
   ---

   ## O que significa "Hola"?

   Olá.

   ## Como se diz "Obrigado" em espanhol?

   Gracias.
   ```

4. Clique no **ícone de cérebro** na barra lateral para abrir o painel do Decks. Clique no seu arquivo. Comece a revisar.

O nome do arquivo vira o nome do baralho. Os cartões são sincronizados automaticamente quando você salva a nota.

## Formatos de cartão

O Decks oferece quatro maneiras de escrever cartões. Escolha a que combina com o jeito como você já escreve suas notas.

<details>
<summary><b>Título + parágrafo</b> — o padrão. Cada título no nível configurado (H2 por padrão) é uma frente; o corpo abaixo dele é o verso.</summary>

```markdown
---
tags: [decks/spanish]
---

## O que significa "Hola" em português?

Olá.

## Como se diz "Obrigado" em espanhol?

Gracias.
```

O nome do arquivo vira o nome do baralho. O nível de título é configurável por perfil (H2 por padrão). Títulos acima do nível configurado não viram cartões — eles são mantidos como uma trilha (ex.: `Chapter 1 > Section 2`) anexada a cada cartão como contexto.

Adicione **notas** opcionais a um cartão de título + parágrafo com um comentário do Obsidian (`%%a hint or mnemonic%%`) em qualquer parte do corpo, ou colocando a nota depois de um divisor `---` no fim do corpo. As notas aparecem quando você pede (pressione **N**) durante a revisão, assim como a coluna de notas das tabelas.

</details>

<details>
<summary><b>Tabelas</b> — tabelas markdown de duas colunas, com uma coluna de notas opcional.</summary>

```markdown
## Conceitos

| Pergunta              | Resposta                                                |
| --------------------- | ------------------------------------------------------- |
| O que é fotossíntese? | O processo que as plantas usam para converter luz solar |
| Defina gravidade      | A força que atrai os objetos uns para os outros         |
```

- Primeira coluna = frente, segunda coluna = verso. A linha de cabeçalho é ignorada.
- As tabelas precisam ficar logo abaixo de um título (sem outros parágrafos dentro).
- Adicione uma terceira coluna "Notas" para dicas/mnemônicos que você mostra ou oculta (pressione **N**) durante a revisão.

</details>

<details>
<summary><b>Lacunas</b> — destaque um texto com <code>==text==</code> para escondê-lo.</summary>

```markdown
## O sistema solar

O ==Sol== é a estrela no centro do nosso sistema solar. O planeta mais próximo do Sol é ==Mercúrio==, e o maior planeta é ==Júpiter==.
```

Cada destaque vira um cartão. Durante a revisão, a lacuna ativa aparece como `[...]`; toque para revelar. As lacunas também funcionam dentro de células de tabela. Dois modos de contexto por perfil (ocultar ou mostrar as outras lacunas). Ativado por padrão.

</details>

<details>
<summary><b>Oclusão de imagem</b> — esconda regiões de uma imagem e lembre o que está por baixo. Duas formas: interativa (desenhar caixas) ou uma lista numerada.</summary>

**Interativa (recomendada).** Execute o comando **"Criar oclusão de imagem no cursor"**, escolha uma imagem e desenhe caixas diretamente sobre ela no editor. Digite uma resposta em Markdown/LaTeX para cada caixa, ou deixe-a vazia para apenas esconder um rótulo que já faz parte da imagem. Ela é salva como um bloco de código `decks-occlusion` independente (as coordenadas são porcentagens, então se ajusta a qualquer dispositivo):

````markdown
```decks-occlusion
image: "[[anatomy/heart.png]]"
version: 2
masks:
  - id: m1
    x: 12.5
    y: 30
    w: 18
    h: 9.5
    answer: "**Ventrículo** esquerdo"
  - id: m2
    x: 55
    y: 22
    w: 14
    h: 8
    answer: ""
```
````

Cada caixa é um cartão. Na revisão, a caixa fica escondida na frente e é revelada no verso (com a resposta); no modo de leitura você vê o diagrama com todas as respostas. Edite quando quiser pelo botão **Editar** do bloco ou pelo gerenciador de cartões.

**Lista numerada (simples).** Uma imagem incorporada seguida de uma lista numerada também funciona:

```markdown
## Ossos do braço

![[arm_bones.png]]

1. ==Úmero==
2. ==Rádio==
3. ==Ulna==
```

Cada item da lista é um cartão; a imagem aparece na frente e o item correspondente fica em branco no verso.

As duas formas se baseiam nas lacunas, então as lacunas precisam estar ativadas no perfil e o bloco precisa ficar abaixo de um título analisado.

</details>

<details>
<summary><b>Mais: formato de título, cartões inversos, tags por cartão</b></summary>

**Formato de título** — o nome do arquivo vira a frente, e o arquivo inteiro vira o verso. Escolha "Título da nota" como nível de título no seu perfil.

**Cartões inversos** — adicione `reverse: true` ao frontmatter de um arquivo para gerar automaticamente uma cópia invertida de cada cartão. O progresso é acompanhado separadamente em cada direção.

**Tags por cartão** — adicione `#tag` diretamente nos títulos (ex.: `## What is photosynthesis? #plants #high-school`). As tags são removidas da frente exibida, aparecem como etiquetas durante a revisão e são herdadas pelas linhas de tabela e pelos cartões inversos. Crie "baralhos filtrados" que reúnem todos os cartões com uma determinada tag em todo o cofre.

</details>

### Baralhos de canvas

Crie cartões em um Canvas do Obsidian (`.canvas`) em vez de um arquivo markdown. Cada canvas na pasta configurada vira um baralho; cada nó de texto dentro dele é analisado com os mesmos quatro formatos de cartão acima (título + parágrafo, tabela, lacuna, oclusão de imagem). Um nó de texto pode conter uma tabela inteira de cartões, ou uma frase com lacunas, ou um único título + parágrafo — misture à vontade pelo canvas.

Configure em **Configurações → Baralhos de canvas**:

- **Pasta de baralhos de canvas** — cada `.canvas` dentro desta pasta vira um baralho.
- **Tag de baralho de canvas** — aplicada a todos os baralhos de canvas, para agrupá-los na visão de Tags e para o mapeamento de perfis. O padrão é `#decks/canvas` (que usa o perfil DEFAULT, a menos que você o mapeie para outro).

Os baralhos de canvas se comportam como os baralhos de arquivo em todo lugar: aparecem na lista de baralhos e na visão de Tags, podem entrar em baralhos personalizados por filtro (`deckTag = #decks/canvas`), podem ser editados pelo gerenciador de cartões, e "Abrir arquivo de origem" na revisão abre o canvas e foca o nó de texto de origem.

**Cartões espaciais.** Conecte nós de texto com arestas e cada aresta vira um cartão: o nó de partida é a pergunta, o nó de chegada é a resposta, e o rótulo da aresta é uma dica opcional. Cadeias (A → B → C), um-para-muitos e muitos-para-um funcionam; nós não conectados continuam sendo analisados com os quatro formatos acima.

Um `Decks — Primeiros passos com canvas.canvas` é criado automaticamente em uma pasta `Canvas decks/` na primeira instalação (ou na primeira atualização) para mostrar os formatos na prática.

![Canvas Spatial Cards Demo](https://raw.githubusercontent.com/dscherdi/decks/HEAD/canvas_spatial_cards_demo.gif)

Veja **[decksmd.app/docs/cards/canvas/](https://decksmd.app/docs/cards/canvas/)** para mais detalhes.

## Modelos

Exiba as linhas de uma tabela por meio de um design de cartão que você cria uma única vez. Escreva-o em HTML/CSS ou
Markdown, insira marcadores `{{Column}}` e vincule-o às suas tabelas com uma tag — um modelo dá estilo a todas as
linhas correspondentes.

```decks-html-front
<ruby>{{Word}}<rt>{{Reading}}</rt></ruby>
```

Aponte **Configurações → Modelos de cartão** para uma pasta, coloque a mesma tag em um arquivo de modelo e no título
da tabela, e pronto. Os modelos aceitam faces de frente/verso/notas em HTML ou Markdown, são exibidos em um ambiente
isolado, higienizado e que respeita o tema, e expõem variáveis CSS (`--padding`, `--align`, `--bg`, …) para controle
total do layout — de cartões confortáveis de ler a designs personalizados de borda a borda. Tabelas sem um modelo
correspondente voltam a usar as colunas normais.

Veja **[decksmd.app/docs/cards/templates/](https://decksmd.app/docs/cards/templates/)** para o guia completo e exemplos.

## Baralhos de prova

Use um baralho como uma prova com nota: um conjunto sorteado de questões respondidas de uma só vez, em qualquer
ordem, com um detalhamento dos resultados — e, opcionalmente, um limite de tempo e uma nota mínima para aprovação —
no final. As provas são ativadas por perfil e acrescentam um formato de escrita: um título seguido de uma lista de
tarefas vira um cartão de múltipla escolha.

```markdown
## Qual elemento é um gás nobre?

- [ ] Oxigênio
- [x] Argônio
- [ ] Nitrogênio
```

`- [x]` marca uma opção correta; marcar várias transforma a questão em seleção múltipla.

- Adicione a uma nota a subtag `exams` da sua tag de baralho (por padrão `#decks/exams`) para usar o perfil
  pré-instalado **Exams**, ou ative **Questões de prova** em qualquer perfil.
- Comece pelo menu do baralho (**⋮ → Iniciar prova**) ou clicando em um baralho de prova; uma janela de configuração
  mostra o número de questões e permite ajustar as configurações da prova.
- Além da múltipla escolha, cartões de título e resposta e linhas de tabela são perguntados como questões de
  resposta digitada, e cartões com lacunas mostram a frase com os destaques como lacunas para digitar.
- As respostas digitadas são corrigidas de forma exata, com tolerância a pequenos erros de digitação, ou por
  autoavaliação; os padrões da prova (número de questões, limite de tempo, nota mínima para aprovação, embaralhamento,
  momento do feedback, rótulos das opções) ficam no perfil.
- As provas concluídas são guardadas no banco de dados do plugin, mescladas entre dispositivos e incluídas nos backups.

Um baralho "Prova de demonstração" que mostra todos os formatos de questão é criado na primeira instalação (ou pelo
comando **Criar baralho de prova de demonstração**).

Veja **[decksmd.app/docs/exams/overview/](https://decksmd.app/docs/exams/overview/)** para as regras completas de escrita.

## O que você recebe

- Modo de navegação e sessões de revisão cronometradas com limites diários.
- Perfis por tag (FSRS Padrão / Intensivo, meta de retenção, cotas diárias).
- Baralhos personalizados criados a partir de regras de filtro — ex.: todos os cartões com a tag `#high-school`.
- Modo de prova: sessões de prova com nota, com questões de múltipla escolha, de resposta digitada e de lacuna.
- Estatísticas: mapa de calor, retenção, previsão de revisões futuras, intervalos, distribuição por hora, estatísticas dos botões de resposta.
- Importação e exportação do Anki, backups automáticos, sincronização entre dispositivos com mesclagem.
- Atalhos de teclado: **Espaço** para virar, **1–4** para avaliar.

## Diretório de baralhos

Baralhos prontos estão listados em [decksmd.app/decks](https://decksmd.app/decks). **Open in Obsidian** na página de um baralho o adiciona à seção *Diretório de baralhos* do plugin, onde você pode revisá-lo, mas não editá-lo. Você também pode adicionar um arquivo baixado com **Importar um pacote do Decks (.dpkg)** e compartilhar seus próprios baralhos com **Exportar baralho como pacote do Decks (.dpkg)**.

As imagens, o áudio e o vídeo de um baralho ficam em uma pasta **Decks media** na raiz do cofre, então são sincronizados com o cofre. Os baralhos que você adiciona no app DecksMD também aparecem aqui, com as revisões feitas no app, e os baralhos que você adiciona aqui aparecem no app. Em Configurações → Locais dos arquivos você pode mover a pasta.

**Uso de rede e conta.** Baixar do diretório exige uma conta DecksMD gratuita, na qual você entra pelo site, não pelo plugin. Quando um link de baralho abre no Obsidian, o plugin pede a `decksmd.app` os dados públicos do baralho para a janela de confirmação e depois baixa o baralho com o tíquete de uso único do link. Se uma das imagens de um baralho do diretório estiver faltando na pasta de mídia, por exemplo enquanto o cofre ainda está sincronizando, o plugin busca essa imagem em `decksmd.app` pelo hash do conteúdo quando o cartão é exibido. Nada do seu cofre é enviado. Os baralhos do diretório estão sujeitos aos [termos do diretório de baralhos](https://decksmd.app/legal/deck-directory).

## Assistência de IA (opcional)

O Decks tem recursos de IA opcionais que ficam **desativados até você adicionar uma chave de API ou vincular o DecksMD Pro** em **Configurações → Recursos de IA**:

- **Gerar** — descreva um tema (e, se quiser, anexe notas/imagens) e receba novos cartões, à medida que são gerados, em uma caixa de entrada; fique com os que quiser e salve-os em um novo arquivo ou acrescente-os a um baralho existente, como título + parágrafo, tabela ou canvas.
- **Refatorar** — reescreva um único cartão, ou refatore uma seleção em lote, para deixá-lo mais claro e corrigir a gramática; ou **divida** um cartão denso em vários cartões atômicos. Você revisa cada mudança antes de ela ser aplicada.

**Provedores.** Use o **DecksMD Pro** ou traga sua própria chave para OpenAI, Anthropic (Claude), Google (Gemini) ou qualquer endpoint compatível com OpenAI (inclusive servidores locais como Ollama / LM Studio). Com sua própria chave, você escolhe o provedor e o modelo nas configurações.

**Onde sua chave fica.** As chaves de API, e o token do dispositivo que vincula o plugin ao DecksMD Pro, são guardados em `ai-keys.json` na pasta do plugin (normalmente `.obsidian/plugins/decks/`) e **nunca** são gravados em `data.json`, então ficam fora das configurações do plugin que o Obsidian Sync replica. Um serviço que sincroniza a pasta inteira do cofre, como iCloud Drive, Dropbox, Syncthing ou git, **copia sim** o `ai-keys.json` para os seus outros dispositivos; exclua o arquivo nesse serviço se não quiser isso.

**Transparência — o que é enviado, e para onde.** Nada é enviado a menos que você use um recurso de IA. Uma solicitação leva apenas aquilo com que o recurso trabalha, por exemplo os campos do cartão quando você refatora, ou o seu tema e as notas ou imagens que você anexa quando gera; o seu cofre como um todo e o seu histórico de revisão nunca são enviados. Com sua própria chave, a solicitação vai diretamente do seu dispositivo para o provedor que você configurou, junto com uma instrução embutida que descreve como funcionam os cartões do Decks. Com o DecksMD Pro, ela vai para o backend do DecksMD, que acrescenta as instruções dele e a repassa a um serviço de IA; o seu conteúdo não é armazenado e não é usado para treinamento. Com o DecksMD Pro vinculado, abrir as configurações também carrega o seu plano e a cota restante. O plugin não envia telemetria. O que cada recurso envia está listado por completo na [política de privacidade](https://decksmd.app/legal/privacy).

![Decks AI Generator](https://raw.githubusercontent.com/dscherdi/decks/HEAD/decks_ai_generate.gif)

## Sincronização entre dispositivos

O Decks sincroniza junto com o seu cofre — iCloud Drive, Obsidian Sync, Dropbox, Syncthing, qualquer coisa que compartilhe a pasta do cofre funciona.

O plugin usa dois arquivos:

- **`<plugin folder>/flashcards.db`** — o banco de dados SQLite que guarda o estado FSRS de cada cartão e o histórico de revisão completo. É o snapshot de armazenamento a frio, gravado em disco a cada ~30 minutos quando há atividade nova (e quando o app vai para segundo plano / é descarregado).
- **`<deviceId>.deckssynclog`** — um pequeno arquivo JSONL, só de acréscimo, por dispositivo, na raiz do seu cofre. Cada mudança de estado que você faz — avaliar um cartão, editar um perfil, criar um baralho personalizado, iniciar/encerrar uma sessão de revisão — é registrada aqui como uma única linha curta. Os outros dispositivos leem esses arquivos quando o app ganha foco e reaplicam as entradas no próprio banco de dados.

A extensão própria `.deckssynclog` mantém o arquivo fora do explorador de arquivos do Obsidian; você o vê no Finder/Arquivos, mas ele nunca aparece como nota. O iCloud e outros serviços de sincronização de arquivos transferem esses pequenos arquivos de texto **drasticamente mais rápido** que o banco de dados binário — normalmente em segundos em vez de minutos —, e é por isso que o atraso entre dispositivos do tipo "acabei de avaliar isto no meu Mac, agora vejo no meu iPhone" costuma ficar em torno de 15–30 segundos, e não de 1–2 minutos.

O log se reduz sozinho aos últimos 30 dias quando o plugin é carregado. O estado de longo prazo entre dispositivos (meses ou anos de histórico de revisão) é preservado no banco de dados binário, que continua sincronizando pelo seu serviço de sincronização de arquivos no próprio ritmo, mais lento.

Se o seu serviço de sincronização criar arquivos de cópia em conflito (ex.: o `<deviceId> (Mac's conflicted copy 2026-05-13).deckssynclog` do iCloud), o plugin os detecta, aplica as entradas que só existem neles e renomeia o original para `*.consumed-<timestamp>`, deixando-o de lado para que não seja processado de novo.

## Agendamento personalizado

O FSRS vem com padrões sensatos que funcionam bem logo de cara. Depois de acumular ~100 revisões, você pode treinar os 21 pesos do algoritmo com o seu próprio histórico de revisão e obter agendamentos de cartões ajustados à sua curva de esquecimento específica — o mesmo tipo de coisa que o Anki para desktop faz, mas do lado do cliente, sem servidor, sem telemetria.

**Configurações → Ajuste do algoritmo → Otimizar parâmetros.** O treinamento leva segundos para baralhos típicos; você vê uma comparação de log-loss antes/depois e clica em Aplicar para usar os pesos treinados ou em Descartar para manter os padrões. Treine de novo quando quiser para refinar os pesos à medida que acumula mais revisões.

Os pesos treinados são globais, mas aplicados por perfil — escolha **Treinado** na lista de perfil FSRS de qualquer perfil para incluí-lo. Os perfis intensivos continuam usando seus padrões de menos de um dia; os dados dos cartões existentes são preservados durante o treinamento.

<details>
<summary>Como funciona por dentro</summary>

O otimizador segue a metodologia de referência do open-spaced-repetition: otimizador Adam sobre perda de entropia cruzada binária, taxa de aprendizado com cosine annealing, limitação dos parâmetros aos limites publicados do FSRS-6. O número de passos cresce com o seu histórico de revisão (mais revisões → mais iterações).

A implementação foi validada contra a especificação publicada do FSRS-6 (1396/1396 casos de forward pass coincidem bit a bit) e comparada com 443 milhões de revisões anonimizadas do Anki — a calibração dos padrões incluídos concorda com a recordação empírica com diferença de no máximo 0,8 ponto percentual.

</details>

## Configurações

Abra **Configurações → Decks** para limites diários, metas de retenção, caminhos de busca, duração da sessão e opções de backup. Substituições por tag pelo ícone de engrenagem em qualquer baralho.

<details>
<summary>Todas as configurações</summary>

**Configurações do perfil** (Gerenciar perfis no painel de baralhos):

- Cartões novos por dia, cartões de revisão por dia (por baralho)
- Retenção desejada (padrão 90%)
- Perfil FSRS: Padrão, Intensivo ou Treinado (Treinado fica disponível depois de otimizar os parâmetros)
- Nível de título para a análise (ou "Título da nota" para usar o nome do arquivo)
- Ordem de revisão: pendentes há mais tempo primeiro, ou aleatória
- Lacunas: ativadas por padrão
- Contexto das lacunas: ocultas ou abertas

**Configurações de revisão:** duração da sessão (1–60 min), hora em que o dia de estudo começa (padrão 4h da manhã), opção para ativar os atalhos de teclado.

**Configurações de análise:** analisar o cofre inteiro ou limitar a uma pasta.

**Outras:** intervalo de atualização em segundo plano, número de backups automáticos, logs de depuração.

</details>

## Vindo do Spaced Repetition

Já usa o plugin **Spaced Repetition**? Você pode mudar para o Decks **sem perder seus cartões nem seu histórico de revisão** — e continuar suas revisões exatamente de onde parou.

Abra o migrador pela barra de ferramentas do painel de baralhos (o ícone de cubo) ou execute o comando **"Migrar do plugin Spaced Repetition"**.

**Suas notas originais nunca são alteradas.** A migração é aditiva: ela grava arquivos novos em uma pasta de destino que você escolhe (espelhando sua estrutura) e deixa suas notas de origem exatamente como estão. Executar o migrador de novo simplesmente sobrescreve os arquivos que ele gerou.

**Como funciona**

1. **Escolha uma pasta de origem** para analisar (ou deixe vazio para analisar o cofre inteiro) e uma pasta de destino para o resultado. O Decks encontra todas as notas com cartões antigos — de uma linha (`Front :: Back`), invertidos (`Front ::: Back`), de várias linhas (`?` / `??`), lacunas (`==…==` / `{{…}}`) — e revisões de nota inteira (a tag `#review`).
2. **Cada nota é dividida em dois arquivos limpos.** Um **baralho de cartões** (`<Nota> (Cartões)`) guarda os cartões extraídos no formato padrão do Decks, e uma **nota legível** mantém a prosa — com a sintaxe dos cartões *desfeita* em texto normal (`::` / `:::` viram " — ", `?` / `??` juntam pergunta e resposta, e as lacunas `==…==` / `{{…}}` voltam a ser a resposta). Os separadores que você configurou são respeitados, então isso funciona mesmo que você os tenha personalizado. Nada é removido — sua nota de leitura continua completa.
3. **Os arquivos são vinculados entre si no frontmatter.** A nota legível ganha uma propriedade `Cartões` que aponta para o baralho dela e uma propriedade `Nota de origem` que aponta de volta para o original; o baralho também ganha uma propriedade `Nota de origem`. Se uma nota já usa um desses nomes de propriedade, o migrador o sobrescreve em vez de criar uma duplicata. Suas tags são preservadas — a tag base antiga (ex.: `#flashcards`) é convertida para a tag do Decks que você configurou.
4. **Cartões invertidos viram dois cartões.** Um cartão `Front ::: Back` é expandido em um cartão direto e um cartão trocado no **mesmo** arquivo de baralho, para que cada direção seja agendada de forma independente.
5. **A estrutura aninhada é achatada em contexto.** O SR trata títulos ancestrais e marcadores de lista aninhados como o contexto de um cartão. O Decks captura todo esse caminho na frente do cartão — ex.: um `Function :: Powerhouse` profundamente aninhado vira `Cell Anatomy > Mitochondria > … > Function` — exibido no único nível de título do seu perfil (um H1 isolado com o título da nota é omitido). Escolha qualquer nível pelos perfis pré-instalados **Heading 1–6**.
6. **O roteamento automático inteligente escolhe o melhor layout.** Cartões curtos de uma linha viram linhas de uma **tabela** compacta (sem rolagem sem fim para vocabulário); cartões de várias linhas — com blocos de código, listas ou matemática — viram **títulos**, para que a formatação sobreviva. Você pode mudar isso para *tudo em títulos* ou *tudo em tabelas* na janela.
7. **As revisões de nota inteira também são migradas.** Notas que você revisava como um todo (a tag `#review`) viram cartões do Decks em **modo título** (nome do arquivo = frente, a nota inteira = verso) sob um perfil `…/review` dedicado. O agendamento delas é lido do frontmatter `sr-*` da nota ou do marcador no fim do arquivo.
8. **Seu estado de agendamento é convertido para o FSRS-6.** O Decks lê os metadados antigos `<!--SR:-->` — SM-2 (`due, interval, ease`) ou já FSRS — e os converte em um estado de estabilidade/dificuldade/data de revisão. Cartões invertidos mantêm **dois históricos separados** (leitura vs. recordação), exatamente como o plugin original os guardava.
9. **Um log de revisão é gravado para cada cartão migrado**, então, no momento em que os cartões aparecem no Decks, eles já estão para revisar na data certa e com o intervalo certo — você continua, não recomeça.

Escolha um perfil na janela (ou use o padrão) — o nível de título e as configurações de agendamento dele são aplicados aos baralhos migrados.

## Vindo do Anki

Está saindo do Anki? Você pode trazer sua coleção inteira para o Decks **sem perder cartões, mídia nem histórico de revisão** — e continuar estudando com o FSRS-6.

No Anki, exporte seu baralho (ou a coleção inteira) como **`.apkg`** (**Arquivo → Exportar**, formato *Pacote de baralho do Anki*, com **Incluir mídia** e **Incluir informações de agendamento** marcados). Depois abra o importador pela barra de ferramentas do painel de baralhos ou execute o comando **"Importar do Anki"**, escolha o arquivo e uma pasta de destino, e importe. Funcionam tanto as exportações `.apkg` antigas quanto as modernas (compactadas).

**Sua coleção do Anki nunca é alterada.** A importação é aditiva: ela grava arquivos novos em uma pasta de destino que você escolhe, aninhados sob a tag `#decks/anki`, e deixa o `.apkg` de origem como está. Importar o mesmo arquivo de novo sobrescreve os arquivos que ela gerou e atualiza a mídia deles — então você pode repetir quando quiser.

**Como funciona**

1. **Escolha o `.apkg` e uma pasta de destino.** O Decks o descompacta na memória, lê a coleção do Anki contida nele (no formato antigo ou no novo, compactado) e copia cada arquivo de mídia referenciado para uma pasta `media/` no seu cofre. A hierarquia original de baralhos do Anki (`Parent::Child`) é preservada como pastas.
2. **Cada tipo de nota vira um cartão limpo do Decks.** Notas básicas alternam automaticamente entre uma **tabela** compacta e **títulos** (o mesmo layout inteligente do resto do Decks); as lacunas **cloze** viram destaques `==…==` — inclusive lacunas escritas dentro de MathJax `$…$`; notas **com vários campos / com modelo** ganham um modelo gerado automaticamente, para serem exibidas do jeito que você as desenhou; e os cartões de **oclusão de imagem** do Anki chegam como oclusão nativa do Decks.
3. **Mídia, matemática e tags vêm junto.** Áudio e imagens são incorporados e tocam / são exibidos na revisão; as imagens mantêm o tamanho original em vez de serem ampliadas; LaTeX/MathJax é preservado; suas tags do Anki são agrupadas e organizadas em seções legíveis.
4. **Seu estado de agendamento é convertido para o FSRS-6.** A data de revisão, o intervalo e a facilidade de cada cartão — mais o histórico completo de revisão do Anki — são convertidos em um estado de estabilidade/dificuldade/data de revisão e gravados como log de revisão, então os cartões aparecem **já para revisar na data certa e com o intervalo certo**. Você continua, não recomeça.
5. **Baralhos grandes e cheios de mídia continuam fluidos.** Um baralho grande é dividido automaticamente em arquivos de tamanho limitado, em subpastas — tanto pelo número de cartões quanto pelo número de mídias incorporadas —, para que um baralho com milhares de clipes de áudio ainda abra rápido no Obsidian. Baralhos menores continuam em um único arquivo.
6. **Você acompanha o processo.** Uma barra de progresso mostra cada fase — leitura da coleção, gravação dos baralhos, cópia da mídia, sincronização e importação do histórico de revisão —, então nem mesmo uma importação grande parece travada.

Escolha um perfil na janela (ou use o padrão) — o nível de título e as configurações de agendamento dele são aplicados aos baralhos importados, que ficam aninhados sob a tag `#decks/anki`.

## Notas da versão e suporte

- **Notas da versão** de cada versão ficam em [`release-notes/`](./release-notes/).
- **Converse no Discord** — [entre no servidor](https://discord.com/channels/686053708261228577/1497268419861418035).
- **Apoie o desenvolvimento** — [Me pague um café](https://www.buymeacoffee.com/dscherdil0).
- **Guia de tradução** - [Guia de tradução](./docs/TRANSLATING.md).

## Baseado em

O Decks é construído sobre o **[`@decks/core`](https://github.com/dscherdi/decks-core)** — o motor de código aberto (AGPL-3.0) que implementa a análise, o agendamento FSRS, o log de sincronização e a orquestração de IA. O plugin é a camada específica do Obsidian em volta dele.

## Agradecimentos e alternativas

Um enorme obrigado ao plugin original [Spaced Repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition), de **st3v3nmw**. Ele foi pioneiro nos cartões dentro do Obsidian e continua sendo uma excelente escolha para quem prefere escrever cartões `::` em linha.

O Decks foi criado como alternativa para quem quer uma abordagem de arquitetura diferente: Markdown puramente estrutural (sem sintaxe especial) e sincronização sem conflitos por meio de um banco de dados SQLite local. Se você vem do plugin original e quer experimentar essa abordagem, use o migrador de um clique do Decks para trazer seus cartões e seu histórico de revisão!

## Licença

Este projeto é licenciado sob a **GNU Affero General Public License v3.0 ou posterior** (AGPL-3.0-or-later).

Em resumo: você é livre para usar, modificar e distribuir este software. No entanto, se você o modificar e distribuir
suas alterações — ou modificá-lo e oferecê-lo a usuários por meio de uma rede —, precisa disponibilizar publicamente
seu código-fonte modificado sob a mesma licença AGPL-3.0.

Copyright (C) 2026 Xherdi Lika. Veja o arquivo [LICENSE](./LICENSE) para o texto completo.

---

> Esta tradução é preliminar — correções e sugestões são bem-vindas no rastreador de issues.
