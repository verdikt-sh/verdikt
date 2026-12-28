import { useNavigate, useRouter } from "@tanstack/react-router";

import { useShowOrganisation } from "~/api/server.mutations";
import { useServer } from "~/api/server.queries";
import type { Space } from "~/lib/in-space";

export interface ShownSpace {
  current: Space;
  isPending: boolean;
}

export interface CurrentOrganisation extends ShownSpace {
  switchTo: (space: Space) => Promise<void>;
  showSpace: (space: Space) => void;
}

export function useShownSpace(): ShownSpace {
  const server = useServer();
  return {
    current: server.data?.shown ?? null,
    isPending: server.isPending,
  };
}

export function useShowSpace(): (space: Space) => void {
  const { current } = useShownSpace();
  const show = useShowOrganisation();
  return (space) => {
    if (space !== current) {
      show(space);
    }
  };
}

export function useOpenOrganisation(): (orgId: string) => void {
  const showSpace = useShowSpace();
  const navigate = useNavigate();
  return (orgId) => {
    showSpace(orgId);
    void navigate({ to: "/settings/organization" });
  };
}

export function useCurrentOrganisation(): CurrentOrganisation {
  const shown = useShownSpace();
  const showSpace = useShowSpace();
  const navigate = useNavigate();
  const router = useRouter();
  return {
    ...shown,
    showSpace,
    switchTo: async (space) => {
      showSpace(space);
      if (space !== null && router.state.location.pathname === "/not-sent") {
        return;
      }
      if (router.state.location.pathname === "/insights") {
        await navigate({
          to: "/insights",
          search: (search) => ({
            ...search,
            repo: undefined,
            member: undefined,
            where: undefined,
          }),
        });
        return;
      }
      await navigate({ to: "/" });
    },
  };
}
