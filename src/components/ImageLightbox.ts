import { Modal, Platform, setIcon, type App } from "obsidian";
import {
  I18n,
  ZoomGestures,
  actualSizeScale,
  canPan,
  clampView,
  fitView,
  isAtFit,
  lightboxKey,
  panBy,
  toggleZoom,
  viewportCentre,
  wheelGesture,
  zoomBox,
  zoomBy,
  type GesturePoint,
  type GestureResult,
  type ZoomBox,
  type ZoomPoint,
  type ZoomView,
} from "@decks/core";
import { makeModalResponsive, type ResponsiveModalHandle } from "../utils/responsive-modal";
import { listenOnHostWindow } from "../utils/host-window";
import { figureContent, type FigureContent } from "../utils/zoomable-figures";

/** A card's picture, diagram or occlusion image enlarged over the window, with zoom and pan. */
export class ImageLightbox extends Modal {
  private responsive: ResponsiveModalHandle | null = null;
  private stopKeys: (() => void) | null = null;
  private closed = false;
  private observer: ResizeObserver | null = null;
  private stage!: HTMLElement;
  private frame!: HTMLElement;
  private percent!: HTMLButtonElement;
  private fitButton!: HTMLButtonElement;
  private box: ZoomBox | null = null;
  private view: ZoomView = { scale: 1, x: 0, y: 0 };
  private gestures = new ZoomGestures(() => (this.box ? { view: this.view, box: this.box } : null));
  private percentFormat: Intl.NumberFormat;

  constructor(app: App, private figure: FigureContent) {
    super(app);
    this.percentFormat = new Intl.NumberFormat(I18n.code, { style: "percent", maximumFractionDigits: 0 });
  }

  onOpen(): void {
    const t = I18n.t.lightbox;
    this.responsive = makeModalResponsive(this, ["decks-lightbox"]);
    this.containerEl.addClass("decks-lightbox-container");
    this.modalEl.setAttr("aria-label", t.dialogLabel);
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("decks-lightbox-body");

    const bar = contentEl.createDiv({ cls: "decks-lightbox-bar" });
    bar.createSpan({ cls: "decks-lightbox-label", text: this.figure.label });
    const close = bar.createEl("button", { cls: "decks-lightbox-close clickable-icon", attr: { "aria-label": t.close, type: "button" } });
    setIcon(close, "x");
    close.addEventListener("click", () => this.close());

    this.stage = contentEl.createDiv({ cls: "decks-lightbox-stage", attr: { tabindex: "-1" } });
    this.frame = this.stage.createDiv({ cls: "decks-lightbox-frame" });
    this.frame.appendChild(this.figure.node);

    const tools = contentEl.createDiv({ cls: "decks-lightbox-tools" });
    const group = tools.createDiv({ cls: "decks-lightbox-toolbar" });
    this.iconButton(group, "zoom-out", t.zoomOut, () => this.zoomCentred(1 / 1.25));
    this.percent = group.createEl("button", { cls: "decks-lightbox-percent", attr: { type: "button", "aria-label": t.actualSize } });
    this.percent.addEventListener("click", () => this.toggleAtCentre());
    this.iconButton(group, "zoom-in", t.zoomIn, () => this.zoomCentred(1.25));
    group.createDiv({ cls: "decks-lightbox-divider" });
    this.fitButton = group.createEl("button", { cls: "decks-lightbox-text-button", attr: { type: "button", "aria-label": t.fitToScreen } });
    setIcon(this.fitButton.createSpan({ cls: "decks-lightbox-fit-icon" }), "maximize-2");
    this.fitButton.appendText(t.fit);
    this.fitButton.addEventListener("click", () => this.show(this.box ? fitView(this.box) : this.view));
    const actual = group.createEl("button", { cls: "decks-lightbox-text-button", text: "1:1", attr: { type: "button", "aria-label": t.actualSize } });
    actual.addEventListener("click", () => this.zoomCentredTo(1));
    tools.createSpan({ cls: "decks-lightbox-hint", text: Platform.isMobile ? t.hintTouch : t.hintPointer });

    this.listen();
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this.stage);
    this.measure();
    // Focus off the buttons, so Space or Enter pressed out of habit does not close or zoom.
    this.stage.focus({ preventScroll: true });
    this.stage.win.requestAnimationFrame(() => this.stage.focus({ preventScroll: true }));
  }

  onClose(): void {
    this.responsive?.dispose();
    this.responsive = null;
    this.closed = true;
    // Obsidian's own Escape closes the dialog before this listener runs; held one task longer, it still stops that key.
    const stopKeys = this.stopKeys;
    this.stopKeys = null;
    this.containerEl.win.setTimeout(() => stopKeys?.(), 0);
    this.observer?.disconnect();
    this.observer = null;
    this.contentEl.empty();
  }

  private iconButton(parent: HTMLElement, icon: string, label: string, run: () => void): void {
    const button = parent.createEl("button", { cls: "decks-lightbox-icon-button clickable-icon", attr: { type: "button", "aria-label": label } });
    setIcon(button, icon);
    button.addEventListener("click", run);
  }

  private measure(): void {
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    if (width <= 0 || height <= 0) return;
    const previous = this.box;
    const wasAtFit = !previous || isAtFit(this.view, previous);
    this.box = zoomBox(this.figure.size, { width, height }, this.figure.fitUpscale);
    this.show(wasAtFit ? fitView(this.box) : clampView(this.view, this.box));
  }

  private show(view: ZoomView): void {
    this.view = view;
    const { width, height } = this.figure.size;
    this.frame.setCssProps({
      "--decks-lightbox-x": `${view.x}px`,
      "--decks-lightbox-y": `${view.y}px`,
      "--decks-lightbox-w": `${width * view.scale}px`,
      "--decks-lightbox-h": `${height * view.scale}px`,
    });
    this.percent.setText(this.percentFormat.format(view.scale));
    const atFit = !this.box || isAtFit(view, this.box);
    this.fitButton.toggleClass("is-active", atFit);
    this.stage.toggleClass("decks-lightbox-pannable", !!this.box && canPan(view, this.box));
  }

  private zoomCentred(factor: number): void {
    if (this.box) this.show(zoomBy(this.view, factor, viewportCentre(this.box), this.box));
  }

  private zoomCentredTo(scale: number): void {
    if (this.box) this.zoomCentred(scale / this.view.scale);
  }

  private toggleAtCentre(): void {
    if (this.box) this.show(toggleZoom(this.view, viewportCentre(this.box), actualSizeScale(this.box.limits), this.box));
  }

  private local(event: PointerEvent | WheelEvent): ZoomPoint {
    const rect = this.stage.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private listen(): void {
    // Captured on the window, so no key reaches the review or exam underneath.
    this.stopKeys = listenOnHostWindow(this.containerEl, { keydown: (event) => this.onKey(event) }, true);
    this.stage.addEventListener("wheel", (event) => this.onWheel(event), { passive: false });
    this.stage.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    this.stage.addEventListener("pointermove", (event) => this.onPointerMove(event));
    this.stage.addEventListener("pointerup", (event) => this.onPointerUp(event, true));
    this.stage.addEventListener("pointercancel", (event) => this.onPointerUp(event, false));
  }

  private onKey(event: KeyboardEvent): void {
    event.stopPropagation();
    if (this.closed) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const action = lightboxKey(event.key);
    if (!action || !this.box) {
      if (action?.kind === "close") this.close();
      return;
    }
    event.preventDefault();
    if (action.kind === "close") this.close();
    else if (action.kind === "fit") this.show(fitView(this.box));
    else if (action.kind === "zoom") this.zoomCentred(action.factor);
    else this.show(panBy(this.view, action.dx, action.dy, this.box));
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    if (!this.box) return;
    const gesture = wheelGesture(event.deltaX, event.deltaY, event.deltaMode, event.ctrlKey);
    this.show(
      gesture.kind === "zoom"
        ? zoomBy(this.view, gesture.factor, this.local(event), this.box)
        : panBy(this.view, gesture.dx, gesture.dy, this.box)
    );
  }

  private point(event: PointerEvent): GesturePoint {
    const local = this.local(event);
    return { id: event.pointerId, x: local.x, y: local.y, screenY: event.clientY, time: event.timeStamp, touch: event.pointerType !== "mouse" };
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    this.stage.setPointerCapture(event.pointerId);
    this.apply(this.gestures.down(this.point(event)));
  }

  private onPointerMove(event: PointerEvent): void {
    this.apply(this.gestures.move(this.point(event)));
  }

  private onPointerUp(event: PointerEvent, finished: boolean): void {
    this.apply(this.gestures.up(this.point(event), finished));
  }

  private apply(result: GestureResult): void {
    if (result.close) {
      this.close();
      return;
    }
    if (result.view) this.show(result.view);
    if (result.dismiss) {
      this.containerEl.setCssProps({
        "--decks-lightbox-drag": `${result.dismiss.dy}px`,
        "--decks-lightbox-fade": String(result.dismiss.opacity),
      });
    }
  }
}

/** Opens the figure a click landed on, as the card shows it now. */
export function openFigureLightbox(app: App, figure: HTMLElement): void {
  const content = figureContent(figure);
  if (content && content.size.width > 0 && content.size.height > 0) new ImageLightbox(app, content).open();
}
