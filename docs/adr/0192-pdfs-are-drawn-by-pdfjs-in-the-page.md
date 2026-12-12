---
status: accepted
---

# 0192 — PDFs are drawn by pdf.js in the page

A PDF of a task's folder is now a document, and the reader shows it next to the Markdown and HTML it already draws. Electron's built-in PDF viewer needs a plugin frame and a `file:` or extension URL, which the strict content security policy of the app and the sandboxed frame of [ADR-0080](0080-an-html-document-renders-in-a-sandboxed-frame-on-its-own-scheme-and-receives-its-content-by-message.md) both refuse, and its toolbar, theme and keys are not the reader's.

**pdf.js draws each page on a canvas inside the reader.** `pdfjs-dist` (Apache-2.0) is loaded only when the first PDF opens, through `loadedCode`, with its worker served from the app's own scheme, so the strict policy (`worker-src 'self'`) holds. The bytes come from `document.readBytes`, which hands the renderer a `File` of an image or a PDF of at most 50 MiB; nothing goes through a URL the page could share. A page is drawn when it comes near the view and its drawing is cancelled when it leaves the reader; the canvas is capped at 16 777 216 pixels, so a large page at a high device pixel ratio stays within memory.

**The native canvas of pdf.js is not installed.** `pdfjs-dist` names `@napi-rs/canvas` as an optional dependency for drawing in Node, which nothing in Verdikt does; `pnpm-workspace.yaml` lists it under `ignoredOptionalDependencies`, so no native binary reaches the desktop or its license notices.

**No text layer, no wasm.** The reader shows the pages as images: no selection, no find and no comment on a PDF yet. pdf.js runs with `useWasm: false`, so its worker needs no `'wasm-unsafe-eval'`.

**A file larger than 50 MiB, or that pdf.js cannot read, is not drawn.** The first shows the card that opens it in the default app; the second says the file could not be read, as a damaged or password-protected PDF does.

Rejected: Electron's PDF viewer in a frame, which the policy and the sandbox refuse; a PDF rendered to images by the host, which would add a native dependency to every platform; and a text layer now, which would double the work of every page for a find the reader does not offer on PDFs yet.
