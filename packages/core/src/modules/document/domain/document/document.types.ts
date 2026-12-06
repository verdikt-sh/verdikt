export type DocumentKind = "markdown" | "html";

export const KINDS_BY_EXTENSION: ReadonlyMap<string, DocumentKind> = new Map([
  [".md", "markdown"],
  [".html", "html"],
]);

export interface DocumentHead {
  name: string;
  path: string;
  head: string;
  modifiedAt: Date;
  initialPrompt: boolean;
}

export interface DocumentReading {
  kind: DocumentKind;
  title: string;
  excerpt: string;
}

export interface Document {
  name: string;
  path: string;
  kind: DocumentKind;
  title: string;
  excerpt: string;
  modifiedAt: Date;
  initialPrompt: boolean;
}

export type FileKind = "markdown" | "html" | "text" | "other";
