import { createLazyFileRoute } from "@tanstack/react-router";

import { NotSentContainer } from "~/features/not-sent/not-sent.container";

export const Route = createLazyFileRoute("/settings/organization_/not-sent")({
  component: NotSentContainer,
});
