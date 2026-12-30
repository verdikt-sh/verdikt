import { useQueryClient } from "@tanstack/react-query";
import { type ParsedLocation, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { rememberAppScreen } from "~/lib/app-screen";
import { serverQuery } from "~/lib/host-queries";

export function useRememberAppScreen(): void {
  const router = useRouter();
  const queryClient = useQueryClient();

  useEffect(() => {
    const remember = ({ pathname, search }: ParsedLocation): void => {
      const server = queryClient.getQueryData(serverQuery().queryKey);
      const [routes] = router.getMatchedRoutes(pathname);
      if (server !== undefined && routes.some(({ id }) => id === "/_app")) {
        rememberAppScreen({ to: pathname, search }, server.shown);
      }
    };
    remember(router.state.location);
    return router.subscribe("onBeforeLoad", ({ toLocation }) => {
      remember(toLocation);
    });
  }, [router, queryClient]);
}
