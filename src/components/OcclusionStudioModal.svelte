<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { setIcon } from "obsidian";
  import { I18n, parseOcclusionTerms, type OcclusionFindMode, type OcclusionMask } from "@decks/core";
  import DocInfoButton from "./DocInfoButton.svelte";
  import type { OcclusionFindOptions, OcclusionFound } from "../services/AiOcclusionController";
  import { listenOnHostWindow } from "../utils/host-window";

  const o = I18n.t.occlusion;

  export let imageSrc: string | null = null;
  export let imageLabel = "";
  export let initialMasks: OcclusionMask[] = [];
  export let renderMarkdown: (source: string, el: HTMLElement) => void;
  export let onSave: (masks: OcclusionMask[]) => void;
  export let onClose: () => void;
  /** Finds masks with AI; null when AI is off. */
  export let findMasks: ((opts: OcclusionFindOptions) => Promise<OcclusionFound>) | null = null;
  /** Start finding as soon as the studio opens. */
  export let autoFind = false;

  const ai = I18n.t.occlusionAi;
  let aiOpen = false;
  let aiMode: OcclusionFindMode = "labels";
  let aiTerms = "";
  let aiKeep = true;
  let finding: AbortController | null = null;
  let findingMode: OcclusionFindMode = "labels";
  /** What the last request added, for its one-step Undo. */
  let lastFound: string[] = [];
  /** Found boxes not yet selected; they keep a dashed edge until checked. */
  let unchecked = new Set<string>();
  let aiNote: string | null = null;
  $: toCheck = masks.filter((m) => unchecked.has(m.id)).length;
  $: if (selectedId && unchecked.has(selectedId)) {
    const id = selectedId;
    unchecked = new Set([...unchecked].filter((u) => u !== id));
  }

  function icon(node: HTMLElement, name: string) {
    setIcon(node, name);
    return {
      update(next: string) {
        node.empty();
        setIcon(node, next);
      },
    };
  }

  async function find() {
    if (!findMasks || finding) return;
    aiOpen = false;
    aiNote = null;
    const controller = new AbortController();
    finding = controller;
    findingMode = aiMode;
    try {
      const result = await findMasks({
        mode: aiMode,
        terms: parseOcclusionTerms(aiTerms),
        existing: masks,
        keepExisting: aiKeep,
        newId: nextMaskId,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.masks.length === 0) {
        aiNote = result.found > 0 ? ai.nothingNew : ai.nothingFound;
        return;
      }
      masks = [...masks, ...result.masks];
      unchecked = new Set(result.masks.map((m) => m.id));
      lastFound = result.masks.map((m) => m.id);
      selectedId = null;
    } catch (e) {
      if (!controller.signal.aborted) {
        aiNote = I18n.format(ai.failed, { error: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      if (finding === controller) finding = null;
    }
  }

  function cancelFind() {
    finding?.abort();
    finding = null;
  }

  /** Takes back everything the last request added. */
  function undoFound() {
    const found = new Set(lastFound);
    masks = masks.filter((m) => !found.has(m.id));
    if (selectedId && found.has(selectedId)) selectedId = null;
    unchecked = new Set();
    lastFound = [];
  }

  onDestroy(() => finding?.abort());

  const MIN_SIZE = 1;

  let masks: OcclusionMask[] = initialMasks.map((m) => ({ ...m }));
  let selectedId: string | null = masks.length > 0 ? masks[0].id : null;
  let stageEl: HTMLDivElement;
  let previewEl: HTMLDivElement | undefined;

  type DragMode = "draw" | "move" | "resize";
  interface DragState {
    mode: DragMode;
    id: string;
    startX: number;
    startY: number;
    origin: OcclusionMask;
  }
  let drag: DragState | null = null;

  function randomMaskId(): string {
    // Random so a mask's id is a stable, globally-unique identity (the card id
    // is keyed on it). The "m" prefix keeps an all-digit hash from being read
    // back as a YAML number. Assigned once here and persisted; never reissued.
    const rand =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    return `m${rand}`;
  }

  function nextMaskId(): string {
    const used = new Set(masks.map((m) => m.id));
    let id = randomMaskId();
    while (used.has(id)) id = randomMaskId();
    return id;
  }

  function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
  }

  function pointerPercent(e: PointerEvent): { x: number; y: number } {
    const rect = stageEl.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    return { x: clamp(x, 0, 100), y: clamp(y, 0, 100) };
  }

  function onStagePointerDown(e: PointerEvent) {
    if (!stageEl || finding) return;
    // Begin drawing a new mask on empty-stage press.
    const { x, y } = pointerPercent(e);
    const id = nextMaskId();
    const mask: OcclusionMask = { id, x, y, w: MIN_SIZE, h: MIN_SIZE, answer: "" };
    masks = [...masks, mask];
    selectedId = id;
    drag = { mode: "draw", id, startX: x, startY: y, origin: { ...mask } };
    stageEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onMaskPointerDown(e: PointerEvent, mask: OcclusionMask) {
    e.stopPropagation();
    selectedId = mask.id;
    const { x, y } = pointerPercent(e);
    drag = { mode: "move", id: mask.id, startX: x, startY: y, origin: { ...mask } };
    stageEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onHandlePointerDown(e: PointerEvent, mask: OcclusionMask) {
    e.stopPropagation();
    selectedId = mask.id;
    const { x, y } = pointerPercent(e);
    drag = { mode: "resize", id: mask.id, startX: x, startY: y, origin: { ...mask } };
    stageEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onStagePointerMove(e: PointerEvent) {
    if (!drag) return;
    const { x, y } = pointerPercent(e);
    const dx = x - drag.startX;
    const dy = y - drag.startY;
    masks = masks.map((m) => {
      if (m.id !== drag!.id) return m;
      const o = drag!.origin;
      if (drag!.mode === "move") {
        return {
          ...m,
          x: clamp(o.x + dx, 0, 100 - o.w),
          y: clamp(o.y + dy, 0, 100 - o.h),
        };
      }
      // draw + resize both grow the box from its origin corner.
      const nx = drag!.mode === "draw" ? Math.min(drag!.startX, x) : o.x;
      const ny = drag!.mode === "draw" ? Math.min(drag!.startY, y) : o.y;
      const nw =
        drag!.mode === "draw"
          ? Math.abs(x - drag!.startX)
          : clamp(o.w + dx, MIN_SIZE, 100 - o.x);
      const nh =
        drag!.mode === "draw"
          ? Math.abs(y - drag!.startY)
          : clamp(o.h + dy, MIN_SIZE, 100 - o.y);
      return {
        ...m,
        x: clamp(nx, 0, 100),
        y: clamp(ny, 0, 100),
        w: clamp(nw, MIN_SIZE, 100 - clamp(nx, 0, 100)),
        h: clamp(nh, MIN_SIZE, 100 - clamp(ny, 0, 100)),
      };
    });
  }

  function endDrag(e: PointerEvent) {
    if (!drag) return;
    try {
      stageEl.releasePointerCapture(e.pointerId);
    } catch {
      /* capture may already be released */
    }
    drag = null;
  }

  function deleteMask(id: string) {
    masks = masks.filter((m) => m.id !== id);
    if (selectedId === id) selectedId = masks.length > 0 ? masks[0].id : null;
  }

  function selectMask(id: string) {
    selectedId = id;
  }

  let hoverId: string | null = null;

  // Keep the selected box's list row scrolled into view (e.g. when it's
  // selected by clicking the mask on the canvas).
  function revealIfActive(node: HTMLElement, active: boolean) {
    if (active) node.scrollIntoView({ block: "nearest" });
    return {
      update(next: boolean) {
        if (next) node.scrollIntoView({ block: "nearest" });
      },
    };
  }

  // Auto-grow the textarea to its content. Re-runs on input and when the bound
  // value changes (switching boxes). Uses setCssProps per plugin lint rules.
  function autogrow(node: HTMLTextAreaElement, _value: string) {
    const fit = () => {
      node.setCssProps({ height: "auto" });
      node.setCssProps({ height: `${node.scrollHeight}px` });
    };
    fit();
    node.addEventListener("input", fit);
    return {
      update() {
        fit();
      },
      destroy() {
        node.removeEventListener("input", fit);
      },
    };
  }

  $: selected = masks.find((m) => m.id === selectedId) ?? null;

  $: if (previewEl && selected) {
    previewEl.empty();
    if (selected.answer.trim().length > 0) {
      renderMarkdown(selected.answer, previewEl);
    }
  }

  function save() {
    // Round to keep the written YAML tidy.
    const rounded = masks.map((m) => ({
      ...m,
      x: Math.round(m.x * 10) / 10,
      y: Math.round(m.y * 10) / 10,
      w: Math.round(m.w * 10) / 10,
      h: Math.round(m.h * 10) / 10,
    }));
    onSave(rounded);
  }

  let rootEl: HTMLDivElement;

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (autoFind) void find();
    return listenOnHostWindow(rootEl, { keydown: onKey });
  });
</script>

<div class="decks-occlusion-studio" bind:this={rootEl}>
  <div class="decks-occlusion-studio-header">
    <span class="decks-occlusion-studio-title">{o.studioTitle}</span>
    <span class="decks-occlusion-studio-hint">{o.drawHint}</span>
    {#if findMasks}
      <div class="decks-occlusion-ai-controls">
        {#if finding}
          <span class="decks-occlusion-ai-status" aria-live="polite">{findingMode === "parts" ? ai.findingParts : ai.findingLabels}</span>
          <button type="button" on:click={cancelFind}>{o.cancel}</button>
        {:else}
          <button type="button" class="decks-occlusion-ai-find" on:click={() => void find()}>
            <span class="decks-occlusion-ai-icon" use:icon={"sparkles"} aria-hidden="true"></span>
            {aiMode === "parts" ? ai.findParts : ai.findLabels}
          </button>
          <button
            type="button"
            class="clickable-icon decks-occlusion-ai-more"
            aria-label={ai.options}
            aria-expanded={aiOpen}
            on:click={() => (aiOpen = !aiOpen)}
            use:icon={"chevron-down"}
          ></button>
        {/if}
      </div>
    {/if}
    <DocInfoButton path="cards/image-occlusion" />
  </div>

  <div class="decks-occlusion-studio-body">
    <div class="decks-occlusion-studio-canvas">
      <!-- svelte-ignore a11y-no-static-element-interactions -->
      <div
        class="decks-occlusion-stage decks-occlusion-studio-stage"
        bind:this={stageEl}
        on:pointerdown={onStagePointerDown}
        on:pointermove={onStagePointerMove}
        on:pointerup={endDrag}
        on:pointercancel={endDrag}
      >
        {#if imageSrc}
          <img class="decks-occlusion-image" src={imageSrc} alt={imageLabel} draggable="false" />
        {:else}
          <div class="decks-occlusion-missing">{I18n.format(o.imageNotFound, { name: imageLabel })}</div>
        {/if}

        {#each masks as mask (mask.id)}
          <div
            class="decks-occlusion-mask decks-occlusion-studio-mask"
            class:decks-occlusion-mask-selected={mask.id === selectedId || mask.id === hoverId}
            class:decks-occlusion-mask-suggested={unchecked.has(mask.id)}
            style:left={`${mask.x}%`}
            style:top={`${mask.y}%`}
            style:width={`${mask.w}%`}
            style:height={`${mask.h}%`}
            on:pointerdown={(e) => onMaskPointerDown(e, mask)}
            role="button"
            tabindex="0"
          >
            <button
              type="button"
              class="decks-occlusion-mask-delete"
              aria-label={o.deleteBox}
              on:pointerdown|stopPropagation
              on:click|stopPropagation={() => deleteMask(mask.id)}
            >×</button>
            <div
              class="decks-occlusion-resize-handle"
              on:pointerdown={(e) => onHandlePointerDown(e, mask)}
              role="button"
              tabindex="-1"
              aria-label={o.resize}
            ></div>
          </div>
        {/each}
        {#if finding}
          <div class="decks-occlusion-ai-scan" aria-hidden="true"></div>
        {/if}
      </div>
    </div>

    <div class="decks-occlusion-inspector">
      <div class="decks-occlusion-inspector-scroll">
        {#if aiOpen && findMasks && !finding}
          <div class="decks-occlusion-ai-panel">
            <div class="decks-occlusion-list-label" id="decks-occ-what">{ai.whatToFind}</div>
            <div class="decks-occlusion-ai-seg" role="radiogroup" aria-labelledby="decks-occ-what">
              <button type="button" role="radio" aria-checked={aiMode === "labels"} class:is-active={aiMode === "labels"} on:click={() => (aiMode = "labels")}>{ai.labels}</button>
              <button type="button" role="radio" aria-checked={aiMode === "parts"} class:is-active={aiMode === "parts"} on:click={() => (aiMode = "parts")}>{ai.parts}</button>
            </div>
            <div class="decks-occlusion-ai-help">{aiMode === "parts" ? ai.partsHelp : ai.labelsHelp}</div>
            <label class="decks-occlusion-list-label" for="decks-occ-terms">{ai.onlyThese}</label>
            <input id="decks-occ-terms" type="text" placeholder={ai.onlyThesePlaceholder} bind:value={aiTerms} />
            <div class="decks-occlusion-ai-help">{ai.onlyTheseHelp}</div>
            {#if masks.length > 0}
              <label class="decks-occlusion-ai-check">
                <input type="checkbox" bind:checked={aiKeep} />
                {ai.keepBoxes}
              </label>
              <div class="decks-occlusion-ai-help">{ai.keepBoxesHelp}</div>
            {/if}
            <button type="button" class="mod-cta" on:click={() => void find()}>{aiMode === "parts" ? ai.findParts : ai.findLabels}</button>
          </div>
        {/if}
        {#if toCheck > 0 && lastFound.length > 0}
          <div class="decks-occlusion-ai-found" role="status">
            <span>{I18n.format(ai.boxesFound, { count: lastFound.length })}</span>
            <button type="button" on:click={undoFound}>{ai.undo}</button>
          </div>
        {/if}
        {#if aiNote}
          <div class="decks-occlusion-ai-note">{aiNote}</div>
        {/if}
        <div class="decks-occlusion-list-label">
          {o.boxes}{#if toCheck > 0}&nbsp;· {I18n.format(ai.toCheck, { count: toCheck })}{/if}
        </div>
        {#if masks.length === 0}
          <div class="decks-occlusion-empty">{o.noBoxes}</div>
        {:else}
          <div class="decks-occlusion-box-list">
            {#each masks as mask, i (mask.id)}
              <button
                type="button"
                class="decks-occlusion-box-item"
                class:decks-occlusion-box-item-active={mask.id === selectedId}
                use:revealIfActive={mask.id === selectedId}
                on:click={() => selectMask(mask.id)}
                on:mouseenter={() => (hoverId = mask.id)}
                on:mouseleave={() => (hoverId = null)}
              >
                <span class="decks-occlusion-box-item-index" class:decks-occlusion-box-item-suggested={unchecked.has(mask.id)}>{i + 1}</span>
                <span
                  class="decks-occlusion-box-item-answer"
                  class:decks-occlusion-box-item-empty={mask.answer.trim().length === 0}
                >
                  {mask.answer.trim() || o.emptyAnswer}
                </span>
              </button>
            {/each}
          </div>
        {/if}

        {#if selected}
          <div class="decks-occlusion-editor">
            <label class="decks-occlusion-editor-label" for="decks-occ-answer">
              {o.answerLabel}
            </label>
            <textarea
              id="decks-occ-answer"
              class="decks-occlusion-answer-input"
              use:autogrow={selected.answer}
              bind:value={selected.answer}
              placeholder={o.answerPlaceholder}
            ></textarea>
            {#if selected.answer.trim().length > 0}
              <div class="decks-occlusion-preview markdown-rendered" bind:this={previewEl}></div>
            {/if}
          </div>
        {:else if masks.length > 0}
          <div class="decks-occlusion-empty">{o.selectBox}</div>
        {/if}
      </div>

      <div class="decks-occlusion-studio-actions">
        <button type="button" on:click={onClose}>{o.cancel}</button>
        <button type="button" class="mod-cta" on:click={save}>{o.save}</button>
      </div>
    </div>
  </div>
</div>
