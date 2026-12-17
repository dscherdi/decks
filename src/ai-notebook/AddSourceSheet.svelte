<script lang="ts">
  import { I18n } from "@decks/core";
  import { TFile } from "obsidian";
  import { FilePickerModal } from "../utils/file-picker";
  import { IMAGE_EXTENSIONS, PDF_MAX_BYTES } from "../utils/attachments";
  import type { NotebookController } from "./notebook.svelte";
  import { icon } from "./ui";

  interface Props {
    nb: NotebookController;
    onClose: () => void;
  }

  const { nb, onClose }: Props = $props();
  const g = I18n.t.modals.aiGenerator;
  const t = g.notebook;

  let fileInput = $state<HTMLInputElement | null>(null);
  let query = $state("");
  let picked = $state<Set<string>>(new Set());
  let images = $state<string[]>([]);
  let photoFiles = $state<File[]>([]);
  let photoInput = $state<HTMLInputElement | null>(null);
  const photoCount = $derived(images.length + photoFiles.length);
  let busy = $state(false);
  let error = $state<string | null>(null);

  const have = $derived(new Set(nb.sources.map((s) => s.ref)));
  const notes = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const md = nb.app.vault.getMarkdownFiles().filter((f) => !have.has(f.path));
    const hits = q
      ? md.filter((f) => f.path.toLowerCase().includes(q))
      : [...md].sort((a, b) => b.stat.mtime - a.stat.mtime);
    return hits.slice(0, 30);
  });

  function toggle(path: string): void {
    const next = new Set(picked);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    picked = next;
  }

  function folderOf(file: TFile): string {
    return file.parent && file.parent.path !== "/" ? file.parent.path : "";
  }

  async function addPdfBytes(
    bytes: ArrayBuffer,
    name: string,
    path: string | null
  ): Promise<void> {
    if (bytes.byteLength > PDF_MAX_BYTES) {
      error = I18n.format(g.pdfTooLarge, {
        max: Math.round(PDF_MAX_BYTES / (1024 * 1024)),
      });
      return;
    }
    busy = true;
    await nb.addPdf(bytes, name, path);
    busy = false;
    if (nb.error) error = nb.error;
    else onClose();
  }

  function pickVaultPdf(): void {
    const files = nb.app.vault
      .getFiles()
      .filter((f) => f.extension.toLowerCase() === "pdf");
    new FilePickerModal(
      nb.app,
      files,
      (file) =>
        void nb.app.vault
          .readBinary(file)
          .then((bytes) => addPdfBytes(bytes, file.name, file.path)),
      g.deckSearchPlaceholder
    ).open();
  }

  function pickImage(): void {
    const files = nb.app.vault
      .getFiles()
      .filter(
        (f) =>
          IMAGE_EXTENSIONS.includes(f.extension.toLowerCase()) &&
          !images.includes(f.path)
      );
    new FilePickerModal(
      nb.app,
      files,
      (file) => (images = [...images, file.path].slice(0, 10 - photoFiles.length)),
      g.deckSearchPlaceholder
    ).open();
  }

  async function add(): Promise<void> {
    busy = true;
    for (const path of picked) await nb.addNote(path);
    if (photoCount > 0) {
      const date = new Date().toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      });
      await nb.addImages(images, I18n.format(t.photosLabel, { date }), photoFiles);
    }
    busy = false;
    onClose();
  }
</script>

<div
  class="decks-nb-scrim"
  role="presentation"
  onclick={(e) => e.target === e.currentTarget && onClose()}
>
  <div class="decks-nb-sheet" role="dialog" aria-modal="true">
    <div class="decks-nb-grab"></div>
    <h3 class="decks-nb-sheet-title">{t.addSource}</h3>
    <div class="decks-nb-kinds">
      <button
        class="decks-nb-kind"
        type="button"
        disabled={busy}
        onclick={pickVaultPdf}
      >
        <span class="decks-nb-plate"><span use:icon={"file-text"}></span></span>
        <span
          ><span class="decks-nb-kind-name">{t.kindPdf}</span><span
            class="decks-nb-meta">{t.kindPdfVault}</span
          ></span
        >
      </button>
      <button
        class="decks-nb-kind"
        type="button"
        disabled={busy}
        onclick={() => fileInput?.click()}
      >
        <span class="decks-nb-plate"><span use:icon={"upload"}></span></span>
        <span
          ><span class="decks-nb-kind-name">{t.kindPdf}</span><span
            class="decks-nb-meta">{t.kindPdfComputer}</span
          ></span
        >
      </button>
      <button
        class="decks-nb-kind"
        type="button"
        disabled={busy}
        onclick={pickImage}
      >
        <span class="decks-nb-plate"><span use:icon={"image"}></span></span>
        <span
          ><span class="decks-nb-kind-name">{t.kindPhotos}</span><span
            class="decks-nb-meta"
            >{images.length > 0
              ? I18n.format(t.photoCount, { count: images.length })
              : t.kindPdfVault}</span
          ></span
        >
      </button>
      <button
        class="decks-nb-kind"
        type="button"
        disabled={busy || photoCount >= 10}
        onclick={() => photoInput?.click()}
      >
        <span class="decks-nb-plate"><span use:icon={"image-plus"}></span></span>
        <span
          ><span class="decks-nb-kind-name">{t.kindPhotos}</span><span
            class="decks-nb-meta"
            >{photoFiles.length > 0
              ? I18n.format(t.photoCount, { count: photoFiles.length })
              : t.kindPdfComputer}</span
          ></span
        >
      </button>
    </div>
    <input
      class="decks-nb-file"
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      multiple
      bind:this={photoInput}
      onchange={(e) => {
        const files = Array.from(e.currentTarget.files ?? []);
        e.currentTarget.value = "";
        photoFiles = [...photoFiles, ...files].slice(0, 10 - images.length);
      }}
    />
    <input
      class="decks-nb-file"
      type="file"
      accept="application/pdf,.pdf"
      bind:this={fileInput}
      onchange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file)
          void file
            .arrayBuffer()
            .then((bytes) => addPdfBytes(bytes, file.name, null));
      }}
    />

    <input
      class="decks-nb-field"
      type="search"
      bind:value={query}
      placeholder={t.findNote}
      aria-label={t.findNote}
    />
    {#if !query.trim()}<span class="decks-nb-ov">{t.recentNotes}</span>{/if}
    <div class="decks-nb-notes">
      {#each notes as file (file.path)}
        <button
          class="decks-nb-note"
          type="button"
          role="checkbox"
          aria-checked={picked.has(file.path)}
          onclick={() => toggle(file.path)}
        >
          <span
            class="decks-nb-check"
            class:decks-nb-check-on={picked.has(file.path)}
            aria-hidden="true"
          >
            {#if picked.has(file.path)}<span use:icon={"check"}></span>{/if}
          </span>
          <span class="decks-nb-note-text">
            <span class="decks-nb-note-name" dir="auto">{file.basename}</span>
            <span class="decks-nb-meta" dir="auto">{folderOf(file)}</span>
          </span>
        </button>
      {/each}
    </div>
    {#if error}<p class="decks-nb-error">{error}</p>{/if}
    <button
      class="decks-nb-btn decks-nb-btn-primary"
      type="button"
      disabled={(picked.size === 0 && photoCount === 0) || busy}
      onclick={() => void add()}
    >
      {photoCount > 0 && picked.size === 0
        ? I18n.format(t.addPhotos, { count: photoCount })
        : I18n.format(t.addNotes, { count: picked.size })}
    </button>
    <button class="decks-nb-btn" type="button" onclick={onClose}
      >{t.cancel}</button
    >
  </div>
</div>

<style>
  .decks-nb-kinds {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .decks-nb-kind {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 10px;
    height: auto;
    border: 0;
    border-radius: var(--decks-nb-radius);
    background: var(--background-secondary);
    box-shadow: none;
    color: inherit;
    text-align: start;
    white-space: normal;
    cursor: pointer;
  }

  .decks-nb-kind-name {
    display: block;
    font-weight: 600;
  }

  .decks-nb-file {
    display: none;
  }

  .decks-nb-notes {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 32vh;
    overflow-y: auto;
  }

  .decks-nb-note {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 6px;
    height: auto;
    border: 0;
    border-radius: var(--radius-m);
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-note-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .decks-nb-note-name {
    font-weight: 600;
  }

  .decks-nb-error {
    color: var(--text-error);
    margin: 0;
  }
</style>
