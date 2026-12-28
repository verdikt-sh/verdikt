import { useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function useCommandInstall() {
  return useQuery(orpc.commandInstall.get.queryOptions());
}
