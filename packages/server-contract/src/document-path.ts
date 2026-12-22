export const DOCUMENT_PATH_MAX = 1024;

export const DOCUMENT_KINDS = [
  "markdown",
  "html",
  "image",
  "pdf",
  "other-file",
] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

const MIB = 1024 * 1024;

export const DOCUMENT_UPLOAD_CEILING_BYTES = 100 * MIB;

export const TEXT_DOCUMENT_KINDS = [
  "markdown",
  "html",
] as const satisfies readonly DocumentKind[];

export interface DocumentSettings {
  keptKinds: DocumentKind[];
  maxBytes: number;
}

export interface AnnouncedDocumentSettings {
  keptKinds: readonly string[];
  maxBytes: number;
}

export const DEFAULT_DOCUMENT_SETTINGS: DocumentSettings = {
  keptKinds: ["markdown", "html", "image", "pdf"],
  maxBytes: 25 * MIB,
};

export const LEGACY_DOCUMENT_SETTINGS: DocumentSettings = {
  keptKinds: [...TEXT_DOCUMENT_KINDS],
  maxBytes: 5 * MIB,
};

export type Sharing = "shared" | { notShared: "kind" | "size" };

export function sizeSharingOf(size: number, maxBytes: number): Sharing {
  return size > maxBytes ? { notShared: "size" } : "shared";
}

export function sharingOf(
  kind: DocumentKind,
  size: number,
  settings: DocumentSettings,
): Sharing {
  if (!settings.keptKinds.includes(kind)) {
    return { notShared: "kind" };
  }
  return sizeSharingOf(size, settings.maxBytes);
}

export function isTextDocumentKind(kind: DocumentKind): boolean {
  return TEXT_DOCUMENT_KINDS.some((text) => text === kind);
}

function knownDocumentKinds(named: readonly string[]): DocumentKind[] {
  return DOCUMENT_KINDS.filter((kind) => named.includes(kind));
}

export function documentKindsRead(
  named: readonly string[] | null = null,
): readonly DocumentKind[] {
  return named === null ? TEXT_DOCUMENT_KINDS : knownDocumentKinds(named);
}

export interface ExtensionFacts {
  kind: DocumentKind;
  mediaType: string | null;
}

export const DOCUMENT_EXTENSIONS: ReadonlyMap<string, ExtensionFacts> = new Map(
  [
    [".md", { kind: "markdown", mediaType: null }],
    [".html", { kind: "html", mediaType: null }],
    [".png", { kind: "image", mediaType: "image/png" }],
    [".jpg", { kind: "image", mediaType: "image/jpeg" }],
    [".jpeg", { kind: "image", mediaType: "image/jpeg" }],
    [".gif", { kind: "image", mediaType: "image/gif" }],
    [".webp", { kind: "image", mediaType: "image/webp" }],
    [".svg", { kind: "image", mediaType: "image/svg+xml" }],
    [".pdf", { kind: "pdf", mediaType: "application/pdf" }],
  ],
);

export function documentSettingsOf(
  settings: AnnouncedDocumentSettings,
): DocumentSettings {
  const announced = new Set(settings.keptKinds);
  const kept = DOCUMENT_KINDS.filter(
    (kind) => announced.has(kind) && !isTextDocumentKind(kind),
  );
  return {
    keptKinds: [...TEXT_DOCUMENT_KINDS, ...kept],
    maxBytes: settings.maxBytes,
  };
}

const PERCENT_ENCODED = /%(?:2e|2f|5c|00)/iu;

const DELETE = 0x7f;

const FIRST_PRINTABLE = 0x20;

function hasControlCharacter(path: string): boolean {
  for (let index = 0; index < path.length; index += 1) {
    const code = path.charCodeAt(index);
    if (code < FIRST_PRINTABLE || code === DELETE) {
      return true;
    }
  }
  return false;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

export function documentKindOf(path: string): DocumentKind | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (shapeRefusal(path) !== null || name.startsWith(".")) {
    return null;
  }
  return DOCUMENT_EXTENSIONS.get(extensionOf(name))?.kind ?? "other-file";
}

export function drawnMediaTypeOf(path: string): string | null {
  if (documentKindOf(path) === null) {
    return null;
  }
  return DOCUMENT_EXTENSIONS.get(extensionOf(path))?.mediaType ?? null;
}

export function isTaskDocument(path: string): boolean {
  return documentKindOf(path) !== null;
}

export const VARIANTS_FOLDER = "variants";

export function variantDocumentsOf(slug: string): string {
  return `${VARIANTS_FOLDER}/${slug}`;
}

export function isTaskFolderName(name: string): boolean {
  const segments = name.split("/");
  if (segments.length === 1) {
    return name !== "";
  }
  const [folder, label = "", file = ""] = segments;
  return (
    segments.length === 3 &&
    folder === VARIANTS_FOLDER &&
    label !== "" &&
    !label.startsWith(".") &&
    file !== ""
  );
}

export function readsDocument(
  kinds: readonly DocumentKind[],
  path: string,
): boolean {
  const kind = documentKindOf(path);
  return kind !== null && kinds.includes(kind);
}

export interface ChangedRow {
  table: string;
  row: Record<string, unknown>;
}

export function readsChange(
  kinds: readonly DocumentKind[],
  { table, row }: ChangedRow,
): boolean {
  return (
    table !== "document" ||
    (typeof row.path === "string" && readsDocument(kinds, row.path))
  );
}

function segmentRefusal(path: string): string | null {
  const segments = path.split("/");
  if (segments.some((segment) => segment === "")) {
    return "empty segment";
  }
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return "dot segment";
  }
  return null;
}

function shapeRefusal(path: string): string | null {
  if (path === "") {
    return "empty";
  }
  if (path.length > DOCUMENT_PATH_MAX) {
    return "too long";
  }
  if (path.startsWith("/")) {
    return "absolute";
  }
  if (path.includes("\\")) {
    return "backslash";
  }
  if (hasControlCharacter(path)) {
    return "control character";
  }
  if (PERCENT_ENCODED.test(path)) {
    return "percent-encoded";
  }
  return segmentRefusal(path);
}

export function documentPathRefusal(path: string): string | null {
  const shape = shapeRefusal(path);
  if (shape !== null) {
    return shape;
  }
  const kind = documentKindOf(path);
  return kind !== null && isTextDocumentKind(kind) ? null : "not a document";
}
