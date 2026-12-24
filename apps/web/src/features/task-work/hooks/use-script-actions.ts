import type { ScriptName } from "@repo/sdk";

import {
  useDeclineScript,
  useRunScript,
  useStopScript,
  useTrustScript,
} from "~/features/task-work/api/script.mutations";
import { notifyFailure } from "~/lib/notify";

export type ScriptActions = {
  runAgain: () => void;
  stop: () => void;
  stopping: boolean;
  trust: (fingerprint: string) => void;
  decline: () => void;
};

function refused(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

export function useScriptActions(
  taskId: string,
  script: ScriptName,
): ScriptActions {
  const runScript = useRunScript();
  const stopScript = useStopScript();
  const trustScript = useTrustScript();
  const declineScript = useDeclineScript();
  const input = { taskId, script };
  return {
    runAgain: () => {
      runScript.mutate(input, { onError: refused });
    },
    stop: () => {
      stopScript.mutate(input, { onError: refused });
    },
    stopping: stopScript.isPending,
    trust: (fingerprint) => {
      trustScript.mutate({ ...input, fingerprint }, { onError: refused });
    },
    decline: () => {
      declineScript.mutate(input, { onError: refused });
    },
  };
}
