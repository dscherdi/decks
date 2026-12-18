import {
  AiOcclusionService,
  I18n,
  OCCLUSION_IMAGE_EDGE,
  finishFoundMasks,
  type OcclusionFindMode,
  type OcclusionMask,
  type RefactorImage,
} from "@decks/core";
import type { App, TFile } from "obsidian";
import type { DecksSettings } from "../settings";
import type { AiKeyStore } from "./AiKeyStore";
import { buildAiConfig, isAiReady } from "./ai-config";

/** Width given to an SVG that declares no size of its own. */
const SVG_FALLBACK_EDGE = 1200;

export interface OcclusionFindOptions {
  mode: OcclusionFindMode;
  terms: string[];
  existing: OcclusionMask[];
  keepExisting: boolean;
  newId: () => string;
  signal: AbortSignal;
}

export interface OcclusionFound {
  title: string;
  /** How many the model proposed, before the user's boxes were kept. */
  found: number;
  masks: OcclusionMask[];
}

/** Plugin glue for proposing occlusion masks with the configured AI provider. */
export class AiOcclusionController {
  constructor(
    private readonly app: App,
    private readonly service: AiOcclusionService,
    private readonly settings: DecksSettings,
    private readonly keyStore: AiKeyStore,
  ) {}

  isOffered(): boolean {
    return this.settings.ai.enabled;
  }

  async find(file: TFile, opts: OcclusionFindOptions): Promise<OcclusionFound> {
    if (!(await isAiReady(this.settings, this.keyStore))) {
      throw new Error(I18n.t.occlusionAi.needsAi);
    }
    const config = await buildAiConfig(this.settings, this.keyStore);
    const sent = await this.imageForAi(file);
    const found = await this.service.find(config, {
      image: sent.image,
      width: sent.width,
      height: sent.height,
      mode: opts.mode,
      terms: opts.terms,
      signal: opts.signal,
    });
    return {
      title: found.title,
      found: found.masks.length,
      masks: finishFoundMasks(found.masks, {
        width: sent.width,
        height: sent.height,
        existing: opts.existing,
        keepExisting: opts.keepExisting,
        newId: opts.newId,
      }),
    };
  }

  /** The vault file drawn onto white at the send size, as JPEG. Read as bytes so the canvas stays readable. */
  private async imageForAi(file: TFile): Promise<{ image: RefactorImage; width: number; height: number }> {
    const ext = file.extension.toLowerCase();
    const type = ext === "svg" ? "image/svg+xml" : ext === "jpg" ? "image/jpeg" : `image/${ext}`;
    const url = URL.createObjectURL(new Blob([await this.app.vault.readBinary(file)], { type }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const natW = img.naturalWidth || SVG_FALLBACK_EDGE;
      const natH = img.naturalHeight || SVG_FALLBACK_EDGE;
      const scale = OCCLUSION_IMAGE_EDGE / Math.max(natW, natH);
      const width = Math.max(1, Math.round(natW * scale));
      const height = Math.max(1, Math.round(natH * scale));
      const canvas = activeDocument.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
      return {
        image: { mimeType: "image/jpeg", dataBase64: dataUrl.slice(dataUrl.indexOf(",") + 1) },
        width,
        height,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
