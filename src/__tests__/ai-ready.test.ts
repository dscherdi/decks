import type { AiProviderId } from "@decks/core";
import { DEFAULT_SETTINGS, type DecksSettings } from "../settings";
import { isAiReady } from "../services/ai-config";

function settingsWith(ai: Partial<DecksSettings["ai"]>): DecksSettings {
  return { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, ...ai } };
}

function keys(stored: Partial<Record<AiProviderId, string>>) {
  return { get: async (provider: AiProviderId) => stored[provider] ?? "" };
}

describe("isAiReady", () => {
  it("is false while AI is off, whatever is stored", async () => {
    expect(await isAiReady(settingsWith({ enabled: false, provider: "openai" }), keys({ openai: "sk-1" }))).toBe(false);
  });

  it("needs a key for a hosted provider", async () => {
    const settings = settingsWith({ enabled: true, provider: "gemini" });
    expect(await isAiReady(settings, keys({}))).toBe(false);
    expect(await isAiReady(settings, keys({ gemini: "  " }))).toBe(false);
    expect(await isAiReady(settings, keys({ gemini: "key" }))).toBe(true);
  });

  it("needs a server URL for a local endpoint, not a key", async () => {
    expect(await isAiReady(settingsWith({ enabled: true, provider: "openai-compatible", localBaseUrl: "" }), keys({}))).toBe(false);
    expect(
      await isAiReady(settingsWith({ enabled: true, provider: "openai-compatible", localBaseUrl: "http://localhost:5274/v1" }), keys({}))
    ).toBe(true);
  });

  it("needs a Pro credential for DecksMD Pro", async () => {
    const settings = settingsWith({ enabled: true, provider: "decks-pro" });
    expect(await isAiReady(settings, keys({}))).toBe(false);
    expect(await isAiReady(settings, keys({ "decks-pro": "dk_token" }))).toBe(true);
  });
});
