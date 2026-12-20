<script lang="ts">
  import { onMount } from "svelte";
  import {
    I18n,
    type ExamFeedbackTiming,
    type ExamOptionLabels,
    type ExamSelectionMode,
    type ExamSettings,
    type TypedGradingMode,
  } from "@decks/core";

  interface Props {
    settings: ExamSettings;
    /** Offer "By meaning" grading; it stays listed while selected either way. */
    meaningAvailable: boolean;
    /** Each change, as the whole settings; the parent saves it. */
    onChange: (next: ExamSettings) => void;
    onClose: () => void;
  }

  const { settings, meaningAvailable, onChange, onClose }: Props = $props();
  const t = I18n.t.modals.aiGenerator.notebook;
  const e = I18n.t.exam;
  const p = I18n.t.profiles;

  const FEEDBACK: readonly ExamFeedbackTiming[] = ["end", "immediate"];
  const SELECTION: readonly ExamSelectionMode[] = ["random", "sequential"];
  const GRADING: readonly TypedGradingMode[] = [
    "exact",
    "tolerant",
    "self",
    "meaning",
  ];
  const LABELS: readonly ExamOptionLabels[] = ["letters", "numbers"];

  let done = $state<HTMLButtonElement | null>(null);
  /** Why the last number was refused, shown until a valid one is entered. */
  let refused = $state<string | null>(null);

  onMount(() => done?.focus());

  function patch(next: Partial<ExamSettings>): void {
    onChange({ ...settings, ...next });
  }

  /** The option the select now shows, as its type. */
  function pick<T extends string>(options: readonly T[], value: string, fallback: T): T {
    return options.find((o) => o === value) ?? fallback;
  }

  // A refused number puts the stored value back and says why, rather than leaving it on screen as if kept.
  function commitNumber(
    input: HTMLInputElement,
    min: number,
    max: number,
    stored: number,
    message: string,
    apply: (value: number) => Partial<ExamSettings>
  ): void {
    const parsed = Number.parseInt(input.value, 10);
    if (!Number.isNaN(parsed) && parsed >= min && parsed <= max) {
      refused = null;
      patch(apply(parsed));
    } else {
      input.value = String(stored);
      refused = message;
    }
  }

  function keydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  function switchKey(event: KeyboardEvent, flip: () => void): void {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    flip();
  }
</script>

{#snippet toggle(
  name: string,
  desc: string,
  on: boolean,
  flip: () => void
)}
  <div class="decks-nb-es-switch">
    <div class="decks-nb-es-text">
      <span class="decks-nb-es-name">{name}</span>
      <span class="decks-nb-meta">{desc}</span>
    </div>
    <div
      class="checkbox-container"
      class:is-enabled={on}
      role="switch"
      tabindex="0"
      aria-checked={on}
      aria-label={name}
      onclick={flip}
      onkeydown={(ev) => switchKey(ev, flip)}
    ></div>
  </div>
{/snippet}

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(ev) => ev.target === ev.currentTarget && onClose()}
>
  <div
    class="decks-nb-sheet"
    role="dialog"
    aria-modal="true"
    aria-labelledby="decks-nb-es-title"
    tabindex="-1"
    onkeydown={keydown}
  >
    <div class="decks-nb-grab"></div>
    <div class="decks-nb-es-head">
      <div class="decks-nb-es-headtext">
        <h3 id="decks-nb-es-title" class="decks-nb-sheet-title">
          {t.examSettings}
        </h3>
        <p class="decks-nb-meta decks-nb-es-lead">{t.examSettingsLead}</p>
      </div>
      <button
        class="decks-nb-btn decks-nb-es-done"
        type="button"
        bind:this={done}
        onclick={onClose}>{t.done}</button
      >
    </div>

    <div class="decks-nb-es-fields">
      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.questionCountSetting}</span>
        <span class="decks-nb-meta">{e.questionCountAll}</span>
        <input
          class="decks-nb-field"
          type="number"
          inputmode="numeric"
          min="0"
          max="9999"
          value={settings.questionCount}
          onchange={(ev) =>
            commitNumber(
              ev.currentTarget,
              0,
              9999,
              settings.questionCount,
              p.noticeQuestionCountRange,
              (v) => ({ questionCount: v })
            )}
        />
      </label>

      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.timeLimitSetting}</span>
        <span class="decks-nb-meta">{e.timeLimitOff}</span>
        <input
          class="decks-nb-field"
          type="number"
          inputmode="numeric"
          min="0"
          max="1440"
          value={settings.timeLimitMinutes}
          onchange={(ev) =>
            commitNumber(
              ev.currentTarget,
              0,
              1440,
              settings.timeLimitMinutes,
              p.noticeTimeLimitRange,
              (v) => ({ timeLimitMinutes: v })
            )}
        />
      </label>

      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.passScoreSetting}</span>
        <span class="decks-nb-meta">{e.settingPassMark}</span>
        <input
          class="decks-nb-field"
          type="number"
          inputmode="numeric"
          min="0"
          max="100"
          value={settings.passScorePct}
          onchange={(ev) =>
            commitNumber(
              ev.currentTarget,
              0,
              100,
              settings.passScorePct,
              p.noticePassScoreRange,
              (v) => ({ passScorePct: v })
            )}
        />
      </label>

      {#if refused}<p class="decks-nb-es-error" role="alert">{refused}</p>{/if}

      {@render toggle(
        e.shuffleQuestionsSetting,
        e.settingShuffleQuestions,
        settings.shuffleQuestions,
        () => patch({ shuffleQuestions: !settings.shuffleQuestions })
      )}
      {@render toggle(
        e.shuffleOptionsSetting,
        e.settingShuffleOptions,
        settings.shuffleOptions,
        () => patch({ shuffleOptions: !settings.shuffleOptions })
      )}

      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.feedbackTimingSetting}</span>
        <span class="decks-nb-meta">{e.settingFeedback}</span>
        <select
          class="dropdown decks-nb-field"
          value={settings.feedbackTiming}
          onchange={(ev) =>
            patch({
              feedbackTiming: pick(
                FEEDBACK,
                ev.currentTarget.value,
                settings.feedbackTiming
              ),
            })}
        >
          <option value="end">{e.feedbackEnd}</option>
          <option value="immediate">{e.feedbackImmediate}</option>
        </select>
      </label>

      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.selectionModeSetting}</span>
        <span class="decks-nb-meta">{e.settingSelection}</span>
        <select
          class="dropdown decks-nb-field"
          value={settings.selectionMode}
          onchange={(ev) =>
            patch({
              selectionMode: pick(
                SELECTION,
                ev.currentTarget.value,
                settings.selectionMode
              ),
            })}
        >
          <option value="random">{e.selectionRandom}</option>
          <option value="sequential">{e.selectionSequential}</option>
        </select>
      </label>

      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.typedGradingSetting}</span>
        <span class="decks-nb-meta">{e.settingGrading}</span>
        <select
          class="dropdown decks-nb-field"
          value={settings.typedGrading}
          onchange={(ev) =>
            patch({
              typedGrading: pick(
                GRADING,
                ev.currentTarget.value,
                settings.typedGrading
              ),
            })}
        >
          <option value="exact">{e.gradingExact}</option>
          <option value="tolerant">{e.gradingTolerant}</option>
          <option value="self">{e.gradingSelf}</option>
          {#if meaningAvailable || settings.typedGrading === "meaning"}
            <option value="meaning">{e.gradingMeaning}</option>
          {/if}
        </select>
        {#if settings.typedGrading === "meaning"}
          <span class="decks-nb-meta">{e.gradingMeaningHint}</span>
        {/if}
      </label>

      <label class="decks-nb-es-field">
        <span class="decks-nb-es-name">{e.optionLabelsSetting}</span>
        <span class="decks-nb-meta">{e.settingOptionLabels}</span>
        <select
          class="dropdown decks-nb-field"
          value={settings.optionLabels}
          onchange={(ev) =>
            patch({
              optionLabels: pick(
                LABELS,
                ev.currentTarget.value,
                settings.optionLabels
              ),
            })}
        >
          <option value="letters">{e.optionLabelsLetters}</option>
          <option value="numbers">{e.optionLabelsNumbers}</option>
        </select>
      </label>
    </div>
  </div>
</div>

<style>
  .decks-nb-es-head {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .decks-nb-es-headtext {
    flex: 1;
    min-width: 0;
  }

  .decks-nb-es-lead {
    margin: 4px 0 0;
  }

  .decks-nb-es-done {
    flex: none;
    font-weight: 600;
  }

  .decks-nb-es-fields {
    display: flex;
    flex-direction: column;
    border-radius: var(--decks-nb-radius);
    background: var(--background-secondary);
  }

  .decks-nb-es-fields > * + * {
    border-top: 1px solid var(--background-modifier-border);
  }

  /* Label above a full-width control, so no value is cut off. */
  .decks-nb-es-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 14px;
  }

  .decks-nb-es-field > input,
  .decks-nb-es-field > select {
    margin-top: 6px;
    width: 100%;
    max-width: 100%;
    height: auto;
    min-height: 32px;
    white-space: normal;
  }

  .decks-nb-es-name {
    font-weight: 600;
  }

  .decks-nb-es-switch {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
    align-items: center;
    padding: 12px 14px;
  }

  .decks-nb-es-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .decks-nb-es-error {
    margin: 0;
    padding: 8px 14px;
    color: var(--text-error);
    font-size: var(--font-ui-small);
  }
</style>
