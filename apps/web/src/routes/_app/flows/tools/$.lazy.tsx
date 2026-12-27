import { createLazyFileRoute } from "@tanstack/react-router";

import { ToolDetailContainer } from "~/features/tools/tool-detail.container";

export const Route = createLazyFileRoute("/_app/flows/tools/$")({
  component: ToolDetailContainer,
});
