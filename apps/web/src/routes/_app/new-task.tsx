import { createFileRoute } from "@tanstack/react-router";

import {
  newTaskSearchMiddlewares,
  validateNewTaskSearch,
} from "~/lib/new-task-search";

export const Route = createFileRoute("/_app/new-task")({
  staticData: { title: "New task", rightPanel: false },
  validateSearch: validateNewTaskSearch,
  search: { middlewares: newTaskSearchMiddlewares },
});
