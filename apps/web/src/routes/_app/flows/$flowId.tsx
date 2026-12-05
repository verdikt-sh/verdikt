import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/flows/$flowId")({
  staticData: { rightPanel: false },
});
