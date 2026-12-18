import type {
  AiChatService,
  ChatRequest,
  ChatResult,
  ChatTurn,
  IndexedSource,
  ReadingIndex,
  ReadingVectorSet,
  TurnRanker,
} from "@decks/core";
import { DECKS_CHAT, embeddingTurnRanker, indexChatTurns } from "@decks/core";
import type { DecksSettings } from "../settings";
import type { AiKeyStore } from "./AiKeyStore";
import { buildAiConfig } from "./ai-config";

/** Plugin glue around the core chat service. */
export class AiChatController {
  constructor(
    private readonly service: AiChatService,
    private readonly settings: DecksSettings,
    private readonly keyStore: AiKeyStore,
    private readonly readingIndex?: ReadingIndex,
  ) {}

  async ask(req: ChatRequest, signal?: AbortSignal): Promise<ChatResult> {
    const config = await buildAiConfig(this.settings, this.keyStore);
    // Answering runs on its own slot; other providers use the configured model.
    const model = config.provider === "decks-pro" ? DECKS_CHAT : config.model;
    return this.service.ask(
      { ...config, model },
      { ...req, debug: this.settings.debug.enableLogging },
      signal,
    );
  }

  /** The question's vector and the sources' stored vectors, when Pro has embedded every part. */
  async readingVectors(
    question: string,
    ids: readonly string[],
  ): Promise<ReadingVectorSet | undefined> {
    if (!this.readingIndex || this.settings.ai.provider !== "decks-pro") return undefined;
    const stored = await this.readingIndex.stored(ids).catch(() => null);
    if (!stored) return undefined;
    const config = await buildAiConfig(this.settings, this.keyStore).catch(() => null);
    const query = config ? await this.readingIndex.query(config, question) : null;
    if (!query || query.space !== stored.space) return undefined;
    return { query: query.vector, units: stored.units, ...(stored.pages ? { pages: stored.pages } : {}) };
  }

  /** A notebook's older chat exchanges ranked by meaning; Pro only. */
  async turnRanker(sessionId: string): Promise<TurnRanker | undefined> {
    if (!this.readingIndex || this.settings.ai.provider !== "decks-pro") return undefined;
    const config = await buildAiConfig(this.settings, this.keyStore).catch(() => null);
    return config ? embeddingTurnRanker(this.readingIndex, config, sessionId) : undefined;
  }

  /** Embed a notebook's chat exchanges that have no vector yet; Pro only. */
  async indexChat(sessionId: string, turns: readonly ChatTurn[]): Promise<void> {
    if (!this.readingIndex || this.settings.ai.provider !== "decks-pro") return;
    const config = await buildAiConfig(this.settings, this.keyStore).catch(() => null);
    if (config) await indexChatTurns(this.readingIndex, config, sessionId, turns).catch(() => null);
  }

  /** Embed long sources' parts in the background; Pro only. */
  async indexForChat(sources: readonly IndexedSource[], signal: AbortSignal): Promise<void> {
    if (!this.readingIndex || this.settings.ai.provider !== "decks-pro") return;
    const config = await buildAiConfig(this.settings, this.keyStore).catch(() => null);
    if (!config) return;
    for (const source of sources) {
      if (signal.aborted) return;
      await this.readingIndex.index(config, source, signal);
    }
  }
}
