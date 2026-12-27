import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/automations/")({
  staticData: { rightPanel: false },
});
