import { FlowModelNote } from "~/components/app-shell/flow-model-note";
import { ErrorLine } from "~/components/error-line";
import { RunFrom } from "~/components/run-from";
import type { PickedVersion } from "~/features/new-task/hooks/use-flow-version";
import {
  launchFromOf,
  launchProblemOf,
  offersLocal,
  versionNameOf,
} from "~/lib/flow-launch-from";

export function FlowVersion({
  version: { flow, from, start, choose },
}: {
  version: PickedVersion;
}) {
  if (flow === null) {
    return null;
  }
  const problem = launchProblemOf(flow, launchFromOf(flow, from));
  return (
    <div className="mt-3 flex flex-col gap-2">
      {offersLocal(flow) ? (
        <RunFrom flow={flow} from={from} start={start} onChange={choose} />
      ) : (
        <p role="status" className="text-center text-note-muted">
          <span className="font-mono">{flow.token}</span> runs from{" "}
          {versionNameOf(flow)}.
        </p>
      )}
      <FlowModelNote flow={flow} played={null} className="text-center" />
      {problem !== null && (
        <ErrorLine id="flow-version-problem" text={problem} />
      )}
    </div>
  );
}
