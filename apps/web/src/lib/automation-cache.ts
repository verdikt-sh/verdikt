import type {
  Automation,
  AutomationErrors,
  AutomationList,
  CreateAutomationInput,
  Occurrence,
  OccurrenceDetail,
  OccurrencePage,
  TriggerReading,
  TurnAutomationInput,
} from "@repo/sdk";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import { automationRunsQuery, RUNS_PER_PAGE } from "~/lib/automation-queries";
import { orpc } from "~/lib/host";

export type AutomationCreation = {
  id: string;
  repoName: string;
  input: CreateAutomationInput;
};

type Rereads = { begun: number; shown: number };

const NOT_SAVED_YET = "new:";

const NOT_LOOKED_YET: TriggerReading = {
  lookedAt: null,
  nextLookAt: null,
  failure: null,
  stop: null,
  queued: 0,
  asked: 0,
};

const rereadsOf = new WeakMap<QueryClient, Map<string, Rereads>>();

export class AutomationRefusedError extends Error {
  public constructor(public readonly errors: AutomationErrors) {
    super("The automation was refused.");
  }
}

export function isSaved({ id }: Pick<Automation, "id">): boolean {
  return !id.startsWith(NOT_SAVED_YET);
}

export function creationOf(
  input: CreateAutomationInput,
  repoName: string,
): AutomationCreation {
  return { id: `${NOT_SAVED_YET}${crypto.randomUUID()}`, repoName, input };
}

export function withCreated(
  { automations }: AutomationList,
  { id, repoName, input: { name, flow, repoId, starts } }: AutomationCreation,
): AutomationList {
  return {
    automations: [
      ...automations,
      {
        id,
        name,
        flow: { id: null, ...flow },
        repo: { id: repoId, name: repoName, remote: null },
        starts,
        enabled: true,
        pause: null,
        nextRunAt: null,
        runsHere: true,
        repoMissing: false,
        missingSecrets: [],
        reading: starts.kind === "schedule" ? null : NOT_LOOKED_YET,
        lastRun: null,
        runs: [],
      },
    ],
  };
}

export function withoutAutomation(
  { automations }: AutomationList,
  id: string,
): AutomationList {
  return { automations: automations.filter((one) => one.id !== id) };
}

export function withRestored(
  { automations }: AutomationList,
  { id, before }: { id: string; before: AutomationList },
): AutomationList {
  const at = before.automations.findIndex((one) => one.id === id);
  return {
    automations: automations.toSpliced(
      at,
      0,
      ...before.automations.slice(at, at + 1),
    ),
  };
}

export function withSaved(
  { automations }: AutomationList,
  saved: Automation,
): AutomationList {
  return {
    automations: automations.map((one) => (one.id === saved.id ? saved : one)),
  };
}

export function withTurned(
  { automations }: AutomationList,
  { id, enabled }: TurnAutomationInput,
): AutomationList {
  return {
    automations: automations.map((one) =>
      one.id === id
        ? { ...one, enabled, runsHere: one.runsHere || enabled }
        : one,
    ),
  };
}

export function withTurnUndone(
  { automations }: AutomationList,
  {
    input: { id, enabled },
    before,
  }: { input: TurnAutomationInput; before: AutomationList },
): AutomationList {
  const was = before.automations.find((one) => one.id === id);
  return {
    automations: automations.map((one) =>
      one.id === id
        ? {
            ...one,
            enabled: !enabled,
            runsHere: was?.runsHere ?? one.runsHere,
          }
        : one,
    ),
  };
}

export function withRunStatus(
  run: OccurrenceDetail,
  status: "starting" | "skipped",
): OccurrenceDetail {
  return run.occurrence === null
    ? run
    : {
        ...run,
        occurrence: {
          ...run.occurrence,
          status,
          skipReason: status === "skipped" ? "by-you" : null,
        },
      };
}

export function withRunSkipped<Cursor>(
  { pages, pageParams }: InfiniteData<OccurrencePage, Cursor>,
  { id, skipped }: { id: string; skipped: boolean },
): InfiniteData<OccurrencePage, Cursor> {
  return {
    pages: pages.map((page) => ({
      ...page,
      occurrences: page.occurrences.map((run) =>
        run.id === id
          ? {
              ...run,
              status: skipped ? "skipped" : "queued",
              skipReason: skipped ? "by-you" : null,
            }
          : run,
      ),
    })),
    pageParams,
  };
}

function isOlder(run: Occurrence, last: Occurrence): boolean {
  return (
    run.namedAt < last.namedAt ||
    (run.namedAt === last.namedAt && run.id > last.id)
  );
}

export function withNewestRuns<Cursor>(
  { pages, pageParams }: InfiniteData<OccurrencePage, Cursor>,
  newest: OccurrencePage,
): InfiniteData<OccurrencePage, Cursor> {
  const known = pages.flatMap(({ occurrences }) => occurrences);
  const ids = new Set(newest.occurrences.map(({ id }) => id));
  const last = newest.occurrences.at(-1);
  const older =
    newest.next === null || last === undefined
      ? []
      : known.filter((run) => !ids.has(run.id) && isOlder(run, last));
  const joined = older.length > 0 && known.some(({ id }) => ids.has(id));
  return {
    pages: [
      joined
        ? {
            occurrences: [...newest.occurrences, ...older],
            total: newest.total,
            next: pages.at(-1)?.next ?? null,
          }
        : newest,
    ],
    pageParams: pageParams.slice(0, 1),
  };
}

function rereadsFor(queryClient: QueryClient, automationId: string): Rereads {
  const byAutomation = rereadsOf.get(queryClient) ?? new Map<string, Rereads>();
  rereadsOf.set(queryClient, byAutomation);
  const rereads = byAutomation.get(automationId) ?? { begun: 0, shown: 0 };
  byAutomation.set(automationId, rereads);
  return rereads;
}

function queuedIn(
  runs: InfiniteData<OccurrencePage> | undefined,
): ReadonlySet<string> {
  return new Set(
    runs?.pages.flatMap(({ occurrences }) =>
      occurrences.flatMap(({ id, status }) => (status === "queued" ? id : [])),
    ),
  );
}

async function readPastQueued(
  automationId: string,
  queued: ReadonlySet<string>,
): Promise<OccurrencePage> {
  const left = new Set(queued);
  const occurrences: Occurrence[] = [];
  let after: OccurrencePage["next"] = null;
  for (;;) {
    const read: OccurrencePage = await orpc.automation.occurrences.call({
      automationId,
      after,
      limit: RUNS_PER_PAGE,
    });
    occurrences.push(...read.occurrences);
    for (const { id } of read.occurrences) {
      left.delete(id);
    }
    after = read.next;
    if (left.size === 0 || after === null) {
      return { ...read, occurrences };
    }
  }
}

async function readNewest(
  queryClient: QueryClient,
  automationId: string,
): Promise<void> {
  const { queryKey } = automationRunsQuery(automationId);
  if (queryClient.getQueryData(queryKey) === undefined) {
    await queryClient.getQueryCache().find({ queryKey })?.promise;
  }
  if (queryClient.getQueryData(queryKey) === undefined) {
    return;
  }
  const rereads = rereadsFor(queryClient, automationId);
  rereads.begun += 1;
  const turn = rereads.begun;
  const newest = await readPastQueued(
    automationId,
    queuedIn(queryClient.getQueryData(queryKey)),
  );
  if (turn < rereads.shown) {
    return;
  }
  rereads.shown = turn;
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, (data) =>
    data === undefined ? data : withNewestRuns(data, newest),
  );
}

export async function rereadRuns(
  queryClient: QueryClient,
  automationId: string,
): Promise<void> {
  try {
    await readNewest(queryClient, automationId);
  } catch {
    await queryClient.invalidateQueries({
      queryKey: automationRunsQuery(automationId).queryKey,
    });
  }
}
