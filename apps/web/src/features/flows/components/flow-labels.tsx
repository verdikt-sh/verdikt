import type { FlowDetail } from "@repo/sdk";
import type { FlowLabel } from "@repo/sdk/label";

import { PageSection } from "~/components/app-shell/page";
import { Card } from "~/components/ui/card";
import { cn } from "~/lib/cn";

function sourceOf(
  { value }: FlowLabel,
  { inputs }: Pick<FlowDetail, "inputs">,
): string | null {
  switch (value.kind) {
    case "text":
      return null;
    case "input": {
      const input = inputs.find(({ name }) => name === value.name);
      return `from the input ${input?.label ?? value.name}`;
    }
    case "output":
      return `found by ${value.step}`;
  }
}

export function FlowLabels({
  flow,
}: {
  flow: Pick<FlowDetail, "labels" | "inputs">;
}) {
  return (
    <PageSection title="Labels" description="Put on the task it runs in">
      <Card edge="border" size="list">
        <ul aria-label="Labels" className="divide-y">
          {flow.labels.map((label) => {
            const source = sourceOf(label, flow);
            return (
              <li
                key={label.key}
                className="flex min-w-0 flex-wrap items-baseline gap-x-2 px-3 py-2.5 text-item"
              >
                <span
                  className={cn(
                    "wrap-anywhere",
                    label.value.kind === "text" &&
                      label.value.text !== null &&
                      "text-muted-foreground",
                  )}
                >
                  {label.key}
                </span>
                {label.value.kind === "text" && label.value.text !== null && (
                  <span className="wrap-anywhere">{label.value.text}</span>
                )}
                {source !== null && (
                  <span className="text-note-muted wrap-anywhere">
                    {source}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </PageSection>
  );
}
