import { createLazyFileRoute } from "@tanstack/react-router";

import { NewToolContainer } from "~/features/tools/new-tool.container";

export const Route = createLazyFileRoute("/_app/flows/tools/new/")({
  component: NewToolContainer,
});
