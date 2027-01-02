import { CoreAutomationModule } from "@repo/core/modules/automation/automation.module";
import {
  AutomationService,
  type CreateAutomationInput,
} from "@repo/core/modules/automation/automation.service";
import type { ToolStart } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { FakeNetworkAdapter } from "@repo/core/modules/network/adapters/network/fake-network.adapter";
import { NETWORK_PORT } from "@repo/core/modules/network/adapters/network/network.port";
import type { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import { NOTIFIER_PORT } from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { StepScriptService } from "@repo/core/modules/script/services/step-script/step-script.service";
import { ARCHIVE_IMPORTS } from "@repo/core/test-utils/archive-run-testing";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
  type FlowBedOptions,
} from "@repo/core/test-utils/flow-testing";
import { vi } from "vitest";

export const REPORT = `
inputs:
  client: { type: text, required: true, label: Client }
  token: { type: text, secret: true }
steps:
  - id: fetch
    run: ./scripts/fetch.sh
  - id: review
    ask: Send the report?
`;

export const TOOL_START: ToolStart = {
  kind: "tool",
  tool: { level: "personal", name: "ready-tickets" },
  values: { team: "platform" },
  whose: { kind: "chosen", people: ["u1", "u2"] },
  fills: { inputs: { client: "customer" }, launchText: null },
  everyMinutes: 1,
};

const FETCH = "#!/bin/sh\necho fetch\n";

export interface AutomationBed extends FlowBed {
  automations: AutomationService;
  flows: FlowService;
  notifier: FakeNotifierAdapter;
  network: FakeNetworkAdapter;
  putFlow: (name: string, text: string) => void;
  putScript: (text: string) => void;
}

function leaveStepScriptsToTheSpec({ module }: FlowBed): void {
  module.get(StepScriptService, { strict: false }).handle = () =>
    Promise.resolve();
}

export async function bootAutomations(
  options: FlowBedOptions = {},
): Promise<AutomationBed> {
  const bed = await bootFlows({
    ...options,
    imports: [
      CoreScriptModule,
      ...ARCHIVE_IMPORTS,
      CoreAutomationModule,
      ...(options.imports ?? []),
    ],
  });
  leaveStepScriptsToTheSpec(bed);
  const files = new Map<string, string>();
  const putFlow = (name: string, text: string) => {
    files.set(name, text);
    bed.flowDisk.put(
      `${FLOW_BED_ROOT}/.verdikt/flows`,
      [...files].map(([flow, content]) => ({ name: flow, text: content })),
    );
  };
  const putScript = (text: string) => {
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/fetch.sh": text });
  };
  putFlow("report", REPORT);
  putScript(FETCH);
  return {
    ...bed,
    automations: bed.module.get(AutomationService),
    flows: bed.module.get(FlowService),
    notifier: bed.module.get<symbol, FakeNotifierAdapter>(NOTIFIER_PORT),
    network: bed.module.get<symbol, FakeNetworkAdapter>(NETWORK_PORT, {
      strict: false,
    }),
    putFlow,
    putScript,
  };
}

export async function createAutomation(
  { automations, repoId }: AutomationBed,
  input: Partial<CreateAutomationInput> = {},
): Promise<AutomationDetailResponseDto> {
  const { automation, errors } = await automations.create({
    orgId: null,
    name: "Client report",
    flow: { level: "project", name: "report" },
    repoId,
    launchText: null,
    inputs: { client: "acme" },
    agent: null,
    starts: { kind: "schedule", cron: "0 8 * * *" },
    ...input,
  });
  if (automation === null) {
    throw new Error(`the automation was refused: ${JSON.stringify(errors)}`);
  }
  return automation;
}

export async function trustScripts({
  flows,
  repoId,
}: AutomationBed): Promise<void> {
  const ask = {
    repoId,
    prompt: "/report",
    choices: {
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    },
    inputs: { client: "acme" },
    from: "base",
    startRef: null,
    taskId: null,
  } as const;
  const { questions } = await flows.prepare(ask);
  await flows.trust({ ...ask, questions });
}

export async function runOnceLaunched(
  { automations, module }: AutomationBed,
  id: string,
): Promise<OccurrenceResponseDto> {
  const launched = await vi.waitFor(async () => {
    const occurrence = await automations.getOccurrence(id);
    if (occurrence === null || occurrence.status === "starting") {
      throw new Error("the run is still starting");
    }
    return occurrence;
  });
  await module
    .get(AutomationTurnService)
    .changeOccurrence(launched, () => false);
  return launched;
}

export async function runAutomation(
  bed: AutomationBed,
  automationId: string,
): Promise<OccurrenceResponseDto> {
  bed.clock.advance(1000);
  const occurrence = await bed.automations.runNow(automationId);
  if (occurrence === null) {
    throw new Error("no run was written");
  }
  return runOnceLaunched(bed, occurrence.id);
}

export async function endFetch(
  { flows }: AutomationBed,
  { taskId, status }: { taskId: string; status: "success" | "failed" },
): Promise<void> {
  const run = await vi.waitFor(async () => {
    const [first] = await flows.taskRuns([taskId]);
    if (first === undefined) {
      throw new Error("the run is not there");
    }
    return first;
  });
  await flows.scriptStepEnded({
    runId: run.runId,
    seq: run.currentSeq ?? 0,
    status,
    outputs: {},
  });
}
