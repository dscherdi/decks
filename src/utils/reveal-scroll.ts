export interface ScrollBox {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  getBoundingClientRect(): { top: number };
  scrollTo(options: ScrollToOptions): void;
}

const REVEAL_MARGIN = 8;

// Scroll offset that shows a revealed answer: to the end, never past the answer's top, never back up.
export function revealScrollTarget(scrollTop: number, maxScroll: number, answerTop: number): number | null {
  const target = Math.max(0, Math.min(maxScroll, answerTop));
  return target > scrollTop + 1 ? target : null;
}

// Scrolls whichever of the stack or the area scrolls, so the answer below the anchor shows.
export function scrollAnswerIntoView(
  area: ScrollBox,
  stack: ScrollBox,
  anchor: { getBoundingClientRect(): { top: number } },
  reduceMotion: boolean
): void {
  const scroller = stack.scrollHeight > stack.clientHeight + 1 ? stack : area;
  const top = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const target = revealScrollTarget(scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight, top - REVEAL_MARGIN);
  if (target === null) return;
  scroller.scrollTo({ top: target, behavior: reduceMotion ? "auto" : "smooth" });
}
