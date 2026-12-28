import type { Board, FileRead, MemberTaskView } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import { connectProbe } from "./probe-connection.page.js";

export type ProbeOutcome =
  | { outcome: "answered"; pid: number; afterMs: number }
  | { outcome: "rejected"; message: string; afterMs: number }
  | { outcome: "no answer"; afterMs: number };

export type HostClientProbe = {
  hostPid(): Promise<number>;
  hostVersion(): Promise<string>;
  reconnects(): number;
  callOnceThePortCloses(waitMs: number): Promise<ProbeOutcome>;
  keepFastMode(): Promise<void>;
  documentPath(taskId: string, name: string): Promise<string>;
  createCommentThread(
    taskId: string,
    path: string,
    body: string,
  ): Promise<string>;
  createCommentThreads(
    taskId: string,
    path: string,
    quotes: readonly string[],
  ): Promise<number>;
  replyToCommentThread(threadId: string, body: string): Promise<string>;
  resolveCommentThread(threadId: string): Promise<void>;
  commentThreads(taskId: string, path: string): Promise<ProbedCommentThread[]>;
  checkServer(): Promise<void>;
  teamBoard(): Promise<Board>;
  teamTask(taskId: string): Promise<MemberTaskView>;
  teamDocument(taskId: string, path: string): Promise<FileRead>;
  watchTeamBoard(): Promise<void>;
  teamCardsSeen(): number;
};

export type ProbedCommentThread = {
  id: string;
  resolved: boolean;
  bodies: string[];
};

const AFTER_CLOSE_MS = 20;

const portClosed = new WeakMap<MessagePort, Promise<void>>();
let latestPort: MessagePort | null = null;

function watchClose(port: MessagePort): void {
  portClosed.set(
    port,
    new Promise((resolve) => {
      port.addEventListener("close", () => resolve());
    }),
  );
  latestPort = port;
}

const connection = connectProbe(watchClose);
let reconnectCount = 0;
connection.onReconnect(() => {
  reconnectCount += 1;
});

async function callOnceThePortCloses(waitMs: number): Promise<ProbeOutcome> {
  const port = latestPort;
  if (port === null) {
    throw new Error("no host port yet");
  }
  await portClosed.get(port);
  await new Promise((resolve) => setTimeout(resolve, AFTER_CLOSE_MS));
  const startedAt = performance.now();
  const elapsed = (): number => Math.round(performance.now() - startedAt);
  const answer = connection.client.system.info().then(
    ({ pid }): ProbeOutcome => ({
      outcome: "answered",
      pid,
      afterMs: elapsed(),
    }),
    (error: unknown): ProbeOutcome => ({
      outcome: "rejected",
      message: String(error),
      afterMs: elapsed(),
    }),
  );
  const silence = new Promise<ProbeOutcome>((resolve) => {
    setTimeout(
      () => resolve({ outcome: "no answer", afterMs: elapsed() }),
      waitMs,
    );
  });
  return Promise.race([answer, silence]);
}

async function documentPath(taskId: string, name: string): Promise<string> {
  const { documents } = await connection.client.document.list({ taskId });
  const found = documents.find((document) => document.name === name);
  if (found === undefined) {
    throw new Error(`no document named ${name}`);
  }
  return found.path;
}

async function createCommentThread(
  taskId: string,
  path: string,
  body: string,
): Promise<string> {
  const thread = await connection.client.comment.createThread({
    id: createUuidV7(),
    taskId,
    path,
    anchor: { unit: "block", exact: body, prefix: null, suffix: null },
    comment: { id: createUuidV7(), body },
  });
  return thread.id;
}

async function createCommentThreads(
  taskId: string,
  path: string,
  quotes: readonly string[],
): Promise<number> {
  for (const quote of quotes) {
    await createCommentThread(taskId, path, quote);
  }
  return quotes.length;
}

async function commentThreads(
  taskId: string,
  path: string,
): Promise<ProbedCommentThread[]> {
  const { threads } = await connection.client.comment.listThreads({
    taskId,
    path,
  });
  return threads.map((thread) => ({
    id: thread.id,
    resolved: thread.resolvedAt !== null,
    bodies: thread.comments.map((comment) => comment.body),
  }));
}

const seenCards = new Set<string>();

async function watchTeamBoard(): Promise<void> {
  const { cards, next } = await connection.client.team.board();
  for (const { taskId } of cards) seenCards.add(taskId);
  const changes = await connection.client.team.watchBoard({ after: next });
  void (async () => {
    for await (const change of changes) {
      for (const { taskId } of change.cards) seenCards.add(taskId);
    }
  })();
}

const probe: HostClientProbe = {
  hostPid: async () => (await connection.client.system.info()).pid,
  hostVersion: async () => (await connection.client.system.info()).version,
  reconnects: () => reconnectCount,
  callOnceThePortCloses,
  keepFastMode: async () => {
    await connection.client.preference.set({ name: "fastMode", value: true });
  },
  documentPath,
  createCommentThread,
  createCommentThreads,
  replyToCommentThread: async (threadId, body) => {
    const id = createUuidV7();
    await connection.client.comment.reply({ threadId, id, body });
    return id;
  },
  resolveCommentThread: async (threadId) => {
    await connection.client.comment.resolve({ threadId });
  },
  commentThreads,
  checkServer: async () => {
    const { connections } = await connection.client.server.get();
    await Promise.all(
      connections.map(({ orgId }) => connection.client.server.check({ orgId })),
    );
  },
  teamBoard: () => connection.client.team.board(),
  teamTask: (taskId) => connection.client.team.task({ taskId }),
  teamDocument: (taskId, path) =>
    connection.client.team.readDocument({ taskId, path }),
  watchTeamBoard,
  teamCardsSeen: () => seenCards.size,
};

Reflect.set(globalThis, "hostClientProbe", probe);
