<script lang="ts">
  import {
    I18n,
    checkedQuestionCount,
    generateDeckId,
    setLabel,
    type StudioSet,
  } from "@decks/core";
  import type { TFile } from "obsidian";
  import { FilePickerModal } from "../utils/file-picker";
  import { FolderPickerModal } from "../utils/folder-picker";
  import type { ProfileOpt } from "../components/generator-save";
  import type { SaveFormat } from "../services/FlashcardComposer";
  import type { NotebookController, SaveResult } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    set: StudioSet;
    title: string;
    onClose: () => void;
  }

  const { nb, set, title, onClose }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;

  const rows = $derived(nb.saveable(set));
  const replaced = $derived(nb.replacedIds());
  const skipped = $derived(
    nb.rowsOf(set).filter((r) => !r.keep && !r.saved && !replaced.has(r.id))
      .length
  );
  const questions = $derived(nb.isQuestionSet(set));
  /** What Save writes, counted the way the title says it: a scenario counts its questions. */
  const count = $derived(
    questions
      ? rows.reduce(
          (n, r) =>
            n + Math.max(1, checkedQuestionCount(nb.session.checkOf(r))),
          0
        )
      : rows.length
  );
  const heading = $derived(
    I18n.format(questions ? t.saveQuestions : t.saveCards, { count })
  );

  let mode = $state<"new" | "append">("new");
  let name = $state("");
  let folder = $state("");
  let appendFile = $state<TFile | null>(null);
  let format = $state<SaveFormat>("header-paragraph");
  let profiles = $state<ProfileOpt[]>([]);
  let profileId = $state("");
  let result = $state<SaveResult | null>(null);

  const defaultName = $derived(
    `${title} — ${setLabel(set)}`.replace(/[\\/:*?"<>|]/g, "-")
  );

  $effect.pre(() => {
    if (!folder) folder = nb.svc.defaultFolder;
  });

  $effect(() => {
    void nb.svc
      .loadProfiles()
      .then((list) => {
        profiles = list;
        if (!profileId && list[0]) profileId = list[0].id;
      })
      .catch(() => {});
  });

  // A notebook that saved before goes back to the same note.
  $effect(() => {
    const deckId = nb.session.deckId;
    if (!deckId || appendFile) return;
    const file = nb.app.vault
      .getMarkdownFiles()
      .find((f) => generateDeckId(f.path) === deckId);
    if (file) {
      mode = "append";
      appendFile = file;
    }
  });

  function pickNote(): void {
    new FilePickerModal(
      nb.app,
      nb.app.vault.getMarkdownFiles(),
      (file) => (appendFile = file),
      g.deckSearchPlaceholder
    ).open();
  }

  function pickFolder(): void {
    const folders = Array.from(
      new Set(["", ...nb.app.vault.getAllFolders().map((f) => f.path)])
    );
    new FolderPickerModal(
      nb.app,
      folders,
      (path) => (folder = path),
      g.folder
    ).open();
  }

  const canSave = $derived(
    rows.length > 0 && !nb.saving && (mode === "new" || appendFile !== null)
  );

  async function save(): Promise<void> {
    const outcome = await nb.save(
      set,
      mode === "new"
        ? {
            kind: "new",
            folder,
            name: name.trim() || defaultName,
            format,
            profileId,
          }
        : { kind: "append", filePath: appendFile?.path ?? "", format }
    );
    if (outcome?.ok) result = outcome;
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onClose()} />

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && onClose()}
>
  <div class="decks-nb-sheet" role="dialog" aria-modal="true" aria-label={heading}>
    <div class="decks-nb-grab"></div>
    {#if result}
      <div class="decks-nb-saved">
        <span class="decks-nb-plate"><span use:icon={"check"}></span></span>
        <div>
          <p class="decks-nb-saved-title">
            {result.filePath
              ? I18n.format(t.savedTo, { path: result.filePath })
              : t.savedNothing}
          </p>
          <p class="decks-nb-meta">
            {I18n.format(questions ? t.setQuestionCount : t.setCount, {
              count: result.count,
            })}
            {#if result.skipped > 0}{" · "}{I18n.format(g.skippedNotice, {
                count: result.skipped,
              })}{/if}
            {#if result.elsewhere > 0}{" · "}{I18n.format(g.elsewhereNotice, {
                count: result.elsewhere,
              })}{/if}
          </p>
        </div>
      </div>
      <button
        class="decks-nb-btn decks-nb-btn-primary"
        type="button"
        onclick={onClose}>{t.done}</button
      >
    {:else}
      <div>
        <h3 class="decks-nb-sheet-title">{heading}</h3>
        <p class="decks-nb-meta decks-nb-from">
          {I18n.format(t.saveFrom, {
            set: setLabel(set),
          })}{#if skipped > 0}{" · "}{I18n.format(t.skippedStaysOut, {
              count: skipped,
            })}{/if}
        </p>
      </div>
      <div class="decks-nb-seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "new"}
          onclick={() => (mode = "new")}>{t.newNote}</button
        >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "append"}
          onclick={() => (mode = "append")}>{t.addToNote}</button
        >
      </div>
      {#if mode === "new"}
        <label>
          <span class="decks-nb-label">{g.name}</span>
          <input
            class="decks-nb-field"
            type="text"
            bind:value={name}
            placeholder={defaultName}
          />
        </label>
        <div>
          <span class="decks-nb-label">{g.folder}</span>
          <button
            class="decks-nb-btn decks-nb-pick"
            type="button"
            onclick={pickFolder}
          >
            <span use:icon={"folder"}></span>
            <span class="decks-nb-pick-text">{folder || "/"}</span>
          </button>
        </div>
        {#if !questions && profiles.length > 0}
          <label>
            <span class="decks-nb-label">{g.profile}</span>
            <select class="dropdown decks-nb-field" bind:value={profileId}>
              {#each profiles as profile (profile.id)}
                <option value={profile.id}>{profile.name}</option>
              {/each}
            </select>
          </label>
        {/if}
      {:else}
        <div>
          <span class="decks-nb-label">{t.addToNote}</span>
          <button
            class="decks-nb-btn decks-nb-pick"
            type="button"
            onclick={pickNote}
          >
            <span use:icon={"file"}></span>
            <span class="decks-nb-pick-text"
              >{appendFile?.path ?? g.deckSearchPlaceholder}</span
            >
          </button>
        </div>
      {/if}
      {#if !questions}
        <div>
          <span class="decks-nb-label">{g.format}</span>
          <div class="decks-nb-seg" role="group">
            <button
              type="button"
              aria-pressed={format === "header-paragraph"}
              onclick={() => (format = "header-paragraph")}
              >{g.formatHeader}</button
            >
            <button
              type="button"
              aria-pressed={format === "table"}
              onclick={() => (format = "table")}>{g.formatTable}</button
            >
          </div>
        </div>
      {/if}
      <p class="decks-nb-meta">{t.saveNote}</p>
      {#if nb.error}<p class="decks-nb-error">{nb.error}</p>{/if}
      <button
        class="decks-nb-btn decks-nb-btn-primary"
        type="button"
        disabled={!canSave}
        onclick={() => void save()}
      >
        {heading}
      </button>
      <button class="decks-nb-btn" type="button" onclick={onClose}
        >{t.cancel}</button
      >
    {/if}
  </div>
</div>

<style>
  .decks-nb-from {
    margin: 4px 0 0;
  }

  .decks-nb-pick {
    width: 100%;
    justify-content: flex-start;
  }

  .decks-nb-pick-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .decks-nb-saved {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }

  .decks-nb-saved-title {
    margin: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .decks-nb-saved .decks-nb-meta {
    margin: 4px 0 0;
  }

  .decks-nb-error {
    color: var(--text-error);
    margin: 0;
  }
</style>
