import {
  DEFAULT_DOCUMENT_VIEW,
  type DocumentView,
  parseDocumentView,
} from "~/lib/document-view";

const STORAGE_KEY = "verdikt:document-view";

export function readDocumentView(): DocumentView {
  try {
    return parseDocumentView(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_DOCUMENT_VIEW;
  }
}

export function writeDocumentView(view: DocumentView): void {
  try {
    localStorage.setItem(STORAGE_KEY, view);
  } catch {
    return;
  }
}
