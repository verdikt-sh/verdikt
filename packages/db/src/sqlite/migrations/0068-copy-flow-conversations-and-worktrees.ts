import type { Kysely } from "kysely";

const WORKTREE_COLUMNS = [
  "task_id",
  "repo_id",
  "path",
  "branch",
  "status",
  "failure",
  "created_at",
  "updated_at",
  "kind",
] as const;

const ASKED =
  /^You are (?<verb>changing the Verdikt flow|writing a new Verdikt flow,) \/(?<name>\S+?)\. The user asked:\n\n(?<request>(?:>[^\n]*(?:\n|$))+)/u;

const WRITTEN_IN = /^Write it in (?<path>.+), at .+\. A script it runs$/mu;

const CHANGED_FILE =
  /^Files: (?<path>.+?\.ya?ml) and the scripts its steps run: /mu;

const PERSONAL = "~/.verdikt/";

interface EditSession {
  task_id: string;
  repo_root: string;
  session_id: string;
  title: string;
  prompt: string;
  archived_at: string | null;
  created_at: string;
}

interface FlowChange {
  task_id: string;
  flow_id: string;
  before: string | null;
}

function editSessions(db: Kysely<any>): Promise<EditSession[]> {
  return db
    .selectFrom("worktree")
    .innerJoin("task", "task.id", "worktree.task_id")
    .innerJoin("repo", "repo.id", "worktree.repo_id")
    .innerJoin("session", "session.task_id", "worktree.task_id")
    .select([
      "worktree.task_id",
      "repo.root as repo_root",
      "session.id as session_id",
      "session.title",
      "session.prompt",
      "session.archived_at",
      "session.created_at",
    ])
    .where("worktree.kind", "=", "checkout")
    .orderBy("session.created_at")
    .orderBy("session.id")
    .execute();
}

async function heldByRuns(
  db: Kysely<any>,
): Promise<{ played: Set<string>; tasks: Set<string> }> {
  const runs = await db.selectFrom("flow_run").select("task_id").execute();
  const steps = await db
    .selectFrom("flow_run_step")
    .select("session_id")
    .where("session_id", "is not", null)
    .execute();
  const inStep = await db
    .selectFrom("session")
    .select(["id", "task_id"])
    .where("step_index", "is not", null)
    .execute();
  const inLane = await db
    .selectFrom("session")
    .select(["id", "task_id"])
    .where("lane_id", "is not", null)
    .execute();
  const marked = [...inStep, ...inLane];
  return {
    played: new Set([
      ...steps.map((step) => String(step.session_id)),
      ...marked.map((session) => String(session.id)),
    ]),
    tasks: new Set([...runs, ...marked].map((row) => String(row.task_id))),
  };
}

function conversationOf(task: EditSession, change: FlowChange | null) {
  const { verb, name, request } = ASKED.exec(task.prompt)?.groups ?? {};
  if (verb === undefined || name === undefined || request === undefined) {
    return null;
  }
  const isNew = verb.startsWith("writing");
  const path =
    (isNew ? WRITTEN_IN : CHANGED_FILE).exec(task.prompt)?.groups?.path ??
    `.verdikt/flows/${name}.yaml`;
  const level = path.startsWith(PERSONAL) ? "personal" : "project";
  const folder = level === "personal" ? "" : task.repo_root;
  return {
    task_id: task.task_id,
    session_id: task.session_id,
    flow_id: change?.flow_id ?? `${level}:${folder}:${name}`,
    flow_name: name,
    level,
    path,
    request: request
      .trimEnd()
      .split("\n")
      .map((line) => line.replace(/^> ?/u, ""))
      .join("\n"),
    purpose: isNew ? "new" : "change",
    before: change?.before ?? null,
    written_at: task.created_at,
    created_at: task.created_at,
  };
}

type Conversation = NonNullable<ReturnType<typeof conversationOf>>;

function laterConversationOf(
  session: EditSession,
  first: Conversation,
): Conversation {
  return {
    ...first,
    task_id: session.session_id,
    session_id: session.session_id,
    request:
      conversationOf(session, null)?.request ??
      (session.prompt.trim() || session.title),
    purpose: "change",
    written_at: session.created_at,
    created_at: session.created_at,
  };
}

async function giveOwnTask(
  db: Kysely<any>,
  { task_id: from, session_id: id, title }: EditSession,
): Promise<void> {
  const task = await db
    .selectFrom("task")
    .selectAll()
    .where("id", "=", from)
    .executeTakeFirstOrThrow();
  const worktree = await db
    .selectFrom("worktree")
    .selectAll()
    .where("task_id", "=", from)
    .executeTakeFirstOrThrow();
  const folder = String(worktree.path).replace(`#${from}`, "");
  await db
    .insertInto("task")
    .values({ ...task, id, title })
    .execute();
  await db
    .insertInto("worktree")
    .values({ ...worktree, task_id: id, path: `${folder}#${id}` })
    .execute();
  await db
    .updateTable("session")
    .set({ task_id: id })
    .where("id", "=", id)
    .execute();
  for (const table of ["conversation_upload", "session_screen"]) {
    await db
      .updateTable(table)
      .set({ task_id: id })
      .where("session_id", "=", id)
      .execute();
  }
}

async function archiveWithItsSession(
  db: Kysely<any>,
  { taskId, sessionId, at }: { taskId: string; sessionId: string; at: string },
): Promise<void> {
  await db
    .updateTable("task")
    .set({ state: "archived", archived_at: at })
    .where("id", "=", taskId)
    .where("archived_at", "is", null)
    .execute();
  await db
    .updateTable("session")
    .set({ archived_at: null })
    .where("id", "=", sessionId)
    .execute();
}

async function convert(
  db: Kysely<any>,
  sessions: readonly EditSession[],
  { change, hasRun }: { change: FlowChange | null; hasRun: boolean },
): Promise<void> {
  const asked = sessions.find((each) => conversationOf(each, null) !== null);
  const written = asked === undefined ? null : conversationOf(asked, change);
  if (asked === undefined || written === null) {
    return;
  }
  const later = sessions.filter((each) => each !== asked);
  const moved = hasRun ? sessions : later;
  const first = hasRun ? { ...written, task_id: asked.session_id } : written;
  for (const session of moved) {
    await giveOwnTask(db, session);
  }
  await db
    .insertInto("flow_conversation")
    .values([
      first,
      ...later.map((session) => laterConversationOf(session, first)),
    ])
    .execute();
  for (const { session_id: sessionId, archived_at: at } of sessions) {
    if (at !== null) {
      const taskId = sessionId === first.session_id ? first.task_id : sessionId;
      await archiveWithItsSession(db, { taskId, sessionId, at });
    }
  }
  await db
    .updateTable("task_panel")
    .set({ last_session_id: hasRun ? null : first.session_id })
    .where("task_id", "=", asked.task_id)
    .where(
      "last_session_id",
      "in",
      moved.map((session) => session.session_id),
    )
    .execute();
}

async function copyConversations(db: Kysely<any>): Promise<void> {
  const changes: FlowChange[] = await db
    .selectFrom("flow_change")
    .select(["task_id", "flow_id", "before"])
    .execute();
  const changeOf = new Map(changes.map((change) => [change.task_id, change]));
  const { played, tasks } = await heldByRuns(db);
  const sessionsOf = Map.groupBy(
    (await editSessions(db)).filter(({ session_id: id }) => !played.has(id)),
    (session) => session.task_id,
  );
  for (const [taskId, sessions] of sessionsOf) {
    await convert(db, sessions, {
      change: changeOf.get(taskId) ?? null,
      hasRun: tasks.has(taskId),
    });
  }
}

export async function up(db: Kysely<any>): Promise<void> {
  await copyConversations(db);
  await db
    .insertInto("new_flow_kept")
    .columns(["flow_id", "name", "path", "created_at"])
    .expression(
      db
        .selectFrom("new_flow")
        .select(["flow_id", "name", "path", "created_at"]),
    )
    .execute();
  await db
    .insertInto("worktree_next")
    .columns([...WORKTREE_COLUMNS])
    .expression(db.selectFrom("worktree").select([...WORKTREE_COLUMNS]))
    .execute();
}
