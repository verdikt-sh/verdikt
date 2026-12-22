import type { TaskRun } from "@repo/sdk";

import { OutputChips } from "~/components/app-shell/output-chips";
import { shownOutputsOf } from "~/lib/output-chips";

const HEADER_OUTPUTS = 4;

export function HeaderOutputs({ run }: { run: TaskRun | null }) {
  if (run === null) return null;
  return (
    <OutputChips
      entries={shownOutputsOf(run)}
      limit={HEADER_OUTPUTS}
      label="Outputs"
      className="mt-2"
    />
  );
}
