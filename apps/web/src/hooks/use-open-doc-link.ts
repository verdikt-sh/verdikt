import { useRouter } from "@tanstack/react-router";

import { useResolveDocLink } from "~/api/doc-link.queries";
import { type DocLink, docLinkArrival } from "~/lib/doc-link";
import { notify, notifyWithAction, notifyFailure } from "~/lib/notify";
import { settingsPath } from "~/lib/settings-section";

export function useOpenDocLink(): (link: DocLink) => Promise<void> {
  const router = useRouter();
  const resolve = useResolveDocLink();
  return async (link) => {
    const outcome = await resolve(link).catch((error: unknown) => {
      notifyFailure(error, "UNEXPECTED");
      return null;
    });
    if (outcome === null) {
      return;
    }
    switch (outcome.kind) {
      case "solo":
        notifyWithAction("DOC_LINK.SOLO", {
          values: {},
          onAction: () => {
            void router.navigate({ to: settingsPath("organizations") });
          },
        });
        return;
      case "paused":
        notify("DOC_LINK.PAUSED");
        return;
      case "other-organisation":
      case "not-found":
        notify("DOC_LINK.NOT_FOUND");
        return;
      case "found":
        await router.navigate(docLinkArrival(link, outcome));
    }
  };
}
