import { readFile } from "node:fs/promises";

const MANIFEST = "dist/.vite/manifest.json";

interface Chunk {
  file: string;
  isEntry: boolean;
  imports: string[];
  css: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === "string")
    : [];
}

function chunkOf(key: string, value: unknown): Chunk {
  if (!isRecord(value) || typeof value.file !== "string") {
    throw new TypeError(`${MANIFEST}: ${key} has no file`);
  }
  return {
    file: value.file,
    isEntry: value.isEntry === true,
    imports: strings(value.imports),
    css: strings(value.css),
  };
}

async function readManifest(): Promise<Map<string, Chunk>> {
  const text = await readFile(MANIFEST, "utf8").catch((error: unknown) => {
    throw new Error(`${MANIFEST} is missing: run vite build first`, {
      cause: error,
    });
  });
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new TypeError(`${MANIFEST} is not an object`);
  return new Map(
    Object.entries(parsed).map(([key, value]) => [key, chunkOf(key, value)]),
  );
}

async function initialChunks(): Promise<Chunk[]> {
  const manifest = await readManifest();
  const entry = [...manifest].find(([, chunk]) => chunk.isEntry)?.[0];
  if (entry === undefined) throw new Error(`${MANIFEST} has no entry`);
  const seen = new Set<string>();
  const pending = [entry];
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    if (seen.has(key)) continue;
    seen.add(key);
    pending.push(...(manifest.get(key)?.imports ?? []));
  }
  return [...seen].flatMap((key) => manifest.get(key) ?? []);
}

const chunks = await initialChunks();

export default [
  {
    name: "initial JS",
    path: chunks.map((chunk) => `dist/${chunk.file}`),
    gzip: true,
  },
  {
    name: "initial CSS",
    path: [...new Set(chunks.flatMap((chunk) => chunk.css))].map(
      (file) => `dist/${file}`,
    ),
    gzip: true,
  },
];
