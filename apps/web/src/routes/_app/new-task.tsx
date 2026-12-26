import { createFileRoute } from "@tanstack/react-router";

import { repoOfFlow } from "~/lib/chosen-repo";
import { flowQuery, repoListQuery } from "~/lib/host-queries";
import {
  newTaskSearchMiddlewares,
  NO_FLOW,
  validateNewTaskSearch,
} from "~/lib/new-task-search";
import { startAskOf } from "~/lib/start-ask";

export const Route = createFileRoute("/_app/new-task")({
  staticData: { rightPanel: false },
  validateSearch: validateNewTaskSearch,
  loaderDeps: ({ search }) => ({ flow: search.flow, from: search.from }),
  loader: ({ context, deps }) => {
    if (deps.flow !== "" && deps.flow !== NO_FLOW) {
      void context.queryClient
        .query(repoListQuery())
        .then(({ repos }) =>
          context.queryClient.query(
            flowQuery(deps.flow, {
              from: deps.from,
              start: startAskOf(repoOfFlow(repos, deps.flow)),
            }),
          ),
        )
        .catch(() => null);
    }
  },
  search: { middlewares: newTaskSearchMiddlewares },
});
