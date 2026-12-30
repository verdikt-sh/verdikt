import { createFileRoute, redirect } from "@tanstack/react-router";

import { loadShownSpace } from "~/lib/host-queries";

export const Route = createFileRoute("/settings/organization")({
  beforeLoad: async ({ context }) => {
    const shown = await loadShownSpace(context.queryClient);
    throw shown === null
      ? redirect({ to: "/settings/organizations", replace: true })
      : redirect({
          to: "/settings/organizations/$orgId",
          params: { orgId: shown },
          replace: true,
        });
  },
});
