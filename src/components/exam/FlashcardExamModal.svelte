<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import {
    answerFromDraft,
    editProse,
    emptyAnswerDraft,
    EXAM_TARGET_BLANK,
    examAnswerMarkdown,
    examQuestionText,
    groupExamExercises,
    I18n,
    type AttemptMiss,
    type WeakSection,
    formatPageList,
    missesSectionCards,
    missesSummary,
    weakSections,
    type ExamAnswerDraft,
    type ExamAnswerImage,
    type ExamAttempt,
    type ExamQuestion,
    type ExamQuestionOutcome,
    type ExamSession,
    type ExamJudge,
    type JudgeOutcome,
    judgePending,
    judgeTimeoutMs,
  } from "@decks/core";
  import type { Flashcard } from "../../database/types";
  import { listenOnHostWindow } from "../../utils/host-window";
  import { enlargeFigures } from "../../utils/zoomable-figures";
  import { titleText } from "../../utils/title-text";
  import { replaceMarker } from "../../utils/code-clozes";
  import { encodeDrawing } from "../../utils/pictures";
  import ExamAnswerBox from "./ExamAnswerBox.svelte";
  import ExamGiven from "./ExamGiven.svelte";
  import DocInfoButton from "../DocInfoButton.svelte";
  import BackButton from "../../dashboard/BackButton.svelte";

  export let attempt: ExamAttempt;
  export let deckName: string;
  export let renderMarkdown: (
    content: string,
    el: HTMLElement,
    sourcePath?: string
  ) => Promise<void>;
  const renderTitle = (source: string, el: HTMLElement): void => void renderMarkdown(source, el);
  // Host persists the attempt (+ stamping) and returns previous attempts.
  export let onFinished: (result: ReturnType<ExamAttempt["finish"]>) => Promise<ExamSession[]>;
  export let confirmSubmit: (unansweredCount: number) => Promise<boolean>;
  export let confirmQuit: () => Promise<boolean>;
  export let onQuit: () => void;
  export let onRetake: () => void;
  export let onComplete: () => void;
  export let isActive: (() => boolean) | undefined = undefined;
  /** Opens a picture, diagram or occlusion image from a question in the lightbox. */
  export let onEnlarge: (figure: HTMLElement) => void = () => {};
  /** A back arrow before the title that quits as the Quit button does. */
  export let showBack = false;
  /** Where the missed cards came from, and how many cards each page carries.
   *  Absent when the workbench never wrote these cards. */
  export let missOrigins:
    | ((
        cards: Flashcard[],
      ) => Promise<{
        pages: Record<string, number | null>;
        cardsByPage: Record<number, number>;
        sourceRef: string;
        sourceHash: string | null;
      }>)
    | undefined = undefined;
  /** Open a workbench session aimed at these pages. */
  export let onSessionFromMisses:
    | ((seed: { pages: number[]; sourceRef: string; sourceHash: string | null }) => void)
    | undefined = undefined;
  /** Hand these cards to the batch repair flow. */
  export let onRepairCards: ((cardIds: string[]) => void) | undefined = undefined;
  /** Checks answers by meaning; resolves to null when that cannot run. */
  export let judge: (() => Promise<ExamJudge | null>) | undefined = undefined;

  const t = I18n.t.exam;
  const OPTION_KEYS = "abcdefghi";

  type Phase = "question" | "review" | "results";
  let phase: Phase = "question";
  let currentIndex = attempt.currentIndex;
  let typedText = "";
  let drafts: ExamAnswerDraft[] = attempt.questions.map((_q, i) => ({ ...emptyAnswerDraft(), text: typedAnswerAt(i) }));
  let selectedIndices: number[] = [];
  let revealed = false; // immediate-mode verdict visible for current question
  let selfPromptVisible = false;
  let finishResult: ReturnType<ExamAttempt["finish"]> | null = null;
  let previousAttempts: ExamSession[] = [];
  let misses: AttemptMiss[] = [];
  let missCardsByPage: Record<number, number> = {};
  let missSourceRef = "";
  let missSourceHash: string | null = null;
  $: missPageByCard = new Map(misses.filter((m) => m.page).map((m) => [m.cardId, m.page as number]));
  $: weakest = weakSections(misses, missCardsByPage);
  $: missPageCount = misses.filter((m) => m.page !== null).length;
  let submitting = false;
  let judging = false;
  let checkFailed = false;
  let reviewQueue: number[] = [];
  let reviewPos = 0;

  let timeRemainingMs =
    attempt.settings.timeLimitMinutes > 0
      ? attempt.settings.timeLimitMinutes * 60 * 1000
      : 0;
  let timerId: number | null = null;
  let questionShownAt = Date.now();

  $: question = attempt.questions[currentIndex];
  $: total = attempt.questions.length;
  // A lone question is an exercise of one; the screen shows a whole exercise at a time.
  const exercises = groupExamExercises(attempt.questions);
  const exerciseAt: number[] = [];
  exercises.forEach((entry, n) => entry.indices.forEach((i) => (exerciseAt[i] = n)));
  $: exercise = exercises[exerciseAt[currentIndex] ?? 0];
  $: isExercise = exercise.material !== null;
  $: displayOrder =
    question?.displayOrder ?? question?.options?.map((_o, i) => i) ?? [];
  // Bumped when a question is graded: the attempt's own state is not reactive.
  let gradeVersion = 0;
  $: locked = lockedAt(currentIndex, gradeVersion);
  $: outcome = outcomeAt(currentIndex, gradeVersion);
  $: immediate = attempt.settings.feedbackTiming === "immediate";
  $: selfGraded = attempt.settings.typedGrading === "self";
  $: byMeaning = attempt.settings.typedGrading === "meaning";
  $: answeredFlags = refreshAnsweredFlags(currentIndex, phase, revealed);
  // A question answered in the student's own words, with nothing beside it, has the screen to itself.
  $: open = phase === "question" && !!question && !isExercise && inOwnWords(question) && !blankInSentence(question);

  /** Marked by meaning or by the student, so it may be long, drawn or a picture. */
  function inOwnWords(q: ExamQuestion): boolean {
    const grading = attempt.settings.typedGrading;
    return q.kind === "type-in" && (grading === "meaning" || grading === "self");
  }

  function blankInSentence(q: ExamQuestion): boolean {
    return q.isCloze && !!q.clozeContext;
  }

  function lockedAt(i: number, ..._deps: unknown[]): boolean {
    return attempt.isLocked(i);
  }

  function outcomeAt(i: number, ..._deps: unknown[]): ExamQuestionOutcome | null {
    return attempt.getOutcome(i);
  }

  function refreshAnsweredFlags(..._deps: unknown[]): boolean[] {
    return attempt.questions.map((_q, i) => attempt.isAnswered(i));
  }

  function selectedAt(i: number, ..._deps: unknown[]): number[] {
    const given = attempt.getAnswer(i);
    return given?.kind === "options" ? given.selected : [];
  }

  function revealedAt(i: number, ..._deps: unknown[]): boolean {
    return i === currentIndex ? revealed : attempt.isLocked(i);
  }

  /** Make a question of the exercise on screen the one being answered. */
  function focusQuestion(i: number): void {
    if (i !== currentIndex) goTo(i);
  }

  function toggleOptionAt(i: number, fileIndex: number): void {
    focusQuestion(i);
    toggleOption(fileIndex);
  }

  function typeAt(i: number, text: string): void {
    changeDraft(i, { text });
  }

  /** Each way to answer keeps what was entered in it; the one on screen counts. */
  function changeDraft(i: number, change: Partial<ExamAnswerDraft>): void {
    // A picture can finish loading after the student has moved on; it must not pull them back.
    if (!("picture" in change)) focusQuestion(i);
    if (attempt.isLocked(i) || judging || phase !== "question") return;
    const next = { ...drafts[i], ...change };
    drafts = drafts.map((draft, n) => (n === i ? next : draft));
    if (i === currentIndex) typedText = next.text;
    const names = { drawing: t.drawing, picture: t.answerPicture };
    attempt.setAnswer(i, answerFromDraft(next, names, encodeDrawing));
    answeredFlags = refreshAnsweredFlags();
  }

  function optionPrefix(displayPosition: number): string {
    return attempt.settings.optionLabels === "numbers"
      ? `${displayPosition + 1})`
      : `${OPTION_KEYS[displayPosition] ?? "?"})`;
  }

  function formatTime(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }

  function recordScreenTime(): void {
    attempt.addScreenTime(currentIndex, Date.now() - questionShownAt);
    questionShownAt = Date.now();
  }

  function loadQuestionState(): void {
    const given = attempt.getAnswer(currentIndex);
    typedText = drafts[currentIndex].text;
    selectedIndices = given?.kind === "options" ? [...given.selected] : [];
    revealed = attempt.isLocked(currentIndex);
    selfPromptVisible = false;
    checkFailed = false;
  }

  function goTo(i: number): void {
    if (phase !== "question" || i < 0 || i >= total) return;
    recordScreenTime();
    attempt.goTo(i);
    currentIndex = attempt.currentIndex;
    loadQuestionState();
  }

  function toggleOption(fileIndex: number): void {
    if (locked || phase !== "question") return;
    const options = question.options ?? [];
    const multi = options.filter((o) => o.correct).length > 1;
    if (multi) {
      selectedIndices = selectedIndices.includes(fileIndex)
        ? selectedIndices.filter((v) => v !== fileIndex)
        : [...selectedIndices, fileIndex];
    } else {
      selectedIndices = [fileIndex];
    }
    attempt.setAnswer(currentIndex, { kind: "options", selected: selectedIndices });
    answeredFlags = refreshAnsweredFlags();
  }

  // Immediate mode (and self-graded type-ins in any mode): grade/reveal now.
  function submitCurrent(): void {
    if (locked || phase !== "question") return;
    if (question.kind === "type-in" && selfGraded) {
      revealed = true;
      selfPromptVisible = true;
      return;
    }
    if (question.kind === "type-in" && byMeaning && immediate) {
      void checkCurrent();
      return;
    }
    if (immediate) {
      attempt.lockAnswer(currentIndex);
      gradeVersion += 1;
      revealed = true;
      disableClozeInput(currentIndex);
      answeredFlags = refreshAnsweredFlags();
    } else {
      next();
    }
  }

  /** Check the answer on screen by meaning, then lock it or ask the student. */
  async function checkCurrent(): Promise<void> {
    if (judging) return;
    const i = currentIndex;
    judging = true;
    const out = await runJudge([i]);
    judging = false;
    if (phase !== "question" || currentIndex !== i) return;
    if (attempt.needsSelfVerdict(i)) {
      checkFailed = out.failed;
      revealed = true;
      selfPromptVisible = true;
      return;
    }
    attempt.lockAnswer(i);
    gradeVersion += 1;
    revealed = true;
    disableClozeInput(i);
    answeredFlags = refreshAnsweredFlags();
  }

  /** Judge pending answers, giving up after the time so many may take; never throws. */
  async function runJudge(indices: number[] | undefined): Promise<JudgeOutcome> {
    const pending = attempt.pendingJudgements(indices);
    const judgeFn = pending.length > 0 ? ((await judge?.()) ?? null) : null;
    const controller = new AbortController();
    let timer: number | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => {
        controller.abort();
        resolve(null);
      }, judgeTimeoutMs(pending));
    });
    try {
      const judged = await Promise.race([
        judgePending(attempt, judgeFn, indices, controller.signal),
        timeout,
      ]);
      const scope = indices ?? attempt.questions.map((_q, i) => i);
      return judged ?? { unresolved: scope.filter((i) => attempt.needsSelfVerdict(i)), failed: true };
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** The student's verdict on the answer under review; the last one finishes the exam. */
  function giveReviewVerdict(correct: boolean): void {
    const i = reviewQueue[reviewPos];
    if (phase !== "review" || i === undefined) return;
    attempt.setSelfVerdict(i, correct);
    if (reviewPos + 1 < reviewQueue.length) reviewPos += 1;
    else void finalize();
  }

  /** The typed answer; for a picture, what it is called. */
  function typedAnswerAt(i: number): string {
    const given = attempt.getAnswer(i);
    if (given?.kind === "picture") return given.label;
    return given?.kind === "typed" ? given.text : "";
  }

  function pictureAt(i: number): ExamAnswerImage | null {
    const given = attempt.getAnswer(i);
    return given?.kind === "picture" ? given.image : null;
  }

  function giveSelfVerdict(correct: boolean): void {
    attempt.setSelfVerdict(currentIndex, correct);
    attempt.lockAnswer(currentIndex);
    gradeVersion += 1;
    selfPromptVisible = false;
    revealed = true;
    disableClozeInput(currentIndex);
    answeredFlags = refreshAnsweredFlags();
  }

  function next(): void {
    goTo(currentIndex + 1);
  }

  function previous(): void {
    goTo(currentIndex - 1);
  }

  async function requestQuit(): Promise<void> {
    if (phase === "results") {
      onComplete();
      return;
    }
    if (await confirmQuit()) onQuit();
  }

  async function requestSubmit(force = false): Promise<void> {
    if (phase !== "question" || submitting) return;
    submitting = true;
    try {
      const unanswered = attempt.unansweredCount();
      if (!force && unanswered > 0 && !(await confirmSubmit(unanswered))) {
        return;
      }
      recordScreenTime();
      stopTimer();
      if (byMeaning) {
        judging = true;
        const out = await runJudge(undefined);
        judging = false;
        if (out.unresolved.length > 0) {
          checkFailed = out.failed;
          reviewQueue = out.unresolved;
          reviewPos = 0;
          phase = "review";
          return;
        }
      }
      submitting = false;
      await finalize();
    } catch (error) {
      console.error("Submitting exam failed:", error);
    } finally {
      submitting = false;
    }
  }

  /** Grade the attempt, persist it and show the results. */
  async function finalize(): Promise<void> {
    if ((phase !== "question" && phase !== "review") || submitting) return;
    submitting = true;
    try {
      finishResult = attempt.finish();
      phase = "results";
      void loadMisses();
      try {
        previousAttempts = await onFinished(finishResult);
      } catch (error) {
        console.error("Persisting exam attempt failed:", error);
      }
    } finally {
      submitting = false;
    }
  }

  function stopTimer(): void {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  }

  function startTimer(): void {
    if (attempt.settings.timeLimitMinutes <= 0) return;
    const endAt = Date.now() + timeRemainingMs;
    timerId = window.setInterval(() => {
      timeRemainingMs = endAt - Date.now();
      if (timeRemainingMs <= 0) {
        timeRemainingMs = 0;
        void requestSubmit(true);
      }
    }, 1000);
  }

  function isTypingTarget(event: KeyboardEvent): boolean {
    const target = event.target;
    return (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement
    );
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (isActive && !isActive()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      void requestQuit();
      return;
    }
    if (phase !== "question") return;
    if (isTypingTarget(event)) {
      // A multi-line answer takes Enter as text; Cmd/Ctrl+Enter submits it.
      const multiLine = event.target instanceof HTMLTextAreaElement;
      if (event.key === "Enter" && (!multiLine || event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (revealed && locked) next();
        else submitCurrent();
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      previous();
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      next();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (revealed && locked) next();
      else if (immediate || (question?.kind === "type-in" && selfGraded)) submitCurrent();
      else next();
      return;
    }
    if (question?.kind === "multiple-choice") {
      // Both key sets select positionally, whichever label style is set.
      const numeric = parseInt(event.key, 10);
      const letter = OPTION_KEYS.indexOf(event.key.toLowerCase());
      const displayPosition = Number.isNaN(numeric)
        ? letter
        : numeric >= 1 && numeric <= 9
          ? numeric - 1
          : -1;
      if (displayPosition >= 0 && displayPosition < displayOrder.length) {
        event.preventDefault();
        toggleOption(displayOrder[displayPosition]);
      }
    }
  }

  // Mount-time markdown action. Content is wrapped in {#key exercise.key}, so
  // moving to another exercise remounts these; within one, nothing re-renders.
  function renderBlock(el: HTMLElement, content: string): { destroy(): void } {
    el.empty();
    void renderMarkdown(content, el, question?.card.sourceFile ?? "");
    return { destroy() {} };
  }

  // A cloze renders, then its target blank is swapped for the answer input.
  function renderCloze(el: HTMLElement, p: { text: string; index: number }): { destroy(): void } {
    el.empty();
    void renderMarkdown(p.text, el, attempt.questions[p.index]?.card.sourceFile ?? "").then(() => {
      swapSentinel(el, p.index);
    });
    return { destroy() {} };
  }

  // Blank markers are text: "[...]" is no link and a "____" line no rule. In code they are text already.
  function blanksAsText(text: string): string {
    return editProse(text, (line) =>
      line.split("[...]").join("\\[...\\]").split("____").join("\\_\\_\\_\\_")
    );
  }

  interface AnswerText {
    text: string;
    source: string;
    /** An answer in code, shown as written. */
    code?: boolean;
  }

  /** Markdown for an answer or result line, so its math renders as in the question. */
  function md(el: HTMLElement, p: AnswerText): { update(next: AnswerText): void } {
    const draw = (next: AnswerText) => {
      el.empty();
      if (next.code) el.createEl("code", { text: next.text });
      else void renderMarkdown(next.text, el, next.source);
    };
    draw(p);
    return { update: draw };
  }

  /** Draws an answer to `q` with the pictures and links of its note. */
  function renderFor(q: ExamQuestion): (content: string, el: HTMLElement) => void {
    return (content, el) => void renderMarkdown(content, el, q.card.sourceFile);
  }

  // Within an exercise, the question being answered scrolls into view.
  const questionEls: Record<number, HTMLElement> = {};
  $: if (isExercise) void scrollToQuestion(currentIndex);

  async function scrollToQuestion(i: number): Promise<void> {
    await tick();
    questionEls[i]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // The page strip keeps the current question in view; only the strip scrolls, never the question.
  let navEl: HTMLElement | null = null;
  $: if (navEl) {
    const chip = navEl.children[currentIndex];
    if (chip instanceof HTMLElement) {
      const left = chip.offsetLeft - (navEl.clientWidth - chip.offsetWidth) / 2;
      navEl.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }
  }

  const clozeInputs = new Map<number, HTMLInputElement>();

  function disableClozeInput(i: number): void {
    const input = clozeInputs.get(i);
    if (input) input.disabled = true;
  }

  function swapSentinel(root: HTMLElement, index: number): void {
    const input = activeDocument.createElement("input");
    input.type = "text";
    input.className = "decks-exam-blank-input";
    input.placeholder = t.typeAnswerPlaceholder;
    input.value = index === currentIndex ? typedText : typedAnswerAt(index);
    input.disabled = attempt.isLocked(index);
    input.addEventListener("focus", () => focusQuestion(index));
    input.addEventListener("input", () => typeAt(index, input.value));
    replaceMarker(root, EXAM_TARGET_BLANK, input, () => {
      clozeInputs.set(index, input);
      if (index === currentIndex) input.focus();
    });
  }

  // Selection and reveal state are passed in so the template expression
  // depends on them — Svelte only invalidates on identifiers it can see.
  function optionState(
    target: ExamQuestion,
    fileIndex: number,
    verdict: ExamQuestionOutcome | null,
    selected: number[],
    isRevealed: boolean
  ): string {
    const isSelected = selected.includes(fileIndex);
    if (!isRevealed || !verdict) return isSelected ? "decks-exam-option-selected" : "";
    const correct = target.options?.[fileIndex]?.correct === true;
    if (isSelected && correct) return "decks-exam-option-chosen-correct";
    if (isSelected && !correct) return "decks-exam-option-chosen-wrong";
    if (!isSelected && correct) return "decks-exam-option-missed-correct";
    return "";
  }

  /**
   * The misses, with the page each card cites. An attempt is the only place
   * where "covered" and "learned" can be told apart.
   */
  async function loadMisses(): Promise<void> {
    if (!finishResult || !missOrigins) return;
    const wrong = finishResult.outcomes.filter((o) => !o.isCorrect);
    if (wrong.length === 0) return;
    try {
      const origins = await missOrigins(wrong.map((o) => attempt.questions[o.index].card));
      missCardsByPage = origins.cardsByPage;
      missSourceRef = origins.sourceRef;
      missSourceHash = origins.sourceHash;
      misses = wrong.map((o) => {
        const card = attempt.questions[o.index].card;
        return {
          index: o.index + 1,
          cardId: card.id,
          page: origins.pages[card.id] ?? null,
          unanswered: o.givenAnswerText.trim() === "",
        };
      });
    } catch (e) {
      console.debug("Decks: could not read where the missed cards came from", e);
    }
  }

  function cardIdsFor(section: WeakSection): string[] {
    const pages = new Set(section.pages);
    return misses
      .filter((m) => m.page !== null && pages.has(m.page))
      .map((m) => m.cardId);
  }

  function questionResultRows(): Array<{
    question: ExamQuestion;
    outcome: ExamQuestionOutcome;
  }> {
    if (!finishResult) return [];
    return finishResult.outcomes.map((o) => ({
      question: attempt.questions[o.index],
      outcome: o,
    }));
  }

  $: resultRows = finishResult ? questionResultRows() : [];
  $: missedRows = resultRows.filter((row) => !row.outcome.isCorrect);

  /** A pasted picture is an answer unless it was meant for something outside the exam. */
  function takesPaste(i: number): boolean {
    if (i !== currentIndex || (isActive && !isActive())) return false;
    const focused = rootEl.ownerDocument.activeElement;
    return !focused || focused === rootEl.ownerDocument.body || rootEl.contains(focused);
  }

  let rootEl: HTMLDivElement;
  let stopHostListeners: (() => void) | null = null;

  onMount(() => {
    stopHostListeners = listenOnHostWindow(rootEl, { keydown: handleKeydown });
    startTimer();
    loadQuestionState();
    questionShownAt = Date.now();
  });

  onDestroy(() => {
    stopHostListeners?.();
    stopTimer();
  });
</script>

{#snippet rightAnswer(q: ExamQuestion, text: string)}
  <div class="decks-exam-correct-answer">
    {#if inOwnWords(q)}
      <div class="decks-exam-key-label">{t.correctAnswer}</div>
      <div
        class="decks-exam-key markdown-rendered"
        use:md={{ text: examAnswerMarkdown(q, text), source: q.card.sourceFile }}
      ></div>
    {:else}
      <span class="decks-exam-label">{t.correctAnswer}:</span>
      <span class="decks-exam-md" use:md={{ text, source: q.card.sourceFile, code: q.answerInCode }}></span>
    {/if}
  </div>
{/snippet}

<div class="decks-exam" bind:this={rootEl}>
  <div class="decks-exam-header">
    <div class="decks-exam-title-row">
      {#if showBack}
        <BackButton onclick={() => void requestQuit()} />
      {/if}
      <h3 class="decks-exam-title">
        <span>{deckName}</span>
        <span class="decks-exam-mode">{I18n.t.views.exam}</span>
      </h3>
      <DocInfoButton path="exams/taking-an-exam" />
    </div>
    <div class="decks-exam-stats">
      <div class="decks-exam-counter">
        {#if phase === "question" && question}
          <span>{I18n.format(t.questionOf, { current: String(currentIndex + 1), total: String(total) })}</span>
          {#if attempt.settings.timeLimitMinutes > 0}
            <span class="decks-exam-sep" aria-hidden="true">·</span>
            <span class="decks-exam-timer" class:decks-exam-timer-warning={timeRemainingMs < 60_000}
              >{I18n.format(I18n.t.review.timeLeft, { time: formatTime(timeRemainingMs) })}</span
            >
          {/if}
        {:else if phase === "results" && finishResult}
          <span
            >{I18n.format(t.scoreMeta, {
              correct: finishResult.session.correctCount,
              total: finishResult.session.questionCount,
              time: formatTime(finishResult.session.durationMs),
            })}</span
          >
        {/if}
      </div>
      <button class="decks-exam-quit" on:click={() => void requestQuit()}>
        {phase === "results" ? t.close : t.quit}
      </button>
    </div>
  </div>

  {#if phase === "question" && question}
    <div class="decks-exam-navigator" bind:this={navEl}>
      {#each attempt.questions as _q, i (i)}
        <button
          class="decks-exam-chip"
          class:decks-exam-chip-current={i === currentIndex}
          class:decks-exam-chip-answered={answeredFlags[i]}
          class:decks-exam-chip-group-start={i > 0 && exerciseAt[i] !== exerciseAt[i - 1] && (exercises[exerciseAt[i]].indices.length > 1 || exercises[exerciseAt[i - 1]].indices.length > 1)}
          aria-label={I18n.format(t.questionOf, { current: String(i + 1), total: String(total) })}
          title={String(i + 1)}
          on:click={() => goTo(i)}
        ></button>
      {/each}
    </div>
  {/if}

  {#if phase === "question" && question}
    <div class="decks-exam-body" use:enlargeFigures={onEnlarge}>
      <div class="decks-exam-card" class:decks-exam-card-open={open}>
        {#key exercise.key}
          <div class="decks-exam-exercise" class:decks-exam-exercise-split={!!exercise.material?.body.trim()}>
            {#if exercise.material}
              {#if exercise.material.body.trim()}
                <aside class="decks-exam-shared">
                  <div
                    class="decks-exam-shared-heading"
                    use:titleText={{ text: exercise.material.heading, render: renderTitle }}
                  ></div>
                  <div class="decks-exam-shared-body markdown-rendered" use:renderBlock={exercise.material.body}></div>
                </aside>
              {:else}
                <div
                    class="decks-exam-shared-heading"
                    use:titleText={{ text: exercise.material.heading, render: renderTitle }}
                  ></div>
              {/if}
            {/if}
            <div class="decks-exam-exercise-questions">
              {#each exercise.indices as qi (qi)}
                {@const q = attempt.questions[qi]}
                {@const active = qi === currentIndex}
                {@const qOutcome = active ? outcome : outcomeAt(qi, gradeVersion)}
                {@const qLocked = active ? locked : lockedAt(qi, gradeVersion)}
                {@const qRevealed = revealedAt(qi, revealed, gradeVersion)}
                <div
                  class="decks-exam-question"
                  class:decks-exam-question-in-exercise={isExercise}
                  class:decks-exam-question-active={isExercise && active}
                  bind:this={questionEls[qi]}
                >
                  {#if isExercise}
                    <button class="decks-exam-question-number" on:click={() => focusQuestion(qi)}>{qi + 1}</button>
                  {/if}
                  <div class="decks-exam-question-content">
                    {#if q.stem}
                      <div class="decks-exam-stem markdown-rendered" use:renderBlock={q.stem}></div>
                    {/if}

                    {#if q.kind === "multiple-choice"}
                      {@const order = q.displayOrder ?? q.options?.map((_o, i) => i) ?? []}
                      {@const picked = active ? selectedIndices : selectedAt(qi, answeredFlags)}
                      <div class="decks-exam-options">
                        {#each order as fileIndex, displayPosition (fileIndex)}
                          <button
                            class="decks-exam-option {optionState(q, fileIndex, qOutcome, picked, qRevealed)}"
                            aria-pressed={picked.includes(fileIndex)}
                            disabled={qLocked && !qRevealed}
                            on:click={() => toggleOptionAt(qi, fileIndex)}
                          >
                            <span class="decks-exam-option-mark" aria-hidden="true"></span>
                            <span class="decks-exam-option-body">
                              <span class="decks-exam-option-prefix">{optionPrefix(displayPosition)}</span>
                              <span
                                class="decks-exam-option-text markdown-rendered"
                                use:renderBlock={q.options?.[fileIndex]?.text ?? ""}
                              ></span>
                            </span>
                          </button>
                        {/each}
                      </div>
                    {:else if q.isCloze && q.clozeContext}
                      <div
                        class="decks-exam-cloze markdown-rendered"
                        use:renderCloze={{ text: blanksAsText(q.clozeContext), index: qi }}
                      ></div>
                    {:else if inOwnWords(q) && qRevealed}
                      <ExamGiven
                        text={qOutcome?.read ? qOutcome.givenAnswerText : examAnswerMarkdown(q, typedAnswerAt(qi))}
                        image={pictureAt(qi)}
                        read={qOutcome?.read}
                        note={qOutcome?.note}
                        large={!qOutcome}
                        render={renderFor(q)}
                      />
                    {:else if inOwnWords(q)}
                      <ExamAnswerBox
                        draft={drafts[qi]}
                        pictures={!q.isCloze}
                        fills={open}
                        disabled={qLocked || judging || submitting}
                        takesPaste={() => takesPaste(qi)}
                        onchange={(change) => changeDraft(qi, change)}
                        onfocus={() => focusQuestion(qi)}
                      />
                    {:else}
                      <input
                        class="decks-exam-typed-input"
                        type="text"
                        placeholder={t.typeAnswerPlaceholder}
                        value={active ? typedText : typedAnswerAt(qi)}
                        on:focus={() => focusQuestion(qi)}
                        on:input={(e) => typeAt(qi, e.currentTarget.value)}
                        disabled={qLocked}
                      />
                    {/if}

                    {#if active && selfPromptVisible}
                      <div class="decks-exam-self-prompt">
                        {#if checkFailed}
                          <div class="decks-exam-check-note">{t.checkUnavailable}</div>
                        {/if}
                        {@render rightAnswer(q, q.wholeAnswer ?? q.expectedAnswer ?? "")}
                        <div class="decks-exam-self-question">{t.selfPromptQuestion}</div>
                        <div class="decks-exam-self-buttons">
                          <button class="decks-exam-self-yes" on:click={() => giveSelfVerdict(true)}>
                            {t.selfYes}
                          </button>
                          <button class="decks-exam-self-no" on:click={() => giveSelfVerdict(false)}>
                            {t.selfNo}
                          </button>
                        </div>
                      </div>
                    {:else if qRevealed && qOutcome}
                      <div
                        class="decks-exam-verdict"
                        class:decks-exam-verdict-correct={qOutcome.isCorrect}
                        class:decks-exam-verdict-wrong={!qOutcome.isCorrect}
                      >
                        <div>{qOutcome.isCorrect ? t.correct : t.incorrect}</div>
                        {#if qOutcome.isCorrect && qOutcome.gradingMethod === "meaning"}
                          <div class="decks-exam-check-note">{t.acceptedByMeaning}</div>
                        {/if}
                        {#if q.kind === "type-in"}
                          {@render rightAnswer(q, qOutcome.correctAnswerText)}
                        {/if}
                      </div>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/key}
      </div>
    </div>

    <div class="decks-exam-actions">
      <button on:click={previous} disabled={currentIndex === 0}>
        {t.previous}
      </button>
      {#if (immediate || (question.kind === "type-in" && selfGraded)) && !locked && !selfPromptVisible}
        <button class="decks-exam-submit-one" disabled={judging} on:click={submitCurrent}>
          {judging && !submitting ? t.checkingAnswer : t.submitAnswer}
        </button>
      {/if}
      <button
        class="decks-exam-submit mod-cta"
        disabled={submitting}
        on:click={() => void requestSubmit()}
      >
        {submitting && judging ? t.checkingAnswers : t.submitExam}
      </button>
      <button on:click={next} disabled={currentIndex === total - 1}>
        {t.next}
      </button>
    </div>
  {:else if phase === "review"}
    {@const reviewIndex = reviewQueue[reviewPos] ?? 0}
    {@const reviewQuestion = attempt.questions[reviewIndex]}
    {@const reviewShared = exercises[exerciseAt[reviewIndex] ?? 0]?.material ?? null}
    <div class="decks-exam-body" use:enlargeFigures={onEnlarge}>
      <div class="decks-exam-review-title">{t.reviewAnswersTitle}</div>
      <div class="decks-exam-check-note">{checkFailed ? t.checkUnavailable : t.reviewAnswersIntro}</div>
      <div class="decks-exam-progress">
        {I18n.format(t.reviewAnswersProgress, {
          current: String(reviewPos + 1),
          total: String(reviewQueue.length),
        })}
      </div>
      {#key reviewIndex}
        {#if reviewShared}
          <details class="decks-exam-shared-details">
            <summary><span use:titleText={{ text: reviewShared.heading, render: renderTitle }}></span></summary>
            {#if reviewShared.body.trim()}
              <div class="markdown-rendered" use:renderBlock={reviewShared.body}></div>
            {/if}
          </details>
        {/if}
        <div class="decks-exam-stem markdown-rendered" use:renderBlock={blanksAsText(examQuestionText(reviewQuestion))}></div>
        <div class="decks-exam-self-prompt">
          <ExamGiven
            text={examAnswerMarkdown(reviewQuestion, typedAnswerAt(reviewIndex))}
            image={pictureAt(reviewIndex)}
            large
            render={renderFor(reviewQuestion)}
          />
          {@render rightAnswer(reviewQuestion, reviewQuestion.wholeAnswer ?? reviewQuestion.expectedAnswer ?? "")}
          <div class="decks-exam-self-question">{t.selfPromptQuestion}</div>
          <div class="decks-exam-self-buttons">
            <button class="decks-exam-self-yes" disabled={submitting} on:click={() => giveReviewVerdict(true)}>
              {t.selfYes}
            </button>
            <button class="decks-exam-self-no" disabled={submitting} on:click={() => giveReviewVerdict(false)}>
              {t.selfNo}
            </button>
          </div>
        </div>
      {/key}
    </div>
  {:else if phase === "results" && finishResult}
    <div class="decks-exam-results" use:enlargeFigures={onEnlarge}>
      <div class="decks-exam-score-block">
        <div class="decks-exam-score">{finishResult.session.scorePct}%</div>
        <div
          class="decks-exam-passfail"
          class:decks-exam-verdict-correct={finishResult.session.passed}
          class:decks-exam-verdict-wrong={!finishResult.session.passed}
        >
          {finishResult.session.passed ? t.passed : t.failed}
        </div>
      </div>

      {#if missedRows.length > 0}
        <div class="decks-exam-missed">
          {#each missedRows as { question: missed, outcome: miss } (miss.index)}
            <div class="decks-exam-miss">
              <div
                class="decks-exam-miss-stem"
                use:titleText={{
                  text: I18n.format(t.missStem, { number: miss.index + 1, stem: blanksAsText(examQuestionText(missed)) }),
                  render: renderFor(missed),
                }}
              ></div>
              <ExamGiven
                text={miss.read ? miss.givenAnswerText : examAnswerMarkdown(missed, miss.givenAnswerText)}
                image={miss.image}
                read={miss.read}
                note={miss.note}
                render={renderFor(missed)}
              />
              {#if !miss.note}
                {@render rightAnswer(missed, miss.correctAnswerText)}
              {/if}
            </div>
          {/each}
        </div>
      {/if}

      <details class="decks-exam-every" open={missedRows.length === 0}>
        <summary>{t.everyQuestion}</summary>
        <div class="decks-exam-result-list">
          {#each resultRows as row, i (i)}
            {@const group = exercises[exerciseAt[i] ?? 0]}
            {#if group.material && group.indices[0] === i}
              <details class="decks-exam-shared-details decks-exam-result-group">
                <summary><span use:titleText={{ text: group.material.heading, render: renderTitle }}></span></summary>
                {#if group.material.body.trim()}
                  <div class="markdown-rendered" use:md={{ text: group.material.body, source: row.question.card.sourceFile }}></div>
                {/if}
              </details>
            {/if}
            <div class="decks-exam-result-row" class:decks-exam-result-in-group={group.indices.length > 1}>
              <div class="decks-exam-result-verdict">
                {#if row.outcome.givenAnswerText === "" && !row.outcome.isCorrect}
                  <span class="decks-exam-verdict-wrong">{t.unanswered}</span>
                {:else if row.outcome.isCorrect}
                  <span class="decks-exam-verdict-correct">{t.correct}</span>
                {:else}
                  <span class="decks-exam-verdict-wrong">{t.incorrect}</span>
                {/if}
              </div>
              <div class="decks-exam-result-detail">
                <div class="decks-exam-result-prompt">
                  {i + 1}. <span class="decks-exam-md" use:md={{ text: blanksAsText(examQuestionText(row.question)), source: row.question.card.sourceFile }}></span>
                </div>
                {#if inOwnWords(row.question)}
                  <ExamGiven
                    text={row.outcome.read ? row.outcome.givenAnswerText : examAnswerMarkdown(row.question, row.outcome.givenAnswerText)}
                    image={row.outcome.image}
                    read={row.outcome.read}
                    render={renderFor(row.question)}
                  />
                {:else}
                  <div>
                    <span class="decks-exam-label">{t.yourAnswer}:</span>
                    {#if row.outcome.givenAnswerText}
                      <span class="decks-exam-md" use:md={{ text: row.outcome.givenAnswerText, source: row.question.card.sourceFile, code: row.question.answerInCode }}></span>
                    {:else}
                      —
                    {/if}
                  </div>
                {/if}
                {@render rightAnswer(row.question, row.outcome.correctAnswerText)}
                {#if missPageByCard.get(row.question.card.id)}
                  <span class="decks-exam-result-page"
                    >{I18n.format(I18n.t.modals.aiGenerator.pageChip, {
                      page: missPageByCard.get(row.question.card.id) ?? 0,
                    })}</span
                  >
                {/if}
                {#if row.question.notes}
                  <details class="decks-exam-result-notes">
                    <summary>{t.notes}</summary>
                    <div use:md={{ text: row.question.notes, source: row.question.card.sourceFile }}></div>
                  </details>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </details>

      {#if weakest.length > 0}
        <div class="decks-exam-weakest">
          <div class="decks-exam-weakest-head">
            <span class="decks-exam-weakest-title">{t.aiMisses.title}</span>
            <span class="decks-exam-weakest-summary">
              {missesSummary(missPageCount, weakest.length)}
            </span>
            {#if onSessionFromMisses && missPageCount > 0}
              <button
                type="button"
                class="mod-cta decks-exam-weakest-session"
                on:click={() =>
                  onSessionFromMisses?.({
                    pages: weakest.flatMap((w) => w.pages),
                    sourceRef: missSourceRef,
                    sourceHash: missSourceHash,
                  })}
              >
                {t.aiMisses.createSession}
              </button>
            {/if}
          </div>
          {#if onSessionFromMisses && missPageCount > 0}
            <div class="decks-exam-weakest-note">{t.aiMisses.note}</div>
          {/if}
          {#each weakest as section (section.startPage)}
            <div class="decks-exam-weakest-row">
              <span class="decks-exam-weakest-pages">
                {formatPageList(section.pages)}
              </span>
              <span class="decks-exam-weakest-count">
                {I18n.format(t.aiMisses.sectionMisses, { count: section.misses })}
              </span>
              <span
                class="decks-exam-weakest-cards"
                class:is-none={section.cards === 0}
                title={section.action === "generate"
                  ? t.aiMisses.hintGenerate
                  : t.aiMisses.hintRepair}
              >
                {section.cards === 0
                  ? t.aiMisses.sectionNoCards
                  : missesSectionCards(section.cards)}
              </span>
              {#if section.action === "generate" && onSessionFromMisses}
                <button
                  type="button"
                  on:click={() =>
                    onSessionFromMisses?.({
                      pages: section.pages,
                      sourceRef: missSourceRef,
                    sourceHash: missSourceHash,
                    })}
                >
                  {t.aiMisses.generate}
                </button>
              {:else if section.action === "repair" && onRepairCards}
                <button type="button" on:click={() => onRepairCards?.(cardIdsFor(section))}>
                  {t.aiMisses.repair}
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {:else if misses.length > 0 && missPageCount === 0}
        <div class="decks-exam-weakest-empty">{t.aiMisses.noPages}</div>
      {/if}

      {#if previousAttempts.length > 1}
        <div class="decks-exam-previous">
          <div class="decks-exam-previous-title">{t.previousAttempts}</div>
          {#each previousAttempts.slice(0, 10) as prior (prior.id)}
            <div class="decks-exam-previous-row">
              <span>{new Date(prior.endedAt).toLocaleString()}</span>
              <span>{prior.scorePct}%</span>
              <span
                class:decks-exam-verdict-correct={prior.passed}
                class:decks-exam-verdict-wrong={!prior.passed}
              >
                {prior.passed ? t.passed : t.failed}
              </span>
            </div>
          {/each}
        </div>
      {/if}

    </div>
    <div class="decks-exam-actions">
      <button class="decks-exam-retake" on:click={onRetake}>{t.retake}</button>
      <button class="decks-exam-close mod-cta" on:click={onComplete}>{t.close}</button>
    </div>
  {/if}
</div>

<style>
  /* What the attempt says about coverage: which pages keep going wrong, and
     whether they want cards or repair. */
  .decks-exam-weakest {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--background-modifier-border);
  }
  .decks-exam-weakest-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .decks-exam-weakest-title {
    font-weight: 600;
  }
  .decks-exam-weakest-summary {
    font-size: 0.8em;
    color: var(--text-muted);
  }
  .decks-exam-weakest-session {
    margin-left: auto;
  }
  .decks-exam-weakest-note {
    font-size: 11px;
    color: var(--text-muted);
  }
  .decks-exam-result-page {
    display: inline-block;
    margin-top: 2px;
    font-family: var(--font-monospace);
    font-size: 10px;
    padding: 1px 5px;
    border-radius: var(--radius-s);
    background: var(--background-modifier-hover);
    color: var(--text-muted);
  }
  .decks-exam-weakest-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.85em;
  }
  .decks-exam-weakest-pages {
    min-width: 5.5em;
    font-variant-numeric: tabular-nums;
  }
  .decks-exam-weakest-count {
    color: var(--text-error);
  }
  .decks-exam-weakest-cards {
    color: var(--text-muted);
  }
  .decks-exam-weakest-cards.is-none {
    color: var(--text-warning);
  }
  .decks-exam-weakest-row button {
    margin-left: auto;
    font-size: 0.9em;
    padding: 0.1rem 0.5rem;
  }
  .decks-exam-weakest-empty {
    font-size: 0.85em;
    color: var(--text-muted);
  }

  /* The review's layout: header, progress line, one card and the buttons share one column. */
  .decks-exam {
    container: decks-exam / inline-size;
    --decks-exam-gutter: 20px;
    --decks-exam-column: 720px;
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 12px;
    padding: 16px 0 20px;
    box-sizing: border-box;
  }
  /* A reading text sits beside its questions, so an exercise with one gets a wider column. */
  .decks-exam:has(.decks-exam-exercise-split) {
    --decks-exam-column: 1100px;
  }
  .decks-exam-header,
  .decks-exam-navigator,
  .decks-exam-actions {
    width: 100%;
    max-width: calc(var(--decks-exam-column) + 2 * var(--decks-exam-gutter));
    margin-inline: auto;
    padding-inline: var(--decks-exam-gutter);
    box-sizing: border-box;
  }
  .decks-exam-header {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .decks-exam-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .decks-exam-title {
    margin: 0;
    min-width: 0;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 18px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .decks-exam-mode {
    padding: 0 6px;
    border: 1px solid var(--background-modifier-border);
    border-radius: var(--radius-s);
    color: var(--text-muted);
    font-size: var(--font-ui-smaller);
    font-weight: 500;
  }
  .decks-exam-stats {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 24px;
  }
  .decks-exam-counter {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
    color: var(--text-muted);
    font-size: var(--font-ui-small);
    font-variant-numeric: tabular-nums;
  }
  .decks-exam-sep {
    color: var(--text-faint);
  }
  .decks-exam-timer {
    white-space: nowrap;
  }
  .decks-exam-timer-warning {
    color: var(--text-error);
  }
  .decks-exam-quit {
    flex: none;
  }
  .decks-exam-body,
  .decks-exam-results {
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    padding-inline: var(--decks-exam-gutter);
  }
  .decks-exam-body > *,
  .decks-exam-results > * {
    width: 100%;
    max-width: var(--decks-exam-column);
    margin-inline: auto;
    box-sizing: border-box;
  }
  /* The question is one card that fills the space; short questions sit in its middle. */
  .decks-exam-card {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
    padding: 24px 32px;
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: 12px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
  }
  .decks-exam-card > .decks-exam-exercise {
    margin-block: auto;
  }
  /* An answer in one's own words needs the room more than the question does: no frame, the box takes what is left. */
  .decks-exam-card-open {
    padding: 0;
    background: none;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
  .decks-exam-card-open > .decks-exam-exercise {
    margin-block: 0;
  }
  .decks-exam-card-open .decks-exam-exercise,
  .decks-exam-card-open .decks-exam-exercise-questions,
  .decks-exam-card-open .decks-exam-question,
  .decks-exam-card-open .decks-exam-question-content {
    flex: 1 1 auto;
  }
  .decks-exam-card-open .decks-exam-question-content {
    gap: 14px;
  }
  .decks-exam-body {
    container-type: inline-size;
  }
  .decks-exam-exercise,
  .decks-exam-exercise-questions {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .decks-exam-shared {
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    padding: 0.6rem 0.8rem;
    background: var(--background-secondary);
  }
  .decks-exam-shared-heading {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }
  /* Wide screens read the text beside the questions; it stays put while they scroll. */
  @container (min-width: 820px) {
    .decks-exam-exercise-split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      align-items: start;
    }
    .decks-exam-exercise-split .decks-exam-shared {
      position: sticky;
      top: 0;
      max-height: 70vh;
      overflow-y: auto;
    }
  }
  .decks-exam-question {
    display: flex;
    gap: 0.6rem;
  }
  .decks-exam-question-content {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    flex: 1;
    min-width: 0;
  }
  .decks-exam-question-in-exercise {
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 0.4rem;
  }
  .decks-exam-question-active {
    border-color: var(--interactive-accent);
  }
  .decks-exam-question-number {
    flex: none;
    align-self: flex-start;
    min-width: 2rem;
    font-variant-numeric: tabular-nums;
  }
  .decks-exam-shared-details summary {
    cursor: pointer;
    font-weight: 600;
  }
  .decks-exam-result-group {
    border-top: 1px solid var(--background-modifier-border);
    padding-top: 0.5rem;
  }
  .decks-exam-result-in-group {
    padding-left: 0.75rem;
  }
  .decks-exam-progress {
    color: var(--text-muted);
    font-size: 0.9em;
  }
  .decks-exam-stem {
    font-size: 1.1em;
  }
  /* A question on its own reads like a card's question; inside an exercise it stays in the flow. */
  .decks-exam-question:not(.decks-exam-question-in-exercise) .decks-exam-stem {
    font-size: 20px;
    font-weight: 500;
    text-align: center;
    text-wrap: balance;
  }
  .decks-exam-card-open .decks-exam-question:not(.decks-exam-question-in-exercise) .decks-exam-stem {
    font-size: 17px;
    font-weight: 600;
    text-align: start;
    text-wrap: wrap;
  }
  /* Option row visuals live in styles.css (shared with the review modal). */
  .decks-exam-options {
    display: flex;
    flex-direction: column;
    gap: var(--size-4-2);
  }
  .decks-exam-typed-input {
    width: 100%;
  }
  .decks-exam-review-title {
    font-weight: 600;
    font-size: 1.1em;
  }
  .decks-exam-check-note {
    color: var(--text-muted);
    font-size: 0.9em;
  }
  .decks-exam-self-prompt,
  .decks-exam-verdict {
    border: 1px solid var(--background-modifier-border);
    border-radius: 6px;
    padding: 0.6rem 0.8rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .decks-exam-verdict-correct {
    color: var(--color-green);
    font-weight: 600;
  }
  .decks-exam-verdict-wrong {
    color: var(--color-red);
    font-weight: 600;
  }
  .decks-exam-label {
    color: var(--text-muted);
  }
  .decks-exam-self-buttons {
    display: flex;
    gap: 0.5rem;
  }
  .decks-exam-actions {
    display: flex;
    gap: 8px;
    align-items: stretch;
    justify-content: flex-end;
    padding-top: 12px;
    border-top: 1px solid var(--background-modifier-border);
  }
  .decks-exam-actions > button {
    min-width: 0;
    min-height: 34px;
  }
  /* The progress line is the navigator: one segment per question, filled once answered. */
  .decks-exam-navigator {
    position: relative;
    display: flex;
    flex-wrap: nowrap;
    gap: 2px;
    height: 16px;
    margin-block: -6px -4px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .decks-exam-navigator .decks-exam-chip {
    position: relative;
    flex: 1 1 0;
    min-width: 6px;
    height: 16px;
    padding: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    cursor: pointer;
  }
  .decks-exam-navigator .decks-exam-chip::before {
    content: "";
    position: absolute;
    inset: 6px 0;
    border-radius: 2px;
    background: var(--background-modifier-border);
    transition: background 120ms ease;
  }
  .decks-exam-navigator .decks-exam-chip:hover::before {
    background: var(--background-modifier-border-hover);
  }
  .decks-exam-navigator .decks-exam-chip-answered::before,
  .decks-exam-navigator .decks-exam-chip-answered:hover::before {
    background: var(--interactive-accent);
  }
  .decks-exam-navigator .decks-exam-chip-current::before {
    inset: 3px 0;
    background: var(--text-muted);
  }
  .decks-exam-navigator .decks-exam-chip-current.decks-exam-chip-answered::before {
    background: var(--interactive-accent);
  }
  .decks-exam-navigator .decks-exam-chip-group-start {
    margin-left: 6px;
  }
  @container decks-exam (max-width: 560px) {
    .decks-exam-header,
    .decks-exam-navigator,
    .decks-exam-actions,
    .decks-exam-body,
    .decks-exam-results {
      --decks-exam-gutter: 12px;
    }
    .decks-exam-title {
      font-size: 16px;
    }
    .decks-exam-card:not(.decks-exam-card-open) {
      padding: 16px;
    }
    .decks-exam-actions {
      flex-wrap: wrap;
    }
    .decks-exam-actions > button {
      flex: 1 1 auto;
      min-height: 44px;
      padding-inline: 10px;
    }
    .decks-exam-question:not(.decks-exam-question-in-exercise) .decks-exam-stem {
      font-size: 18px;
    }
  }
  /* Rendered answers sit beside their label. */
  .decks-exam-md :global(p) {
    display: inline;
    margin: 0;
  }
  .decks-exam-key-label {
    margin-bottom: 3px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .decks-exam-key {
    font-size: 14px;
    font-weight: 400;
    line-height: 1.45;
    color: var(--text-normal);
  }
  .decks-exam-key :global(p:first-child) {
    margin-top: 0;
  }
  .decks-exam-key :global(p:last-child) {
    margin-bottom: 0;
  }
  .decks-exam-score-block {
    display: flex;
    gap: 12px;
    align-items: baseline;
  }
  .decks-exam-score {
    font-size: 26px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .decks-exam-passfail {
    font-size: 14px;
  }
  .decks-exam-missed {
    flex: none;
    background: var(--background-primary);
    border: 1px solid var(--background-modifier-border);
    border-radius: 8px;
  }
  .decks-exam-miss {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px;
  }
  .decks-exam-miss + .decks-exam-miss {
    border-top: 1px solid var(--background-modifier-border);
  }
  .decks-exam-miss-stem {
    font-size: 14.5px;
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .decks-exam-every > summary {
    padding-block: 4px;
    font-weight: 600;
    cursor: pointer;
  }
  .decks-exam-result-row {
    display: flex;
    gap: 0.75rem;
    border-top: 1px solid var(--background-modifier-border);
    padding: 0.5rem 0;
  }
  .decks-exam-result-verdict {
    min-width: 6rem;
  }
  .decks-exam-result-detail {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .decks-exam-result-prompt {
    font-weight: 600;
  }
  .decks-exam-previous-row {
    display: flex;
    gap: 1rem;
  }
  .decks-exam-previous-title {
    font-weight: 600;
    margin-top: 0.5rem;
  }
</style>
