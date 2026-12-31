import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationDraft,
  AutomationStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import { TOOL_START } from "@repo/core/test-utils/automation-testing";
import {
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";

interface AutomationWrite {
  bed: DocumentBed;
  index: number;
  writer: SyncWriter;
}

const DRAFT: AutomationDraft = {
  name: "Client report",
  flow: { level: "project", name: "report" },
  repo: { id: null, name: "platform", remote: null },
  launchText: null,
  agent: null,
  inputs: { values: { client: "acme" }, secrets: ["token"] },
  starts: { kind: "schedule", cron: "0 8 * * *" },
};

function automationsOf({
  bed,
}: Pick<AutomationWrite, "bed">): AutomationRepositoryPort {
  return bed.module.get<symbol, AutomationRepositoryPort>(
    AUTOMATION_REPOSITORY,
    { strict: false },
  );
}

async function changeSyncedAutomation(
  context: AutomationWrite,
  change: (automation: AutomationAggregate) => void,
): Promise<void> {
  const automations = automationsOf(context);
  const automation = await automations.getById(documentTaskId(context.index));
  if (automation === null) {
    throw new Error(`no automation at ${String(context.index)}`);
  }
  change(automation);
  await automations.save(automation);
}

export async function writeSyncedAutomation(
  context: AutomationWrite,
): Promise<string> {
  const id = documentTaskId(context.index);
  await automationsOf(context).save(
    AutomationAggregate.create({
      id,
      owner: context.writer,
      draft: DRAFT,
      at: context.bed.clock.now(),
    }),
  );
  return id;
}

export async function nameOfSyncedAutomation(
  context: Pick<AutomationWrite, "bed" | "index">,
): Promise<string | null> {
  const automation = await automationsOf(context).getById(
    documentTaskId(context.index),
  );
  return automation?.name ?? null;
}

export async function startOfSyncedAutomation(
  context: Pick<AutomationWrite, "bed" | "index">,
): Promise<AutomationStart | null> {
  const automation = await automationsOf(context).getById(
    documentTaskId(context.index),
  );
  return automation?.starts ?? null;
}

export function giveSyncedAutomationATool(
  context: AutomationWrite,
): Promise<void> {
  return changeSyncedAutomation(context, (automation) => {
    automation.change(
      { ...DRAFT, name: automation.name, starts: TOOL_START },
      context.bed.clock.now(),
    );
  });
}

export function renameSyncedAutomation(
  context: AutomationWrite,
): Promise<void> {
  const at = context.bed.clock.now();
  return changeSyncedAutomation(context, (automation) => {
    automation.change({ ...DRAFT, name: `${automation.name} again` }, at);
  });
}

export function removeSyncedAutomation(
  context: AutomationWrite,
): Promise<void> {
  return changeSyncedAutomation(context, (automation) => {
    automation.remove(context.bed.clock.now());
  });
}
