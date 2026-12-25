import { createFileRoute, notFound, redirect } from "@tanstack/react-router";

import { movedSettingsSection, settingsPath } from "~/lib/settings-section";

export const Route = createFileRoute("/settings/$section")({
  beforeLoad: ({ params }) => {
    const section = movedSettingsSection(params.section);
    if (section === null) {
      throw notFound();
    }
    throw redirect({ to: settingsPath(section), replace: true });
  },
});
