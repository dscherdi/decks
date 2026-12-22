<script lang="ts">
  import { I18n } from "@decks/core";
  import { setIcon } from "obsidian";
  import { OWN_KEY_PROVIDERS, providerLabel, type OwnKeyProvider } from "../utils/ai-model-options";
  import type { AiSetupOptions } from "./types";

  interface Props {
    options: AiSetupOptions;
  }

  const { options }: Props = $props();

  const t = I18n.t;
  const d = t.dashboard;
  const s = t.settings.ai;

  let provider = $state<OwnKeyProvider>("gemini");
  let value = $state("");
  let error = $state("");
  let busy = $state(false);
  const local = $derived(provider === "openai-compatible");

  function icon(el: HTMLElement, name: string): void {
    setIcon(el, name);
  }

  async function turnOn(): Promise<void> {
    const entered = value.trim();
    if (!entered) {
      error = local ? d.aiNeedsUrl : d.aiNeedsKey;
      return;
    }
    busy = true;
    try {
      await options.turnOn(provider, entered);
    } finally {
      busy = false;
    }
  }
</script>

<div class="decks-ai-setup">
  <div class="decks-ai-setup-head">
    <span class="decks-ai-setup-icon" aria-hidden="true" use:icon={"sparkles"}></span>
    <h2 class="decks-ai-setup-title">{d.aiTitle}</h2>
  </div>
  <p class="decks-ai-setup-intro">{d.aiIntro}</p>

  <div class="decks-ai-setup-choices">
    <section class="decks-ai-setup-choice" aria-label={s.providerDecksPro}>
      <h3 class="decks-ai-setup-choice-title">{s.providerDecksPro}</h3>
      <p class="decks-ai-setup-text">{d.aiProDesc}</p>
      <p class="decks-ai-setup-note">{t.credits.startFree}</p>
      <div class="decks-ai-setup-buttons">
        <button type="button" class="mod-cta" onclick={() => options.startProSignIn()}>{s.signIn}</button>
        <button type="button" onclick={() => activeWindow.open(options.pricingUrl(), "_blank")}>{t.credits.seePacks}</button>
      </div>
    </section>

    <section class="decks-ai-setup-choice" aria-label={d.aiOwnKey}>
      <h3 class="decks-ai-setup-choice-title">{d.aiOwnKey}</h3>
      <p class="decks-ai-setup-text">{d.aiOwnKeyDesc}</p>
      <select
        class="dropdown decks-ai-setup-field"
        aria-label={s.provider}
        bind:value={provider}
        onchange={() => {
          value = "";
          error = "";
        }}
      >
        {#each OWN_KEY_PROVIDERS as id (id)}
          <option value={id}>{providerLabel(id)}</option>
        {/each}
      </select>
      <input
        class="decks-ai-setup-field"
        type={local ? "url" : "password"}
        placeholder={local ? "http://localhost:11434/v1" : s.apiKeyPlaceholder}
        aria-label={local ? s.localBaseUrl : s.apiKey}
        aria-invalid={error ? "true" : undefined}
        bind:value
        oninput={() => (error = "")}
        onkeydown={(event) => {
          if (event.key === "Enter") void turnOn();
        }}
      />
      {#if error}
        <p class="decks-ai-setup-error" role="alert">{error}</p>
      {:else}
        <p class="decks-ai-setup-note">{local ? s.localBaseUrlDesc : s.apiKeyDesc}</p>
      {/if}
      <div class="decks-ai-setup-buttons">
        <button type="button" disabled={busy} onclick={() => void turnOn()}>{d.aiTurnOn}</button>
      </div>
    </section>
  </div>

  <p class="decks-ai-setup-note">{d.aiSettingsHint}</p>
</div>

<style>
  .decks-ai-setup {
    max-width: 720px;
    margin: 0 auto;
    padding: var(--size-4-6) var(--size-4-4);
  }

  .decks-ai-setup-head {
    display: flex;
    align-items: center;
    gap: var(--size-4-2);
  }

  .decks-ai-setup-icon {
    display: flex;
    color: var(--text-accent);
  }

  .decks-ai-setup-title {
    margin: 0;
    font-size: var(--h3-size);
  }

  .decks-ai-setup-intro {
    margin: var(--size-4-1) 0 var(--size-4-4);
    color: var(--text-muted);
    font-size: var(--font-ui-small);
  }

  .decks-ai-setup-choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--size-4-3);
    margin-bottom: var(--size-4-3);
  }

  .decks-ai-setup-choice {
    display: flex;
    flex-direction: column;
    gap: var(--size-4-2);
    padding: var(--size-4-3) var(--size-4-4);
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-l);
    background: var(--background-secondary);
  }

  .decks-ai-setup-choice-title {
    margin: 0;
    font-size: var(--font-ui-medium);
  }

  .decks-ai-setup-text,
  .decks-ai-setup-note,
  .decks-ai-setup-error {
    margin: 0;
    font-size: var(--font-ui-small);
  }

  .decks-ai-setup-text {
    color: var(--text-muted);
  }

  .decks-ai-setup-note {
    color: var(--text-faint);
    font-size: var(--font-ui-smaller);
  }

  .decks-ai-setup-error {
    color: var(--text-error);
    font-size: var(--font-ui-smaller);
  }

  .decks-ai-setup-field {
    width: 100%;
  }

  /* Mobile themes paint fields and plain buttons in the card's own grey, so give them an edge. */
  :global(.is-mobile) .decks-ai-setup-field,
  :global(.is-mobile) .decks-ai-setup-buttons button:not(.mod-cta) {
    border: 1px solid var(--background-modifier-border);
    background-color: var(--background-primary);
  }

  .decks-ai-setup-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--size-4-2);
    margin-top: auto;
    padding-top: var(--size-4-1);
  }
</style>
