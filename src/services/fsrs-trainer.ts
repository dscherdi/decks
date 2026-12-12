import { createWasmTrainer, type WeightTrainer } from "@decks/core";
import { getEmbeddedAssets } from "../database/embedded-assets";

/** A module using a SIMD instruction: only platforms that validate it can run the embedded trainer. */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

let compiled: Promise<WebAssembly.Module> | null = null;

/** The embedded compiled trainer, or undefined where it can't run; FSRS-7 trains only with it. */
export async function loadPluginTrainer(): Promise<WeightTrainer | undefined> {
  const base64 = getEmbeddedAssets()?.fsrsTrainerBase64;
  if (!base64 || !WebAssembly.validate(SIMD_PROBE)) return undefined;
  compiled ??= WebAssembly.compile(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
  return createWasmTrainer(await compiled);
}
