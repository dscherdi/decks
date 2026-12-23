<script lang="ts">
  import { setIcon } from "obsidian";

  /** How much of a goal's day is done, as a ring round its icon; a check once it is whole. */
  interface Props {
    /** From 0 to 1. */
    share: number;
    size?: number;
    icon?: string | null;
  }

  const { share, size = 34, icon = null }: Props = $props();

  const STROKE = 3;
  const radius = $derived((size - STROKE) / 2);
  const round = $derived(2 * Math.PI * radius);
  const whole = $derived(share >= 1);
  const shown = $derived(whole ? "check" : icon);

  function draw(el: HTMLElement, name: string) {
    setIcon(el, name);
    return {
      update(next: string) {
        el.empty();
        setIcon(el, next);
      },
    };
  }
</script>

<span class="decks-goalring" class:decks-goalring-whole={whole} class:decks-goalring-small={icon === null} aria-hidden="true">
  <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
    <circle class="decks-goalring-track" cx={size / 2} cy={size / 2} r={radius} fill="none" stroke-width={STROKE} />
    {#if share > 0}
      <circle
        class="decks-goalring-arc"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke-width={STROKE}
        stroke-linecap="round"
        stroke-dasharray={`${Math.min(1, share) * round} ${round}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    {/if}
  </svg>
  {#if shown}<span class="decks-goalring-icon" use:draw={shown}></span>{/if}
</span>
