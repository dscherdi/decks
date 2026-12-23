<script lang="ts">
  import { answerImageUrl, I18n, isDrawnAnswer, type ExamAnswerImage } from "@decks/core";

  /** What the student answered, a picture small beside what was read from it, and what was wrong with it. */
  interface Props {
    text: string;
    image?: ExamAnswerImage | null;
    /** `text` was read from the picture. */
    read?: boolean;
    note?: string;
    /** The picture at full width, where the student has to judge it. */
    large?: boolean;
    render: (content: string, el: HTMLElement) => void;
  }

  const { text, image = null, read = false, note, large = false, render }: Props = $props();

  const t = I18n.t.exam;

  function markdown(el: HTMLElement, content: string): { update(next: string): void } {
    const draw = (next: string): void => {
      el.empty();
      render(next, el);
    };
    draw(content);
    return { update: draw };
  }
</script>

<div class="decks-exam-given" class:decks-exam-given-beside={!!image && !large}>
  {#if image}
    <div class="decks-exam-given-pic" class:decks-exam-given-drawn={isDrawnAnswer(image)} class:decks-exam-given-large={large}>
      <img src={answerImageUrl(image)} alt={t.yourAnswer} />
    </div>
  {/if}
  {#if !image || read}
    <div class="decks-exam-given-words">
      <span class="decks-exam-given-label">{read ? t.readFromPicture : t.yourAnswer}</span>
      {#if text.trim()}
        <div class="decks-exam-given-text" use:markdown={text}></div>
      {:else}
        <div class="decks-exam-given-text">{t.unanswered}</div>
      {/if}
    </div>
  {/if}
</div>
{#if note}
  <div class="decks-exam-note">
    <span class="decks-exam-given-label decks-exam-note-label">{t.whatWentWrong}</span>
    <div class="decks-exam-given-text" use:markdown={note}></div>
  </div>
{/if}

<style>
  .decks-exam-given {
    min-width: 0;
  }

  .decks-exam-given-beside {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    align-items: start;
    gap: 12px;
  }

  .decks-exam-given-pic {
    overflow: hidden;
    border-radius: 6px;
    box-shadow: 0 0 0 1px var(--background-modifier-border);
  }

  .decks-exam-given-pic img {
    display: block;
    width: 100%;
    max-width: 100%;
    max-height: 128px;
    object-fit: cover;
  }

  .decks-exam-given-drawn {
    background: #ffffff;
  }

  .decks-exam-given-drawn img {
    object-fit: contain;
  }

  .decks-exam-given-large img {
    max-height: 46vh;
    object-fit: contain;
  }

  /* Ink on white becomes ink on the dark surface. */
  :global(.theme-dark) .decks-exam-given-drawn {
    filter: invert(0.88);
    box-shadow: 0 0 0 1px #c8c8c8;
  }

  .decks-exam-given-words,
  .decks-exam-note {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .decks-exam-given-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
  }

  .decks-exam-given-text {
    font-size: 14px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .decks-exam-given-text :global(p) {
    margin: 0;
  }

  .decks-exam-given-text :global(p + p) {
    margin-top: 0.5em;
  }

  .decks-exam-note {
    padding: 10px 12px;
    background: color-mix(in srgb, var(--interactive-accent) 22%, transparent);
    border-radius: 6px;
  }

  .decks-exam-note-label {
    color: var(--text-accent);
  }
</style>
