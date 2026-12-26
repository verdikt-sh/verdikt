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
  run?: string;
};

export type GraphAsk = { step: string | null };

export function runGraphLink({
  taskId,
  runId,
}: {
  taskId: string;
  runId: string;
}) {
  const search: Omit<TaskViewSearch, "view"> = {
    rename: false,
    graph: true,
    run: runId,
  };
  return linkOptions({ to: "/tasks/$taskId", params: { taskId }, search });
}

export function graphLink(
  taskId: string,
  {
    step = null,
    runId = null,
  }: { step?: string | null; runId?: string | null } = {},
) {
  const search: Omit<TaskViewSearch, "view"> = {
    rename: false,
    graph: true,
    ...(step === null ? {} : { graphStep: step }),
    ...(runId === null ? {} : { run: runId }),
  };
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
  const asked = {
    ...graphOf(search),
    ...(typeof search.run === "string" ? { run: search.run } : {}),
  };
  if (search.view === undefined) return { rename, ...asked };
  return { view: parseDocumentView(search.view), rename, ...asked };
}

export function documentViewOf(search: TaskViewSearch): DocumentView {
  return search.view ?? DEFAULT_DOCUMENT_VIEW;
}
