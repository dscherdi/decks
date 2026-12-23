<script lang="ts">
  import { setIcon } from "obsidian";
  import {
    answerImageUrl,
    I18n,
    MAX_EXAM_ANSWER_LENGTH,
    type ExamAnswerDraft,
    type ExamAnswerWay,
  } from "@decks/core";
  import { listenOnHostWindow } from "../../utils/host-window";
  import { firstPicture, pictureAnswer } from "../../utils/pictures";
  import ReviewScratchpad from "../review/ReviewScratchpad.svelte";

  /** An answer in the student's own words: typed, drawn or handed in as a picture. */
  interface Props {
    draft: ExamAnswerDraft;
    /** Drawing and pictures are offered beside typing. */
    pictures: boolean;
    /** Takes the height that is left instead of its own. */
    fills?: boolean;
    disabled: boolean;
    /** Whether a picture pasted now is meant for this question. */
    takesPaste: () => boolean;
    onchange: (change: Partial<ExamAnswerDraft>) => void;
    onfocus: () => void;
  }

  const { draft, pictures, fills = false, disabled, takesPaste, onchange, onfocus }: Props = $props();

  const t = I18n.t.exam;
  const ways: { way: ExamAnswerWay; label: string; icon: string }[] = [
    { way: "type", label: t.answerType, icon: "type" },
    { way: "draw", label: t.answerDraw, icon: "pencil" },
    { way: "picture", label: t.answerPicture, icon: "image" },
  ];

  let root = $state<HTMLElement>();
  let fileInput = $state<HTMLInputElement>();
  let dragging = $state(false);
  let reading = $state(false);
  let failed = $state(false);

  async function addPicture(file: File | null | undefined): Promise<void> {
    if (!file || disabled || reading) return;
    reading = true;
    failed = false;
    try {
      onchange({ picture: await pictureAnswer(file) });
    } catch (error) {
      console.debug("Decks: a picture could not be read", error);
      failed = true;
    } finally {
      reading = false;
    }
  }

  function pickFile(event: Event & { currentTarget: HTMLInputElement }): void {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    void addPicture(file);
  }

  function dropFile(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    dragging = false;
    void addPicture(firstPicture(event.dataTransfer));
  }

  function dragOver(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    dragging = true;
  }

  $effect(() => {
    if (!root || draft.way !== "picture" || disabled) return;
    return listenOnHostWindow(root, {
      paste: (event) => {
        const file = firstPicture(event.clipboardData);
        if (!file || event.defaultPrevented || !takesPaste()) return;
        event.preventDefault();
        void addPicture(file);
      },
    });
  });

  /** A focused button takes its own keys; the exam would read them as "next". */
  function buttonKeys(event: KeyboardEvent): void {
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  }

  function wayKeys(event: KeyboardEvent & { currentTarget: HTMLElement }): void {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return buttonKeys(event);
    event.preventDefault();
    event.stopPropagation();
    const at = (ways.findIndex(({ way }) => way === draft.way) + step + ways.length) % ways.length;
    onchange({ way: ways[at].way });
    event.currentTarget.querySelectorAll<HTMLElement>("button")[at]?.focus();
  }

  function icon(node: HTMLElement, name: string): void {
    setIcon(node, name);
  }
</script>

<div class="decks-exam-answer" class:decks-exam-answer-fills={fills} bind:this={root}>
  {#if pictures}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="decks-exam-ways" role="radiogroup" aria-label={t.answerWays} onkeydown={wayKeys}>
      {#each ways as { way, label, icon: name } (way)}
        <button
          type="button"
          class="decks-exam-way"
          role="radio"
          aria-checked={draft.way === way}
          tabindex={draft.way === way ? 0 : -1}
          {disabled}
          onclick={() => onchange({ way })}
        >
          <span class="decks-exam-way-icon" use:icon={name}></span>
          <span class="decks-exam-way-label">{label}</span>
        </button>
      {/each}
    </div>
  {/if}

  {#if draft.way === "draw"}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="decks-exam-area decks-exam-pad" inert={disabled} onkeydown={buttonKeys}>
      <ReviewScratchpad
        open
        notes={false}
        closable={false}
        strokes={draft.strokes}
        onStrokes={(strokes) => onchange({ strokes })}
      />
    </div>
  {:else if draft.way === "picture"}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="decks-exam-area decks-exam-drop"
      class:decks-exam-drop-over={dragging}
      inert={disabled}
      ondragover={dragOver}
      ondragleave={() => (dragging = false)}
      ondrop={dropFile}
      onkeydown={buttonKeys}
    >
      {#if draft.picture}
        <img class="decks-exam-drop-img" src={answerImageUrl(draft.picture)} alt={t.yourAnswer} />
      {:else}
        <span class="decks-exam-drop-icon" use:icon={"image"}></span>
        <span>{t.dropPicture}</span>
      {/if}
      {#if failed}
        <span class="decks-exam-drop-failed" role="alert">{t.pictureUnreadable}</span>
      {/if}
      <button type="button" class="decks-exam-drop-choose" disabled={reading} onclick={() => fileInput?.click()}>
        {t.chooseFile}
      </button>
      <input
        class="decks-exam-drop-file"
        type="file"
        accept="image/*"
        tabindex="-1"
        aria-hidden="true"
        bind:this={fileInput}
        onchange={pickFile}
      />
    </div>
  {:else}
    <textarea
      class="decks-exam-area decks-exam-text"
      rows="3"
      maxlength={MAX_EXAM_ANSWER_LENGTH}
      placeholder={t.typeAnswerPlaceholder}
      value={draft.text}
      {disabled}
      {onfocus}
      oninput={(event) => onchange({ text: event.currentTarget.value })}
    ></textarea>
  {/if}
</div>

<style>
  .decks-exam-answer {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .decks-exam-ways {
    flex: none;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 3px;
    box-sizing: border-box;
    width: 100%;
    max-width: 330px;
    padding: 3px;
    background: var(--background-modifier-hover);
    border-radius: 8px;
  }

  .decks-exam-way {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-width: 0;
    height: 32px;
    padding: 0 8px;
    font-size: 14px;
    font-weight: 500;
    color: var(--text-muted);
    background: transparent;
    border: none;
    border-radius: 6px;
    box-shadow: none;
    cursor: pointer;
  }

  .decks-exam-way:hover:not(:disabled) {
    color: var(--text-normal);
  }

  .decks-exam-way[aria-checked="true"] {
    font-weight: 600;
    color: var(--text-normal);
    background: var(--background-primary);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  }

  .decks-exam-way-icon {
    flex: none;
    display: flex;
    --icon-size: 16px;
  }

  /* On a narrow pane the words need the room. */
  @container decks-exam (max-width: 380px) {
    .decks-exam-way {
      padding-inline: 4px;
    }

    .decks-exam-way-icon {
      display: none;
    }
  }

  .decks-exam-way-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-exam-area {
    box-sizing: border-box;
    width: 100%;
    border-radius: 8px;
  }

  .decks-exam-text {
    min-height: 5em;
    padding: 10px 12px;
    font-size: var(--font-text-size);
    line-height: var(--line-height-normal);
    resize: vertical;
  }

  .decks-exam-pad {
    display: flex;
    height: 340px;
    overflow: hidden;
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
  }

  .decks-exam-pad :global(.decks-scratchpad-toolbar) {
    padding: 4px 5px;
  }

  .decks-exam-pad :global(.decks-scratchpad-tool) {
    width: 34px;
    height: 34px;
  }

  .decks-exam-pad :global(.decks-scratchpad-tool-active),
  .decks-exam-pad :global(.decks-scratchpad-tool-active:hover) {
    color: var(--text-accent);
    background: color-mix(in srgb, var(--interactive-accent) 24%, transparent);
  }

  .decks-exam-drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    min-height: 200px;
    padding: 16px;
    font-size: 14px;
    text-align: center;
    border: 1.5px dashed var(--background-modifier-border-hover);
  }

  .decks-exam-drop-over {
    background: color-mix(in srgb, var(--interactive-accent) 12%, transparent);
    border-color: var(--interactive-accent);
  }

  .decks-exam-drop-icon {
    display: flex;
    color: var(--text-muted);
    --icon-size: 30px;
    --icon-stroke: 1.6px;
  }

  .decks-exam-drop-img {
    flex: 0 1 auto;
    min-height: 0;
    max-width: 100%;
    max-height: 340px;
    object-fit: contain;
    border-radius: 6px;
  }

  .decks-exam-drop-failed {
    color: var(--text-error);
  }

  .decks-exam-drop-choose {
    flex: none;
  }

  .decks-exam-drop-file {
    display: none;
  }

  /* A question on its own gives the answer the rest of the screen, whichever way it is written. */
  .decks-exam-answer-fills {
    flex: 1 1 auto;
    min-height: 0;
  }

  .decks-exam-answer-fills .decks-exam-area {
    flex: 1 1 0;
    height: auto;
    min-height: 240px;
    resize: none;
  }
</style>
