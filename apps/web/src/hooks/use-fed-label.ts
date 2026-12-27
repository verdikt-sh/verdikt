import type { FlowInput, FlowSummary } from "@repo/sdk";
import { sameLabel } from "@repo/sdk/label";

import { useUsedLabels } from "~/api/label.queries";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { controlOf, takesPrompt } from "~/lib/flow-form";
import { labelKeyFedBy } from "~/lib/new-task-labels";

export type FedLabel = {
  key: string;
  values: readonly string[];
  isNew: (value: string) => boolean;
};

export function useFedLabel(
  flow: Pick<FlowSummary, "labels">,
  input: FlowInput,
): FedLabel | null {
  const used = useUsedLabels(useShownSpace().current) ?? [];
  const key = labelKeyFedBy(flow, input.name);
  if (
    key === null ||
    controlOf(input) !== "text" ||
    takesPrompt(input) ||
    input.secret
  ) {
    return null;
  }
  const values = used.flatMap(({ label }) =>
    label.key === key && label.value !== null ? [label.value] : [],
  );
  return {
    key,
    values,
    isNew: (value) =>
      value.trim() !== "" &&
      !values.some((known) =>
        sameLabel({ key, value: known }, { key, value: value.trim() }),
      ),
  };
}
