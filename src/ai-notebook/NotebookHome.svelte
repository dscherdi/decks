<script lang="ts">
  import {
    I18n,
    notebookSources,
    relativeAge,
    sessionName,
    type AiSession,
    type RelativeUnit,
    type SessionCounts,
  } from "@decks/core";
  import type { AiWorkbenchData } from "../components/ai-workbench-types";
  import type { NotebookSeed } from "./seed";
  import { icon } from "./ui";

  interface Props {
    data: AiWorkbenchData;
    onOpen: (id: string) => void;
    onNew: (seed: NotebookSeed) => void;
    onSetArchived: (id: string, archived: boolean) => void;
    onSetModel: (id: string) => void;
  }

  const {
    data: initial,
    onOpen,
    onNew,
    onSetArchived,
    onSetModel,
  }: Props = $props();
  let data = $state<AiWorkbenchData | null>(null);
  const shown = $derived(data ?? initial);

  /** Fresh data in place, so an open archive list stays open. */
  export function setData(next: AiWorkbenchData): void {
    data = next;
  }
  const g = I18n.t.modals.aiGenerator;
  const h = g.hub;
  const t = g.notebook;

  let showArchived = $state(false);
  const EMPTY: SessionCounts = { staged: 0, flagged: 0, saved: 0 };
  const countsFor = (id: string): SessionCounts => shown.counts[id] ?? EMPTY;
  const live = $derived(shown.sessions.filter((x) => !x.archived));
  const archived = $derived(shown.sessions.filter((x) => x.archived));
  const flaggedIn = $derived(live.filter((x) => countsFor(x.id).flagged > 0));
  const flaggedTotal = $derived(
    flaggedIn.reduce((n, x) => n + countsFor(x.id).flagged, 0)
  );

  const AGE_KEY: Record<RelativeUnit, string> = {
    now: h.ageNow,
    minute: h.ageMinute,
    hour: h.ageHour,
    day: h.ageDay,
    week: h.ageWeek,
  };

  function age(iso: string): string {
    const { unit, count } = relativeAge(iso);
    return unit === "now" ? AGE_KEY.now : I18n.format(AGE_KEY[unit], { count });
  }

  function name(session: AiSession): string {
    return session.notebook?.name ?? sessionName(session) ?? t.untitled;
  }

  function iconOf(session: AiSession): string {
    const first = notebookSources(session)[0];
    if (!first) return "sparkles";
    return first.kind === "pdf"
      ? "file-text"
      : first.kind === "photos"
        ? "image"
        : "file";
  }

  function meta(session: AiSession): { text: string; warn: string | null } {
    const c = countsFor(session.id);
    const sources = notebookSources(session).length;
    const parts = [
      sources > 0
        ? I18n.format(t.sourceCount, { count: sources })
        : t.fromTopic,
    ];
    if (c.flagged > 0)
      return {
        text: parts.join(" · "),
        warn: I18n.format(t.needLook, { count: c.flagged }),
      };
    parts.push(
      c.staged > 0
        ? I18n.format(t.rowToReview, { count: c.staged })
        : c.saved > 0
          ? t.rowAllSaved
          : ""
    );
    parts.push(age(session.touchedAt));
    return { text: parts.filter(Boolean).join(" · "), warn: null };
  }
</script>

<div class="decks-nb decks-nb-home">
  <div class="decks-nb-home-inner">
    <div class="decks-nb-home-head">
      <div>
        <div class="decks-nb-home-title">{t.homeTitle}</div>
        <p class="decks-nb-meta decks-nb-home-lead">{t.homeLead}</p>
      </div>
      {#if shown.model && shown.model.options.length > 1}
        <select
          class="dropdown"
          value={shown.model.selected}
          aria-label={t.menuModel}
          onchange={(e) => onSetModel(e.currentTarget.value)}
        >
          {#each shown.model.options as option (option.id)}
            <option value={option.id}>{option.name}</option>
          {/each}
        </select>
      {/if}
    </div>

    <div class="decks-nb-ov decks-nb-home-ov">{t.newFrom}</div>
    <div class="decks-nb-home-new">
      <button
        class="decks-nb-home-from"
        type="button"
        onclick={() => onNew({ from: "note" })}
      >
        <span class="decks-nb-plate"><span use:icon={"file"}></span></span>
        <span>{t.fromNote}</span>
      </button>
      <button
        class="decks-nb-home-from"
        type="button"
        onclick={() => onNew({ from: "pdf" })}
      >
        <span class="decks-nb-plate"><span use:icon={"file-text"}></span></span>
        <span>{t.fromPdf}</span>
      </button>
      <button
        class="decks-nb-home-from"
        type="button"
        onclick={() => onNew({ from: "photos" })}
      >
        <span class="decks-nb-plate"><span use:icon={"image"}></span></span>
        <span>{t.fromPhotos}</span>
      </button>
      <button
        class="decks-nb-home-from"
        type="button"
        onclick={() => onNew({ from: "topic" })}
      >
        <span class="decks-nb-plate"><span use:icon={"sparkles"}></span></span>
        <span>{t.fromTopic}</span>
      </button>
    </div>

    {#if flaggedTotal > 0}
      <button
        class="decks-nb-home-look"
        type="button"
        onclick={() => onOpen(flaggedIn[0].id)}
      >
        <span class="decks-nb-home-look-icon" use:icon={"alert-triangle"}
        ></span>
        <span class="decks-nb-home-look-text">
          <span class="decks-nb-home-look-title"
            >{I18n.format(t.lookBanner, { count: flaggedTotal })}</span
          >
          <span class="decks-nb-meta"
            >{I18n.format(t.lookBannerSub, { count: flaggedIn.length })}</span
          >
        </span>
        <span use:icon={"chevron-right"}></span>
      </button>
    {/if}

    <div class="decks-nb-home-listhead">
      <span class="decks-nb-ov">{t.notebooks}</span>
      {#if shown.outcome.saved + shown.outcome.discarded > 0}
        <span class="decks-nb-meta"
          >{I18n.format(t.thisWeek, {
            saved: shown.outcome.saved,
            skipped: shown.outcome.discarded,
          })}</span
        >
      {/if}
    </div>
    {#if live.length === 0}
      <p class="decks-nb-meta">{t.noNotebooks}</p>
    {:else}
      <div class="decks-nb-panel decks-nb-home-list">
        {#each live as session (session.id)}
          {@const m = meta(session)}
          <button
            class="decks-nb-home-row"
            type="button"
            onclick={() => onOpen(session.id)}
          >
            <span
              class="decks-nb-plate"
              class:decks-nb-plate-muted={countsFor(session.id).staged === 0}
              ><span use:icon={iconOf(session)}></span></span
            >
            <span class="decks-nb-home-rowtext">
              <span class="decks-nb-home-rowname" dir="auto"
                >{name(session)}</span
              >
              <span class="decks-nb-meta"
                >{m.text}{#if m.warn}{" · "}<span class="decks-nb-home-warn"
                    >{m.warn}</span
                  >{/if}</span
              >
            </span>
            <span use:icon={"chevron-right"}></span>
          </button>
        {/each}
      </div>
    {/if}

    {#if archived.length > 0}
      <button
        class="decks-nb-btn decks-nb-btn-text decks-nb-home-archived"
        type="button"
        onclick={() => (showArchived = !showArchived)}
      >
        {showArchived ? t.hideArchived : t.archivedNotebooks}
      </button>
      {#if showArchived}
        <div class="decks-nb-panel decks-nb-home-list">
          {#each archived as session (session.id)}
            <div class="decks-nb-home-row">
              <span class="decks-nb-plate decks-nb-plate-muted"
                ><span use:icon={iconOf(session)}></span></span
              >
              <span class="decks-nb-home-rowtext">
                <span class="decks-nb-home-rowname" dir="auto"
                  >{name(session)}</span
                >
                <span class="decks-nb-meta">{age(session.touchedAt)}</span>
              </span>
              <button
                class="decks-nb-btn decks-nb-btn-small"
                type="button"
                onclick={() => onSetArchived(session.id, false)}
                >{t.unarchive}</button
              >
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .decks-nb-home {
    overflow-y: auto;
    padding: 20px 16px 24px;
  }

  .decks-nb-home-inner {
    max-width: 720px;
    width: 100%;
    margin: 0 auto;
  }

  .decks-nb-home-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .decks-nb-home-title {
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .decks-nb-home-lead {
    margin: 2px 0 18px;
  }

  .decks-nb-home-ov {
    margin: 0 0 8px 4px;
  }

  .decks-nb-home-new {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 16px;
  }

  .decks-nb-home-from {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 14px 6px;
    height: auto;
    border: 0;
    border-radius: var(--decks-nb-radius);
    background: var(--background-primary);
    box-shadow: var(--decks-nb-ring);
    color: var(--text-normal);
    font-weight: 600;
    cursor: pointer;
  }

  .decks-nb-home-look {
    width: 100%;
    height: auto;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px;
    margin-bottom: 18px;
    border: 0;
    border-radius: var(--decks-nb-radius);
    background: var(--decks-nb-warn-bg);
    box-shadow: none;
    color: var(--text-normal);
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-home-look-icon {
    color: var(--decks-nb-warn);
  }

  .decks-nb-home-look-text {
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  .decks-nb-home-look-title {
    font-weight: 600;
  }

  .decks-nb-home-listhead {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin: 0 4px 8px;
  }

  .decks-nb-home-list {
    display: flex;
    flex-direction: column;
    padding: 4px 0;
  }

  .decks-nb-home-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    width: 100%;
    height: auto;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }

  .decks-nb-home-rowtext {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .decks-nb-home-rowname {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .decks-nb-home-warn {
    color: var(--decks-nb-warn);
  }

  .decks-nb-home-archived {
    margin: 12px 0 8px;
  }
</style>
