import type { FlowInput } from "@repo/sdk";

import { PageSection } from "~/components/app-shell/page";
import { Badge } from "~/components/ui/badge";
import { inputNeedLabel, inputNeedOf, inputTypeOf } from "~/lib/flow-input";
import { formatCount } from "~/lib/format";

export function FlowInputs({ inputs }: { inputs: readonly FlowInput[] }) {
  return (
    <PageSection title="Inputs" description={formatCount(inputs.length)}>
      <ul aria-label="Inputs" className="flex flex-col">
        {inputs.map((input) => (
          <li
            key={input.name}
            className="grid h-9 grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-4 border-b text-item last:border-b-0"
          >
            <span className="truncate font-mono">{input.name}</span>
            <span className="flex min-w-0">
              <Badge variant="tag">{inputTypeOf(input)}</Badge>
            </span>
            <span className="text-note-muted">
              {inputNeedLabel(inputNeedOf(input))}
            </span>
          </li>
        ))}
      </ul>
    </PageSection>
  );
}
