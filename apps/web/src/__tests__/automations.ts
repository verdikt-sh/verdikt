import type {
  ArchivedAutomation,
  Automation,
  Occurrence,
  TriggerEvent,
  TriggerReading,
} from "@repo/sdk";

export function occurrence(changes: Partial<Occurrence> = {}): Occurrence {
  return {
    id: "00000000-0000-4000-8000-0000000000a1",
    automationId: "00000000-0000-4000-8000-000000000001",
    automationName: "Client report",
    trigger: "schedule",
    event: null,
    scheduledFor: null,
    namedAt: new Date(2026, 11, 25, 8, 0).toISOString(),
    status: "done",
    skipReason: null,
    lateReason: null,
    missed: null,
    hold: null,
    task: null,
    step: null,
    steps: null,
    question: null,
    failedStep: null,
    startedAt: null,
    endedAt: null,
    ...changes,
  };
}

export function automation(changes: Partial<Automation> = {}): Automation {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Client report",
    flow: {
      id: "project:/code/client-reports:client-report",
      level: "project",
      name: "client-report",
    },
    repo: {
      id: "00000000-0000-4000-8000-0000000000b1",
      name: "client-reports",
      remote: null,
    },
    starts: { kind: "schedule", cron: "0 8 * * 1-5" },
    enabled: true,
    pause: null,
    nextRunAt: new Date(2026, 11, 28, 8, 0).toISOString(),
    runsHere: true,
    repoMissing: false,
    missingSecrets: [],
    reading: null,
    lastRun: null,
    runs: [],
    ...changes,
  };
}

export function archivedAutomation(
  changes: Partial<ArchivedAutomation> = {},
): ArchivedAutomation {
  return {
    automationId: "00000000-0000-4000-8000-000000000001",
    name: "Client report",
    flowName: "client-report",
    repoName: "client-reports",
    removed: false,
    runs: 3,
    runsFound: 0,
    lastRunAt: "2026-12-24T08:00:00.000Z",
    ...changes,
  };
}

export function triggerEvent(
  changes: Partial<TriggerEvent> = {},
): TriggerEvent {
  return {
    id: "00000000-0000-4000-8000-0000000000e1",
    title: "Refund sent twice on retry",
    by: { id: "u1", name: "Ada" },
    at: new Date(2026, 11, 26, 8, 42).toISOString(),
    ...changes,
  };
}

function triggerReading(changes: Partial<TriggerReading> = {}): TriggerReading {
  return {
    lookedAt: new Date(2026, 11, 26, 9, 11).toISOString(),
    nextLookAt: new Date(2026, 11, 26, 9, 13).toISOString(),
    failure: null,
    stop: null,
    queued: 0,
    asked: 0,
    ...changes,
  };
}

export function triggeredAutomation(
  reading: Partial<TriggerReading> = {},
  changes: Partial<Automation> = {},
): Automation {
  return automation({
    name: "Fix ready tickets",
    starts: {
      kind: "tool",
      tool: { level: "personal", name: "tickets/ready" },
      values: {},
      whose: { kind: "mine" },
      fills: { inputs: {}, launchText: null },
      everyMinutes: 1,
    },
    nextRunAt: null,
    reading: triggerReading(reading),
    ...changes,
  });
}
