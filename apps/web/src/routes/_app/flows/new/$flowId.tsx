import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/flows/new/$flowId")({
  staticData: { rightPanel: false },
});
