import type { OpenInList } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  applyOpenInChange,
  type OpenInChange,
  undoOpenInChange,
} from "~/features/settings/lib/open-in-list";
import { orpc } from "~/lib/host";
import { openInQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

function apply(list: OpenInList, change: OpenInChange): OpenInList {
  return {
    items: applyOpenInChange(list.items, change),
    detected: list.detected,
  };
}

export function useSaveOpenIn() {
  const queryClient = useQueryClient();
  return useMutation(
    optimisticMutation(queryClient, {
      queryKey: openInQuery().queryKey,
      mutationKey: orpc.openIn.save.mutationKey(),
      serializedBy: () => "list",
      call: async (change: OpenInChange, cached: OpenInList | null) => {
        const list =
          cached ?? apply(await queryClient.query(openInQuery()), change);
        return orpc.openIn.save.call({ items: list.items });
      },
      apply,
      revert: (list, { input, before }) => ({
        items: undoOpenInChange(list.items, {
          change: input,
          before: before.items,
        }),
        detected: list.detected,
      }),
    }),
  );
}
