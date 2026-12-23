import type { FlowInput } from "@repo/sdk";

import { PageSection } from "~/components/app-shell/page";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { LongText } from "~/features/flows/components/long-text";
import { inputNeedOf, inputTypeWords } from "~/lib/flow-input";

function Need({ input }: { input: FlowInput }) {
  const need = inputNeedOf(input);
  if (need.kind === "required") {
    return <Badge variant="caution">Required</Badge>;
  }
  if (need.kind === "optional") {
    return <span className="shrink-0 text-note-muted">Optional</span>;
  }
  return (
    <span
      title={need.value}
      className="max-w-1/2 shrink-0 truncate text-note-muted"
    >
      Default <span className="text-foreground">{need.value}</span>
    </span>
  );
}

export function FlowInputs({ inputs }: { inputs: readonly FlowInput[] }) {
  return (
    <PageSection title="Inputs" description="Asked when you launch it">
      <Card edge="border" size="list">
        <ul aria-label="Inputs" className="divide-y">
          {inputs.map((input) => (
            <li
              key={input.name}
              className="flex items-start justify-between gap-4 px-3 py-2.5"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-item">
                  <span className="wrap-anywhere">
                    {input.label ?? input.name}
                  </span>
                  {input.label !== null && (
                    <span className="font-mono text-note-muted wrap-anywhere">
                      {input.name}
                    </span>
                  )}
                </p>
                <p className="text-note-muted wrap-anywhere">
                  {inputTypeWords(input)}
                </p>
                {input.description !== null && (
                  <LongText className="text-note-muted">
                    {input.description}
                  </LongText>
                )}
              </div>
              <Need input={input} />
            </li>
          ))}
        </ul>
      </Card>
    </PageSection>
  );
}
