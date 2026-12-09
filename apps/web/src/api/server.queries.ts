import { useQuery, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import {
  accessLinkQuery,
  devicesQuery,
  membersQuery,
  serverQuery,
} from "~/lib/host-queries";

export function useServer() {
  return useQuery(serverQuery());
}

export function useDevices(orgId: string | null, enabled: boolean) {
  return useQuery({ ...devicesQuery(orgId), enabled });
}

export function useAccessLink() {
  return useQuery(accessLinkQuery());
}

export function useMembers(orgId: string | null, enabled: boolean) {
  return useQuery({ ...membersQuery(orgId), enabled });
}

export function useRefreshMembers() {
  const queryClient = useQueryClient();
  return (): void => {
    void queryClient.invalidateQueries({
      queryKey: orpc.server.listMembers.key(),
    });
  };
}

export function useAnyConnection(): boolean | undefined {
  return useQuery({
    ...serverQuery(),
    select: (server) => server.connections.length > 0,
  }).data;
}
