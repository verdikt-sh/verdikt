import type { ChosenVersion } from "@repo/sdk";
import type { ChooseVersionInput } from "@repo/sdk/variant";

import { useChooseVersion } from "~/api/variant.mutations";
import { notifyFailure } from "~/lib/notify";

export type VersionChoosing = {
  choosing: ChosenVersion | null;
  choose: (input: ChooseVersionInput) => void;
};

export function useVersionChoice(): VersionChoosing {
  const choice = useChooseVersion();
  const isTaken = choice.isPending || choice.data?.outcome === "chosen";
  return {
    choosing: isTaken ? (choice.variables?.version ?? null) : null,
    choose: (input) => {
      choice.mutate(input, {
        onSuccess: ({ outcome }) => {
          if (outcome === "refused") {
            notifyFailure(null, "FLOW.VERSION_NOT_OPEN");
          }
          if (outcome === "failed") {
            notifyFailure(null, "FLOW.VERSION_NOT_WRITTEN");
          }
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.VERSION_NOT_WRITTEN");
        },
      });
    },
  };
}
