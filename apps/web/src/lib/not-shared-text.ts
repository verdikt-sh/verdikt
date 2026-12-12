import type { DocumentKind, NotSharedDocument } from "@repo/sdk";

import { formatBytes } from "~/lib/format";

const KIND_NAMES: Record<DocumentKind, string> = {
  markdown: "Markdown files",
  html: "HTML files",
  image: "images",
  pdf: "PDFs",
  "other-file": "other files",
};

export function notSharedText(
  { kind, notShared, maxBytes }: NotSharedDocument,
  organisation: string,
): string {
  return notShared === "kind"
    ? `Not shared: ${KIND_NAMES[kind]} are not kept by ${organisation}`
    : `Not shared: larger than ${formatBytes(maxBytes)}`;
}
