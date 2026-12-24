import { createFileRoute } from "@tanstack/react-router";

import { flowQuery } from "~/lib/host-queries";
import {
  newTaskSearchMiddlewares,
  NO_FLOW,
  validateNewTaskSearch,
} from "~/lib/new-task-search";

export const Route = createFileRoute("/_app/new-task")({
  staticData: { title: "New task", rightPanel: false },
  validateSearch: validateNewTaskSearch,
  loaderDeps: ({ search }) => ({ flow: search.flow, from: search.from }),
  loader: ({ context, deps }) => {
    if (deps.flow !== "" && deps.flow !== NO_FLOW) {
      void context.queryClient
        .query(flowQuery(deps.flow, deps.from))
        .catch(() => null);
    }
  },
  search: { middlewares: newTaskSearchMiddlewares },
});
