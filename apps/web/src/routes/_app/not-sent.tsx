import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/not-sent")({
  staticData: { rightPanel: false },
});
