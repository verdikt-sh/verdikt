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

interface EditTask {
  task_id: string;
  repo_root: string;
  session_id: string;
  prompt: string;
  created_at: string;
}

interface FlowChange {
  task_id: string;
  flow_id: string;
  before: string | null;
}

function editTasks(db: Kysely<any>): Promise<EditTask[]> {
  return db
    .selectFrom("worktree")
    .innerJoin("task", "task.id", "worktree.task_id")
    .innerJoin("repo", "repo.id", "worktree.repo_id")
    .innerJoin("session", "session.task_id", "worktree.task_id")
    .select([
      "worktree.task_id",
      "repo.root as repo_root",
      "session.id as session_id",
      "session.prompt",
      "session.created_at",
    ])
    .where("worktree.kind", "=", "checkout")
    .orderBy("session.created_at")
    .orderBy("session.id")
    .execute();
}

function conversationOf(task: EditTask, change: FlowChange | null) {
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

async function copyConversations(db: Kysely<any>): Promise<void> {
  const changes: FlowChange[] = await db
    .selectFrom("flow_change")
    .select(["task_id", "flow_id", "before"])
    .execute();
  const changeOf = new Map(changes.map((change) => [change.task_id, change]));
  const kept = new Set<string>();
  for (const task of await editTasks(db)) {
    const conversation = kept.has(task.task_id)
      ? null
      : conversationOf(task, changeOf.get(task.task_id) ?? null);
    if (conversation !== null) {
      kept.add(task.task_id);
      await db.insertInto("flow_conversation").values(conversation).execute();
    }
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
