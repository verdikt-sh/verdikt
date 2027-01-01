import type { MoveStatuses } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { NotBack } from "~/lib/brought-back";
import { orpc } from "~/lib/host";

const REFS_AT_MOST = 1000;

async function bringAllBack(moved: MoveStatuses["moves"]): Promise<NotBack> {
  const notBack: NotBack = { missing: [], stayed: [] };
  for (let start = 0; start < moved.length; start += REFS_AT_MOST) {
    const { missing, stayed } = await orpc.deviceStorage.bringBack.call({
      items: moved
        .slice(start, start + REFS_AT_MOST)
        .map(({ kind, id }) => ({ kind, id })),
    });
    notBack.missing.push(...missing);
    notBack.stayed.push(...stayed);
  }
  return notBack;
}

export function useBringMovedBack() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.deviceStorage.bringBack.mutationKey(),
    mutationFn: bringAllBack,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: orpc.deviceStorage.key() }),
  });
}
