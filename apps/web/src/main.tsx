import "~/app.css";
import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { NotFound } from "~/components/app-shell/not-found";
import { RouteError } from "~/components/app-shell/route-error";
import { LoadingIndicator } from "~/components/loading-indicator";
import { NoHost } from "~/components/no-host";
import { trackAction, trackScreen } from "~/lib/activity";
import { hostAvailable, onHostReconnect } from "~/lib/host";
import { followChosenThemes } from "~/lib/page-theme";
import { retryUnlessExceptionCode } from "~/lib/retry";
import { stopMotionWhileUnfocused } from "~/lib/window-focus";
import { routeTree } from "~/routeTree.gen";

const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onMutate: (_variables, { options }) => {
      trackAction(options.mutationKey);
    },
  }),
  defaultOptions: {
    queries: {
      retry: retryUnlessExceptionCode,
      networkMode: "always",
      refetchOnReconnect: true,
    },
    mutations: { networkMode: "always" },
  },
});

followChosenThemes(queryClient);
stopMotionWhileUnfocused();

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  scrollToTopSelectors: ["[data-opens-at-top]"],
  defaultPendingComponent: LoadingIndicator,
  defaultStructuralSharing: true,
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
});

router.subscribe("onResolved", () => {
  trackScreen(router.state.matches.at(-1)?.fullPath);
});

onHostReconnect(() => {
  void queryClient.invalidateQueries();
  void router.invalidate();
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface StaticDataRouteOption {
    title?: string;
    rightPanel?: boolean;
    memberTask?: boolean;
    toolScript?: boolean;
  }
}

const container = document.getElementById("app");

if (container) {
  createRoot(container).render(
    <StrictMode>
      {hostAvailable ? (
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      ) : (
        <NoHost />
      )}
    </StrictMode>,
  );
}
