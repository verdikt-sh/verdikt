import { createFileRoute } from "@tanstack/react-router";

import {
  loadShownSpace,
  memberTaskQuery,
  pickUpRepoQuery,
} from "~/lib/host-queries";
import {
  taskViewSearchMiddlewares,
  validateTaskViewSearch,
} from "~/lib/task-view-search";

export const Route = createFileRoute("/_app/board/tasks/$taskId")({
  validateSearch: validateTaskViewSearch,
  search: { middlewares: taskViewSearchMiddlewares },
  staticData: { rightPanel: false, memberTask: true },
  shouldReload: false,
  loader: ({ context, params }) => {
    void loadShownSpace(context.queryClient)
      .then((space) =>
        context.queryClient.query(memberTaskQuery(params.taskId, space)),
      )
      .catch(() => null);
    void context.queryClient
      .query(pickUpRepoQuery(params.taskId))
      .catch(() => null);
  },
});
