import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/flows/$flowId_/edit")({
  staticData: { rightPanel: false },
});
