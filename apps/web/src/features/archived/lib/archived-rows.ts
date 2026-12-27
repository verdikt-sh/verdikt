import type {
  ArchivedAutomation,
  ArchivedAutomations,
  ArchivedList,
  ArchivedSession,
  ArchivedTask,
} from "@repo/sdk";

import {
  type ArchivedConversation,
  archivedConversationsOf,
  writtenNameOf,
} from "~/lib/archived-conversation";
import { type ArchivedFolds, openAutomations } from "~/lib/archived-folds";
import type { ArchivedFilter, ArchivedKind } from "~/lib/archived-search";
import {
  type Candidate,
  type Filterable,
  filter,
  prepare,
  type Span,
} from "~/lib/match";
import { whenIdle } from "~/lib/when-idle";

type Marks = { nameMarks: readonly Span[]; contextMarks: readonly Span[] };

export type ArchivedRow =
  | { kind: "label"; section: ArchivedKind; count: number; first: boolean }
  | ({ kind: "task"; task: ArchivedTask } & Marks)
  | ({
      kind: "automation";
      automation: ArchivedAutomation;
      open: boolean;
    } & Marks)
  | {
      kind: "run";
      automation: ArchivedAutomation;
      search: string;
      index: number;
    }
  | ({
      kind: "conversation";
      conversation: ArchivedConversation;
    } & Marks)
  | ({ kind: "session"; session: ArchivedSession } & Marks);

type FoundAutomation = { automation: ArchivedAutomation } & Marks;

type ArchivedSources = {
  tasks: Filterable<ArchivedTask>;
  runs: Filterable<ArchivedTask>;
  conversations: Filterable<ArchivedConversation>;
  sessions: Filterable<ArchivedSession>;
};

type SearchedArchive = {
  query: string;
  show: ArchivedFilter;
  automations: ArchivedAutomations;
  folds: ArchivedFolds;
};

const SLICE_MS = 8;

const LABEL_HEIGHT = 32;
const ROW_HEIGHT = 44;
const SECTION_GAP = 12;

const sourcesByArchive = new WeakMap<ArchivedList, ArchivedSources>();

export function archivedRowHeight(row: ArchivedRow): number {
  if (row.kind !== "label") {
    return ROW_HEIGHT;
  }
  return row.first ? LABEL_HEIGHT : LABEL_HEIGHT + SECTION_GAP;
}

export function archivedCount(
  archived: ArchivedList,
  { automations }: ArchivedAutomations,
): number {
  return (
    automations.reduce((count, { runs }) => count + runs, 0) +
    archived.tasks.length +
    archived.flowConversations.length +
    archived.toolConversations.length +
    archived.sessions.length
  );
}

export function flowToName({
  title,
  flowName,
}: Pick<ArchivedTask, "title" | "flowName">): string | null {
  if (flowName === null) {
    return null;
  }
  const token = `/${flowName}`;
  return title.split(/\s+/u).includes(token) ? null : token;
}

function taskCandidate(task: ArchivedTask): Candidate {
  return { name: task.title, context: flowToName(task) };
}

function automationCandidate({
  name,
  flowName,
}: ArchivedAutomation): Candidate {
  return { name, context: `/${flowName}` };
}

function foundAutomations({
  search,
  automations,
}: ArchivedAutomations): readonly FoundAutomation[] {
  const named = new Map(
    filter({ rows: automations, candidate: automationCandidate }, search).map(
      ({ row, ...marks }) => [row, marks],
    ),
  );
  return automations.flatMap((automation) => {
    const marks =
      named.get(automation) ??
      (automation.runsFound > 0 ? { nameMarks: [], contextMarks: [] } : null);
    return marks === null ? [] : [{ automation, ...marks }];
  });
}

function automationRows(
  found: readonly FoundAutomation[],
  { search, open }: { search: string; open: ReadonlySet<string> },
): readonly ArchivedRow[] {
  return found.flatMap(({ automation, ...marks }): ArchivedRow[] => {
    const isOpen = open.has(automation.automationId);
    const dated = search !== "" && automation.runsFound > 0;
    const runs = dated ? automation.runsFound : automation.runs;
    return [
      { kind: "automation", automation, open: isOpen, ...marks },
      ...Array.from({ length: isOpen ? runs : 0 }, (_, index): ArchivedRow => ({
        kind: "run",
        automation,
        search: dated ? search : "",
        index,
      })),
    ];
  });
}

function conversationCandidate(conversation: ArchivedConversation): Candidate {
  return { name: conversation.request, context: writtenNameOf(conversation) };
}

function sessionCandidate(session: ArchivedSession): Candidate {
  return { name: session.title, context: session.taskTitle };
}

function sourcesOf(archived: ArchivedList): ArchivedSources {
  const known = sourcesByArchive.get(archived);
  if (known !== undefined) {
    return known;
  }
  const sources: ArchivedSources = {
    tasks: {
      rows: archived.tasks.filter(({ flowName }) => flowName === null),
      candidate: taskCandidate,
    },
    runs: {
      rows: archived.tasks.filter(({ flowName }) => flowName !== null),
      candidate: taskCandidate,
    },
    conversations: {
      rows: archivedConversationsOf(archived),
      candidate: conversationCandidate,
    },
    sessions: { rows: archived.sessions, candidate: sessionCandidate },
  };
  sourcesByArchive.set(archived, sources);
  return sources;
}

export function archivedRows(
  archived: ArchivedList,
  { query, show, automations, folds }: SearchedArchive,
): readonly ArchivedRow[] {
  const sources = sourcesOf(archived);
  const rows: ArchivedRow[] = [];
  const add = (
    section: ArchivedKind,
    found: () => readonly ArchivedRow[],
  ): void => {
    if (show !== "all" && show !== section) {
      return;
    }
    const hits = found();
    if (hits.length > 0) {
      rows.push(
        {
          kind: "label",
          section,
          count: hits.filter(({ kind }) => kind !== "run").length,
          first: rows.length === 0,
        },
        ...hits,
      );
    }
  };
  const taskRows =
    (source: Filterable<ArchivedTask>) => (): readonly ArchivedRow[] =>
      filter(source, query).map(({ row: task, ...marks }) => ({
        kind: "task",
        task,
        ...marks,
      }));
  add("tasks", taskRows(sources.tasks));
  add("automations", () => {
    const found = foundAutomations(automations);
    return automationRows(found, {
      search: automations.search,
      open: openAutomations(folds, {
        automations: found.map(({ automation }) => automation),
        search: automations.search,
        alone: show === "automations",
      }),
    });
  });
  add("runs", taskRows(sources.runs));
  add("conversations", () =>
    filter(sources.conversations, query).map(
      ({ row: conversation, ...marks }) => ({
        kind: "conversation",
        conversation,
        ...marks,
      }),
    ),
  );
  add("sessions", () =>
    filter(sources.sessions, query).map(({ row: session, ...marks }) => ({
      kind: "session",
      session,
      ...marks,
    })),
  );
  return rows;
}

function prepareArchived(archived: ArchivedList, more: () => boolean): boolean {
  const { tasks, runs, conversations, sessions } = sourcesOf(archived);
  return (
    prepare(tasks, more) &&
    prepare(runs, more) &&
    prepare(conversations, more) &&
    prepare(sessions, more)
  );
}

export function prepareWhenIdle(archived: ArchivedList): () => void {
  const pending = { cancel: () => {} };
  const slice = () => {
    const end = performance.now() + SLICE_MS;
    if (!prepareArchived(archived, () => performance.now() < end)) {
      pending.cancel = whenIdle(slice);
    }
  };
  pending.cancel = whenIdle(slice);
  return () => {
    pending.cancel();
  };
}
