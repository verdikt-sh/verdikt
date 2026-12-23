import type { ScriptDiff } from "@repo/sdk";

import { ScriptLines } from "~/components/script-lines";
import { Card } from "~/components/ui/card";
import { messageOf } from "~/lib/messages";

export function StepScriptDiff({
  path,
  diff,
}: {
  path: string;
  diff: ScriptDiff;
}) {
  return (
    <section
      aria-label="What changed"
      className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-3"
    >
      <p className="text-destructive">
        {messageOf("FLOW_STEP.CHANGED", { path: `./${path}` }).text}
      </p>
      <Card tone="code" size="list" className="min-h-0">
        <ScriptLines label={`./${path} changes`} content="" diff={diff} />
      </Card>
    </section>
  );
}
