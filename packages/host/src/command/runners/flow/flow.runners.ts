import type { RunnersOf } from "@repo/host/command/command-plan";
import { FlowAnswerRunner } from "@repo/host/command/runners/flow/flow-answer.runner";
import { FlowChangeRunner } from "@repo/host/command/runners/flow/flow-change.runner";
import { FlowCheckRunner } from "@repo/host/command/runners/flow/flow-check.runner";
import { FlowCreateRunner } from "@repo/host/command/runners/flow/flow-create.runner";
import { FlowDeleteRunner } from "@repo/host/command/runners/flow/flow-delete.runner";
import { FlowDiffRunner } from "@repo/host/command/runners/flow/flow-diff.runner";
import { FlowDiscardRunner } from "@repo/host/command/runners/flow/flow-discard.runner";
import { FlowListRunner } from "@repo/host/command/runners/flow/flow-list.runner";
import { FlowOpenRunner } from "@repo/host/command/runners/flow/flow-open.runner";
import { FlowReadyRunner } from "@repo/host/command/runners/flow/flow-ready.runner";
import { FlowShowRunner } from "@repo/host/command/runners/flow/flow-show.runner";
import { FlowSuggestRunner } from "@repo/host/command/runners/flow/flow-suggest.runner";
import { FlowTestRunner } from "@repo/host/command/runners/flow/flow-test.runner";
import { FlowTrustRunner } from "@repo/host/command/runners/flow/flow-trust.runner";
import { FlowWriteRunner } from "@repo/host/command/runners/flow/flow-write.runner";

export const flowRunners: RunnersOf<"flow"> = {
  "flow change": new FlowChangeRunner(),
  "flow write": new FlowWriteRunner(),
  "flow test": new FlowTestRunner(),
  "flow list": new FlowListRunner(),
  "flow show": new FlowShowRunner(),
  "flow open": new FlowOpenRunner(),
  "flow ready": new FlowReadyRunner(),
  "flow create": new FlowCreateRunner(),
  "flow diff": new FlowDiffRunner(),
  "flow discard": new FlowDiscardRunner(),
  "flow delete": new FlowDeleteRunner(),
  "flow trust": new FlowTrustRunner(),
  "flow suggest": new FlowSuggestRunner(),
  "flow check": new FlowCheckRunner(),
  "flow answer": new FlowAnswerRunner(),
};
