import {
  linkOptions,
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

export type TaskViewSearch = {
  view?: DocumentView;
  rename: boolean;
  graph?: true;
  graphStep?: string;
};

export type GraphAsk = { step: string | null };

export function graphLink(taskId: string, step: string | null) {
  const search: Omit<TaskViewSearch, "view"> =
    step === null
      ? { rename: false, graph: true }
      : { rename: false, graph: true, graphStep: step };
  return linkOptions({ to: "/tasks/$taskId", params: { taskId }, search });
}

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

function graphOf(
  search: Partial<TaskViewSearch> & SearchSchemaInput,
): Pick<TaskViewSearch, "graph" | "graphStep"> {
  if (search.graph !== true) return {};
  return typeof search.graphStep === "string"
    ? { graph: true, graphStep: search.graphStep }
    : { graph: true };
}

export function validateTaskViewSearch(
  search: Partial<TaskViewSearch> & SearchSchemaInput,
): TaskViewSearch {
  const rename = search.rename === true;
  const graph = graphOf(search);
  if (search.view === undefined) return { rename, ...graph };
  return { view: parseDocumentView(search.view), rename, ...graph };
}

export function documentViewOf(search: TaskViewSearch): DocumentView {
  return search.view ?? DEFAULT_DOCUMENT_VIEW;
}
