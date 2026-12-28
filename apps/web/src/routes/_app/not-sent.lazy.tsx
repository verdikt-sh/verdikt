import { createLazyFileRoute } from "@tanstack/react-router";

import { NotSentContainer } from "~/features/not-sent/not-sent.container";

export const Route = createLazyFileRoute("/_app/not-sent")({
  component: NotSentContainer,
});
