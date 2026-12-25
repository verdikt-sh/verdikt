import { type ParsedLocation, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { rememberAppScreen } from "~/lib/app-screen";

export function useRememberAppScreen(): void {
  const router = useRouter();
  const space = useShownSpace().current;

  useEffect(() => {
    const remember = ({ pathname, search }: ParsedLocation): void => {
      const [routes] = router.getMatchedRoutes(pathname);
      if (routes.some(({ id }) => id === "/_app")) {
        rememberAppScreen({ to: pathname, search }, space);
      }
    };
    remember(router.state.location);
    return router.subscribe("onBeforeLoad", ({ toLocation }) => {
      remember(toLocation);
    });
  }, [router, space]);
}
