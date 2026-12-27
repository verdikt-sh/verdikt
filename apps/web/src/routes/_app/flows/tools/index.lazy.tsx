import { createLazyFileRoute } from "@tanstack/react-router";

import { ToolsListContainer } from "~/features/tools/tools-list.container";

export const Route = createLazyFileRoute("/_app/flows/tools/")({
  component: ToolsListContainer,
});
