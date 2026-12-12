import type { DocumentKind } from "@repo/core/libs/document-kind/document-kind";

export type { DocumentKind };

export const DRAWN_MAX_BYTES = 50 * 1024 * 1024;

export interface DocumentHead {
  kind: DocumentKind;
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
