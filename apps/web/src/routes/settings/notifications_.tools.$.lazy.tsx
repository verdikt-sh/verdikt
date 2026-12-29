import { createLazyFileRoute } from "@tanstack/react-router";

import { NotifierToolContainer } from "~/features/settings/notifier-tool.container";

export const Route = createLazyFileRoute("/settings/notifications_/tools/$")({
  component: NotifierToolContainer,
});
