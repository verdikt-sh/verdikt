import type { StartSecret, ToolConfirm, ToolSummary } from "@repo/sdk";
import type { ReactNode } from "react";

import { secretPlaceOf } from "~/features/tools/lib/tool-text";

const ASKS: Record<ToolConfirm, string> = {
  none: "Never",
  once: "Once per task, when an agent runs it",
  always: "Before each run by an agent",
};

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 wrap-anywhere">{children}</dd>
    </div>
  );
}

export function ToolFacts({
  tool,
  secrets,
}: {
  tool: ToolSummary;
  secrets: readonly StartSecret[];
}) {
  return (
    <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-item">
      {secrets.length > 0 && (
        <Fact name="Gets">
          {secrets.map((secret) => {
            const place = secretPlaceOf(secret);
            return (
              <span key={secret.name} className="block">
                <span className="font-mono">{secret.name}</span>
                {place !== null && (
                  <span className="text-muted-foreground"> from {place}</span>
                )}
              </span>
            );
          })}
        </Fact>
      )}
      <Fact name="Asks">{ASKS[tool.confirm]}</Fact>
      {tool.outputs.length > 0 && (
        <Fact name="Returns">
          <span className="font-mono">
            {tool.outputs.map(({ name }) => name).join(", ")}
          </span>
        </Fact>
      )}
    </dl>
  );
}
