import { createLazyFileRoute } from "@tanstack/react-router";

import { NotificationsContainer } from "~/features/settings/notifications.container";

export const Route = createLazyFileRoute("/settings/notifications")({
  component: NotificationsContainer,
});
