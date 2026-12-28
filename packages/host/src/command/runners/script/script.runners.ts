import type { RunnersOf } from "@repo/host/command/command-plan";
import { ScriptListRunner } from "@repo/host/command/runners/script/script-list.runner";
import { ScriptLogsRunner } from "@repo/host/command/runners/script/script-logs.runner";
import { ScriptRevokeRunner } from "@repo/host/command/runners/script/script-revoke.runner";
import { ScriptRunRunner } from "@repo/host/command/runners/script/script-run.runner";
import { ScriptSettleRunner } from "@repo/host/command/runners/script/script-settle.runner";
import { ScriptShowRunner } from "@repo/host/command/runners/script/script-show.runner";
import { ScriptTrustRunner } from "@repo/host/command/runners/script/script-trust.runner";
import { ScriptTrustedRunner } from "@repo/host/command/runners/script/script-trusted.runner";

export const scriptRunners: RunnersOf<"script"> = {
  "script show": new ScriptShowRunner(),
  "script logs": new ScriptLogsRunner(),
  "script run": new ScriptRunRunner(),
  "script trust": new ScriptTrustRunner(),
  "script decline": new ScriptSettleRunner("script.decline"),
  "script stop": new ScriptSettleRunner("script.stop"),
  "script list": new ScriptListRunner(),
  "script trusted": new ScriptTrustedRunner(),
  "script revoke": new ScriptRevokeRunner(),
};
