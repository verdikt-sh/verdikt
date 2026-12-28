import type { FlowInput } from "@repo/sdk";

import { useStartLike } from "~/features/new-task/hooks/use-start-like";
import { labelOf } from "~/lib/flow-form";
import { messageOf } from "~/lib/messages";

const NAMES = new Intl.ListFormat("en");

export function SecretsAgain({
  flowId,
  inputs,
}: {
  flowId: string;
  inputs: readonly FlowInput[];
}) {
  const like = useStartLike(flowId);
  const asked = inputs.filter(({ name }) => like?.secrets.includes(name));
  return asked.length === 0 ? null : (
    <p role="status" className="text-note-muted">
      {
        messageOf("FLOW_FORM.SECRET_AGAIN", {
          inputs: NAMES.format(asked.map(labelOf)),
        }).text
      }
    </p>
  );
}
