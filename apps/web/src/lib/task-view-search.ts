import {
  retainSearchParams,
  type SearchMiddleware,
  type SearchSchemaInput,
  stripSearchParams,
} from "@tanstack/react-router";

import {
  DEFAULT_DOCUMENT_VIEW,
  type DocumentView,
  parseDocumentView,
} from "~/lib/document-view";
import { readDocumentView } from "~/lib/document-view-storage";

export type TaskViewSearch = { view?: DocumentView; rename: boolean };

const lastPickedView: SearchMiddleware<TaskViewSearch> = ({ search, next }) => {
  const result = next(search);
  return result.view === undefined
    ? { ...result, view: readDocumentView() }
    : result;
};

export const taskViewSearchMiddlewares = [
  stripSearchParams<TaskViewSearch>({
    view: DEFAULT_DOCUMENT_VIEW,
    rename: false,
  }),
  lastPickedView,
  retainSearchParams<TaskViewSearch>(["view"]),
];

export function validateTaskViewSearch(
  search: Partial<TaskViewSearch> & SearchSchemaInput,
): TaskViewSearch {
  const rename = search.rename === true;
  if (search.view === undefined) return { rename };
  return { view: parseDocumentView(search.view), rename };
}

export function documentViewOf(search: TaskViewSearch): DocumentView {
  return search.view ?? DEFAULT_DOCUMENT_VIEW;
}
