import type { StartFlowTrust } from "@repo/sdk";

import { ScriptLines } from "~/components/script-lines";
import { Card } from "~/components/ui/card";
import { whyFlowAsked } from "~/lib/flow-trust-text";

function FlowFile({ path, content, diff }: StartFlowTrust) {
  const changed = diff !== null && diff.added + diff.removed > 0;
  return (
    <Card tone="code" size="list" className="max-h-56 shrink-0">
      <div className="flex h-9 shrink-0 items-center px-3 font-mono text-command">
        <span className="truncate">{path}</span>
      </div>
      <ScriptLines
        label={path}
        content={content}
        diff={changed ? diff : null}
        hunks
      />
    </Card>
  );
}

export function FlowTrustCards({
  trusts,
}: {
  trusts: readonly StartFlowTrust[];
}) {
  return trusts.map((trust) => (
    <div key={trust.flow} className="flex shrink-0 flex-col gap-2">
      <FlowFile {...trust} />
      {trusts.length > 1 && (
        <p className="text-note-muted">{whyFlowAsked(trust)}</p>
      )}
    </div>
  ));
}
