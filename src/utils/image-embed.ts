/** Image formats Obsidian embeds; wider than what the AI composer attaches. */
const EMBED_IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"];

/** The image an embed-only line points at (`![[x.png]]` or `![](x.png)`), or null. */
export function imageEmbedOnLine(text: string): string | null {
  const wiki = /^\s*!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]\s*$/.exec(text);
  const md = wiki ? null : /^\s*!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)\s*$/.exec(text);
  const target = (wiki?.[1] ?? md?.[1] ?? md?.[2])?.trim();
  if (!target) return null;
  const ext = target.split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  if (!EMBED_IMAGE_EXTENSIONS.includes(ext)) return null;
  try {
    return decodeURI(target);
  } catch {
    return target;
  }
}

/** The one span of `before` that differs from `after`, as offsets into `before`, and its replacement. */
export function changedSpan(before: string, after: string): { from: number; to: number; text: string } {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from: start, to: before.length - end, text: after.slice(start, after.length - end) };
}
