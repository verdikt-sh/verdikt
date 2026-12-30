import { createFileRoute, redirect } from "@tanstack/react-router";

import { lastSettingsPage } from "~/lib/settings-section";

export const Route = createFileRoute("/settings/")({
  beforeLoad: () => {
    throw redirect({ href: lastSettingsPage(), replace: true });
  },
});
