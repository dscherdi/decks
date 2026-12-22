<script lang="ts">
  import { untrack } from "svelte";
  import {
    CHAT_CUSTOM_MAX,
    I18n,
    type ChatAnswerOptions,
    type ChatLength,
    type ChatStyle,
  } from "@decks/core";
  import type { NotebookController } from "./notebook.svelte";

  interface Props {
    nb: NotebookController;
    /** Wide layouts open beside the header's chip; narrow ones as a sheet. */
    popover: boolean;
    onClose: () => void;
  }

  const { nb, popover, onClose }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;

  const start = untrack(() => nb.answers);
  let style = $state<ChatStyle>(start.style);
  let length = $state<ChatLength>(start.length);
  let beyond = $state(start.beyond);
  let custom = $state(start.custom ?? "");

  const styles: Array<[ChatStyle, string, string]> = [
    ["default", t.styleDefault, t.styleDefaultSub],
    ["tutor", t.styleTutor, t.styleTutorSub],
    ["custom", t.styleCustom, t.styleCustomSub],
  ];
  const lengths: Array<[ChatLength, string]> = [
    ["shorter", t.lengthShorter],
    ["default", t.lengthDefault],
    ["longer", t.lengthLonger],
  ];
  const styleSub = $derived(styles.find(([value]) => value === style)?.[2] ?? "");

  function close(): void {
    const next: ChatAnswerOptions = {
      style,
      length,
      beyond,
      ...(custom.trim() ? { custom: custom.trim() } : {}),
    };
    const same =
      next.style === start.style &&
      next.length === start.length &&
      next.beyond === start.beyond &&
      (next.custom ?? "") === (start.custom ?? "");
    if (!same) nb.setAnswers(next);
    onClose();
  }

  function toggleBeyond(event: KeyboardEvent): void {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    beyond = !beyond;
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && close()} />

<div
  class={popover ? "decks-nb-answers-layer" : "decks-nb-scrim"}
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && close()}
>
  <div
    class={popover ? "decks-nb-answers-pop" : "decks-nb-sheet"}
    role="dialog"
    aria-modal="true"
    aria-label={t.answersTitle}
  >
    {#if !popover}<div class="decks-nb-grab"></div>{/if}
    <h3 class="decks-nb-sheet-title">{t.answersTitle}</h3>
    <div>
      <span class="decks-nb-label">{t.answersStyle}</span>
      <div class="decks-nb-seg" role="radiogroup" aria-label={t.answersStyle}>
        {#each styles as [value, label] (value)}
          <button
            type="button"
            role="radio"
            aria-checked={style === value}
            aria-pressed={style === value}
            onclick={() => (style = value)}>{label}</button
          >
        {/each}
      </div>
      <p class="decks-nb-meta decks-nb-answers-sub">{styleSub}</p>
      {#if style === "custom"}
        <textarea
          class="decks-nb-field decks-nb-answers-custom"
          rows="3"
          maxlength={CHAT_CUSTOM_MAX}
          bind:value={custom}
          placeholder={t.customPlaceholder}
          aria-label={t.styleCustom}
        ></textarea>
        <p class="decks-nb-meta decks-nb-answers-count">
          {custom.length} / {CHAT_CUSTOM_MAX}
        </p>
      {/if}
    </div>
    <div>
      <span class="decks-nb-label">{t.answersLength}</span>
      <div class="decks-nb-seg" role="group" aria-label={t.answersLength}>
        {#each lengths as [value, label] (value)}
          <button
            type="button"
            aria-pressed={length === value}
            onclick={() => (length = value)}>{label}</button
          >
        {/each}
      </div>
    </div>
    <div class="decks-nb-answers-switch">
      <div class="decks-nb-answers-switch-text">
        <span class="decks-nb-answers-switch-name">{t.beyondSwitch}</span>
        <span class="decks-nb-meta">{t.beyondSwitchSub}</span>
      </div>
      <div
        class="checkbox-container"
        class:is-enabled={beyond}
        role="switch"
        tabindex="0"
        aria-checked={beyond}
        aria-label={t.beyondSwitch}
        onclick={() => (beyond = !beyond)}
        onkeydown={toggleBeyond}
      ></div>
    </div>
    <div class="decks-nb-answers-foot">
      <span class="decks-nb-meta">{t.answersScope}</span>
      <button class="mod-cta" type="button" onclick={close}>{t.done}</button>
    </div>
  </div>
</div>

<style>
  .decks-nb-answers-layer {
    position: absolute;
    inset: 0;
    z-index: 20;
  }

  .decks-nb-answers-pop {
    position: absolute;
    top: 44px;
    right: 16px;
    width: min(340px, calc(100% - 32px));
    max-height: calc(100% - 60px);
    overflow-y: auto;
    background: var(--background-primary);
    border-radius: var(--decks-nb-radius);
    box-shadow: var(--decks-nb-float);
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .decks-nb-answers-sub {
    margin: 6px 0 0;
  }

  .decks-nb-answers-custom {
    margin-top: 8px;
    resize: none;
  }

  .decks-nb-answers-count {
    margin: 4px 0 0;
    text-align: end;
  }

  .decks-nb-answers-switch {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
    align-items: center;
  }

  .decks-nb-answers-switch-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-answers-switch-name {
    font-weight: 600;
  }

  .decks-nb-answers-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
</style>
