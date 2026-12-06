import { useNavigate } from "@tanstack/react-router";

import { useSetPreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { useServer } from "~/api/server.queries";
import { type Space, spaceOf } from "~/lib/in-space";

export interface ShownSpace {
  current: Space;
  chosen: string | null;
  isPending: boolean;
}

export interface CurrentOrganisation extends ShownSpace {
  switchTo: (space: Space) => Promise<void>;
  showSpace: (space: Space) => void;
}

export function useShownSpace(): ShownSpace {
  const server = useServer();
  const preferences = usePreferences();
  const chosen = preferences.data?.currentOrganisation ?? null;
  return {
    current: spaceOf(chosen, server.data?.connections),
    chosen,
    isPending: server.isPending || preferences.isPending,
  };
}

export function useShowSpace(): (space: Space) => void {
  const { current } = useShownSpace();
  const { mutate } = useSetPreference();
  return (space) => {
    if (space !== current) {
      mutate({ name: "currentOrganisation", value: space });
    }
  };
}

export function useCurrentOrganisation(): CurrentOrganisation {
  const shown = useShownSpace();
  const showSpace = useShowSpace();
  const navigate = useNavigate();
  return {
    ...shown,
    showSpace,
    switchTo: async (space) => {
      showSpace(space);
      await navigate({ to: "/" });
    },
  };
}
