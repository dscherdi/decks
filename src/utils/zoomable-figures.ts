import { DEFAULT_FIT_UPSCALE, type ZoomSize } from "@decks/core";

/** What the lightbox shows: a copy of the figure, its natural size and a caption. */
export interface FigureContent {
  node: HTMLElement;
  size: ZoomSize;
  /** How far a picture smaller than the screen may be enlarged to fill it. */
  fitUpscale: number;
  label: string;
}

const VECTOR_FIT_UPSCALE = 4;
/** A picture inside a control keeps its control's click. */
const INERT_ANCESTORS = "a[href], button, label, input, select, textarea";

function asElement(target: EventTarget | null): Element | null {
  return target && typeof (target as Element).closest === "function" ? (target as Element) : null;
}

/** The figure a click landed on: an occlusion image or Mermaid diagram as a whole, else a picture. */
export function zoomableFigure(target: EventTarget | null): HTMLElement | null {
  const el = asElement(target);
  if (!el) return null;
  const figure = el.closest<HTMLElement>(".decks-occlusion-stage, .mermaid") ?? el.closest<HTMLElement>("img");
  if (!figure || figure.closest(INERT_ANCESTORS)) return null;
  if (figure.matches(".mermaid") && !figure.querySelector("svg")) return null;
  return figure;
}

function measured(el: Element): ZoomSize {
  const rect = el.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

function imageSize(img: HTMLImageElement): ZoomSize {
  return img.naturalWidth > 0 && img.naturalHeight > 0
    ? { width: img.naturalWidth, height: img.naturalHeight }
    : measured(img);
}

function isVectorSource(src: string): boolean {
  return /^data:image\/svg/i.test(src) || /\.svg(?:[?#]|$)/i.test(src);
}

function fileName(src: string): string {
  const path = src.split(/[?#]/)[0];
  try {
    return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
  } catch {
    return path.slice(path.lastIndexOf("/") + 1);
  }
}

function imageLabel(img: HTMLImageElement, size: ZoomSize): string {
  const src = img.currentSrc || img.src;
  const name = img.alt.trim() || (src.startsWith("data:") ? "" : fileName(src));
  const dims = img.naturalWidth > 0 ? `${img.naturalWidth} × ${img.naturalHeight}` : "";
  return [name, dims && size.width > 0 ? dims : ""].filter(Boolean).join(" · ");
}

/** A copy of the figure as it shows now, so an occlusion keeps its masks in their current state. */
export function figureContent(figure: HTMLElement): FigureContent | null {
  const doc = figure.ownerDocument;
  if (figure.matches(".decks-occlusion-stage")) {
    const image = figure.querySelector<HTMLImageElement>("img");
    const size = image ? imageSize(image) : measured(figure);
    const node = figure.cloneNode(true) as HTMLElement;
    node.addClass("decks-lightbox-occlusion");
    return { node, size, fitUpscale: DEFAULT_FIT_UPSCALE, label: image ? imageLabel(image, size) : "" };
  }
  if (figure.matches(".mermaid")) {
    const svg = figure.querySelector("svg");
    if (!svg) return null;
    const box = svg.viewBox?.baseVal;
    const size = box && box.width > 0 && box.height > 0 ? { width: box.width, height: box.height } : measured(svg);
    const node = doc.createElement("div");
    node.addClass("mermaid", "decks-lightbox-vector");
    // The svg's own style attribute carries the diagram's colours, so it stays; CSS overrides its sizing.
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("width", "100%");
    copy.setAttribute("height", "100%");
    node.appendChild(copy);
    return { node, size, fitUpscale: VECTOR_FIT_UPSCALE, label: "" };
  }
  if (figure.matches("img")) {
    const source = figure as HTMLImageElement;
    const src = source.currentSrc || source.src;
    if (!src) return null;
    const size = imageSize(source);
    const img = doc.createElement("img");
    img.src = src;
    img.alt = source.alt;
    img.draggable = false;
    return {
      node: img,
      size,
      fitUpscale: isVectorSource(src) ? VECTOR_FIT_UPSCALE : DEFAULT_FIT_UPSCALE,
      label: imageLabel(source, size),
    };
  }
  return null;
}

/** Svelte action: a click on a figure inside `node` opens it instead of reaching the card. */
export function enlargeFigures(
  node: HTMLElement,
  open: (figure: HTMLElement) => void
): { update: (next: (figure: HTMLElement) => void) => void; destroy: () => void } {
  let current = open;
  const onClick = (event: MouseEvent): void => {
    const figure = zoomableFigure(event.target);
    if (!figure || !node.contains(figure)) return;
    event.preventDefault();
    event.stopPropagation();
    current(figure);
  };
  node.addClass("decks-figures-enlarge");
  node.addEventListener("click", onClick);
  return {
    update(next) {
      current = next;
    },
    destroy() {
      node.removeEventListener("click", onClick);
      node.removeClass("decks-figures-enlarge");
    },
  };
}
