import type { RunnersOf } from "@repo/host/command/command-plan";
import { DiagnosticsRunner } from "@repo/host/command/runners/diagnostics/diagnostics.runner";

export const diagnosticsRunners: RunnersOf<"diagnostics"> = {
  diagnostics: new DiagnosticsRunner(),
};
