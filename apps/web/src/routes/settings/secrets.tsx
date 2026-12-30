import { createFileRoute, redirect } from "@tanstack/react-router";

import { loadShownSpace } from "~/lib/host-queries";
import { secretsLink } from "~/lib/settings-section";

export const Route = createFileRoute("/settings/secrets")({
  beforeLoad: async ({ context }) => {
    const shown = await loadShownSpace(context.queryClient);
    throw redirect({ ...secretsLink({ space: shown }), replace: true });
  },
});
