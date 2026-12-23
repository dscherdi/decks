import type {
  AiCritiqueService,
  CritiqueCard,
  CritiqueResult,
  GenerationForm,
} from "@decks/core";
import type { DecksSettings } from "../settings";
import type { AiKeyStore } from "./AiKeyStore";
import { buildAiConfig } from "./ai-config";

/** Plugin glue around the core critique service, on the person's own key. Never throws: a verdict is an
 *  annotation, so a pass that cannot run leaves the cards unjudged. */
export class AiCritiqueController {
  constructor(
    private readonly service: AiCritiqueService,
    private readonly settings: DecksSettings,
    private readonly keyStore: AiKeyStore,
  ) {}

  isEnabled(): boolean {
    return this.settings.ai.enabled;
  }

  async critique(
    cards: CritiqueCard[],
    options?: { cardType?: GenerationForm },
    signal?: AbortSignal,
  ): Promise<CritiqueResult | null> {
    if (cards.length === 0) return { verdicts: [] };
    try {
      const config = await buildAiConfig(this.settings, this.keyStore);
      return await this.service.critique(
        config,
        { cards, cardType: options?.cardType, debug: this.settings.debug.enableLogging },
        signal,
      );
    } catch (e) {
      // Quiet by design: see the class comment.
      console.debug("Decks: card critique did not run", e);
      return null;
    }
  }
}
