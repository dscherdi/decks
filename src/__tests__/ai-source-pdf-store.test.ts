import { AiSourcePdfStore, PRUNE_AFTER_MS } from "../services/AiSourcePdfStore";
import { hashPdf } from "../utils/pdf";

const NOW = 1_800_000_000_000;

function memoryAdapter() {
  const files = new Map<string, { data: ArrayBuffer; mtime: number }>();
  const dirs = new Set<string>();
  let writes = 0;
  const adapter = {
    exists: (p: string) => Promise.resolve(files.has(p) || dirs.has(p)),
    stat: (p: string) => {
      const f = files.get(p);
      return Promise.resolve(f ? { type: "file" as const, ctime: f.mtime, mtime: f.mtime, size: f.data.byteLength } : null);
    },
    mkdir: (p: string) => {
      dirs.add(p);
      return Promise.resolve();
    },
    writeBinary: (p: string, data: ArrayBuffer) => {
      writes++;
      files.set(p, { data: data.slice(0), mtime: NOW });
      return Promise.resolve();
    },
    readBinary: (p: string) => {
      const f = files.get(p);
      return f ? Promise.resolve(f.data.slice(0)) : Promise.reject(new Error("missing"));
    },
    list: (p: string) =>
      Promise.resolve({ files: [...files.keys()].filter((f) => f.startsWith(`${p}/`)), folders: [] }),
    remove: (p: string) => {
      files.delete(p);
      return Promise.resolve();
    },
    read: (p: string) => {
      const f = files.get(p);
      return f ? Promise.resolve(new TextDecoder().decode(f.data)) : Promise.reject(new Error("missing"));
    },
    write: (p: string, text: string) => {
      writes++;
      files.set(p, { data: new TextEncoder().encode(text).buffer, mtime: NOW });
      return Promise.resolve();
    },
  };
  return { adapter, files, writes: () => writes };
}

const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4 ${text}`).buffer;
const DIR = ".obsidian/plugins/decks/ai-sources";
const age = (mem: ReturnType<typeof memoryAdapter>, hash: string, ms: number) => {
  const f = mem.files.get(`${DIR}/${hash}.pdf`);
  if (f) f.mtime = NOW - ms;
};

describe("kept copies of computer PDFs", () => {
  it("keeps a copy once and reads it back by hash", async () => {
    const mem = memoryAdapter();
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    const bytes = pdf("lecture");
    const hash = hashPdf(bytes);
    await store.keep(hash, bytes);
    await store.keep(hash, bytes);
    expect(mem.writes()).toBe(1);
    const back = await store.read(hash);
    expect(back && hashPdf(back)).toBe(hash);
  });

  it("rewrites a copy that was cut short", async () => {
    const mem = memoryAdapter();
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    const bytes = pdf("complete document");
    const hash = hashPdf(bytes);
    mem.files.set(`${DIR}/${hash}.pdf`, { data: bytes.slice(0, 5), mtime: NOW });
    expect(await store.read(hash)).toBeNull();
    await store.keep(hash, bytes);
    expect(await store.read(hash)).not.toBeNull();
  });

  it("returns nothing for a missing copy or one that is no longer that document", async () => {
    const mem = memoryAdapter();
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    expect(await store.read("nope")).toBeNull();
    const bytes = pdf("original");
    const hash = hashPdf(bytes);
    await store.keep(hash, bytes);
    mem.files.set(`${DIR}/${hash}.pdf`, { data: pdf("replaced"), mtime: NOW });
    expect(await store.read(hash)).toBeNull();
  });

  it("prunes only old copies no session refers to", async () => {
    const mem = memoryAdapter();
    const writer = new AiSourcePdfStore(mem.adapter, DIR);
    const [used, oldStray, newStray] = [pdf("used"), pdf("old"), pdf("new")];
    for (const b of [used, oldStray, newStray]) await writer.keep(hashPdf(b), b);
    age(mem, hashPdf(used), PRUNE_AFTER_MS * 2);
    age(mem, hashPdf(oldStray), PRUNE_AFTER_MS * 2);
    age(mem, hashPdf(newStray), PRUNE_AFTER_MS / 2);
    // A later run on this or another device, so nothing counts as kept this run.
    const later = new AiSourcePdfStore(mem.adapter, DIR);
    expect(await later.prune(new Set([hashPdf(used)]), NOW)).toBe(1);
    expect(await later.read(hashPdf(used))).not.toBeNull();
    expect(await later.read(hashPdf(oldStray))).toBeNull();
    expect(await later.read(hashPdf(newStray))).not.toBeNull();
  });

  it("never prunes a copy kept during this run, however old its file", async () => {
    const mem = memoryAdapter();
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    const bytes = pdf("attached before the session saved");
    await store.keep(hashPdf(bytes), bytes);
    age(mem, hashPdf(bytes), PRUNE_AFTER_MS * 2);
    expect(await store.prune(new Set(), NOW)).toBe(0);
  });

  it("prunes nothing before anything was kept", async () => {
    const store = new AiSourcePdfStore(memoryAdapter().adapter, DIR);
    expect(await store.prune(new Set(), NOW)).toBe(0);
  });
});

describe("kept copies of computer photos", () => {
  const jpeg = (text: string) => new TextEncoder().encode(`JFIF ${text}`).buffer;

  it("keeps a photo as <hash>.jpg and reads it back as JPEG", async () => {
    const mem = memoryAdapter();
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    await store.keepImage("img_a_1", jpeg("board"));
    expect(mem.files.has(`${DIR}/img_a_1.jpg`)).toBe(true);
    const back = await store.readImage("img_a_1");
    expect(back?.mimeType).toBe("image/jpeg");
    expect(back?.dataBase64.length).toBeGreaterThan(0);
    expect(await store.readImage("img_gone_2")).toBeNull();
  });

  it("prunes old photos no notebook uses, and spares the ones in use", async () => {
    const mem = memoryAdapter();
    const writer = new AiSourcePdfStore(mem.adapter, DIR);
    await writer.keepImage("img_a_1", jpeg("used"));
    await writer.keepImage("img_b_2", jpeg("stray"));
    for (const name of ["img_a_1", "img_b_2"]) {
      const f = mem.files.get(`${DIR}/${name}.jpg`);
      if (f) f.mtime = NOW - PRUNE_AFTER_MS - 1;
    }
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    expect(await store.prune(new Set(["img_a_1"]), NOW)).toBe(1);
    expect(mem.files.has(`${DIR}/img_a_1.jpg`)).toBe(true);
    expect(mem.files.has(`${DIR}/img_b_2.jpg`)).toBe(false);
  });
});

describe("chat's vectors files", () => {
  it("writes, lists, reads and removes them beside the copies", async () => {
    const mem = memoryAdapter();
    const { vectors } = new AiSourcePdfStore(mem.adapter, DIR);
    expect(await vectors.list("abc.")).toEqual([]);
    await vectors.write("abc.s1.vectors.json", '{"space":"s1"}');
    await vectors.write("other.s1.vectors.json", "{}");
    expect(await vectors.list("abc.")).toEqual(["abc.s1.vectors.json"]);
    expect(await vectors.read("abc.s1.vectors.json")).toBe('{"space":"s1"}');
    expect(await vectors.read("gone.s1.vectors.json")).toBeNull();
    await vectors.remove("other.s1.vectors.json");
    expect(mem.files.has(`${DIR}/other.s1.vectors.json`)).toBe(false);
  });

  it("prunes old ones whose source no notebook uses", async () => {
    const mem = memoryAdapter();
    const { vectors } = new AiSourcePdfStore(mem.adapter, DIR);
    await vectors.write("used.s1.vectors.json", "{}");
    await vectors.write("stray.s1.vectors.json", "{}");
    for (const f of mem.files.values()) f.mtime = NOW - PRUNE_AFTER_MS - 1;
    const store = new AiSourcePdfStore(mem.adapter, DIR);
    expect(await store.prune(new Set(["used"]), NOW)).toBe(1);
    expect([...mem.files.keys()]).toEqual([`${DIR}/used.s1.vectors.json`]);
  });
});
