import { isAbsolute, normalize, relative } from "node:path";

import { archivedDocuments } from "@repo/host/command/archived-reading";
import { archivedRunTasks } from "@repo/host/command/archived-runs";
import { everyArchived, putAway } from "@repo/host/command/archived-tasks";
import type {
  ObjectKind,
  ObjectNames,
  OwnPlace,
  ReadingHost,
  ScopedWord,
} from "@repo/host/command/command-plan";
import {
  CommandRefusal,
  mistyped,
  notFound,
} from "@repo/host/command/command-refusal";
import { oneLine } from "@repo/host/command/command-text";
import { isInFolderOf } from "@repo/host/command/folder-of-task";
import { liveTasks, runsOfTasks } from "@repo/host/command/live-tasks";
import {
  type NamedObject,
  objectNamed,
  objectNamedOrNull,
  shortIdOf,
} from "@repo/host/command/object-names";
import type { StepWithRuns, Task } from "@repo/sdk";

function roundsOf(steps: readonly StepWithRuns[], word: string): number {
  const rounds = steps
    .filter(({ id }) => id === word || word.startsWith(`${id}/`))
    .flatMap(({ stepRuns }) => stepRuns.map(({ round }) => round + 1));
  return Math.max(0, ...rounds);
}

function pathsIn(word: string, folder: string | null): readonly string[] {
  const path =
    isAbsolute(word) && folder !== null
      ? relative(folder, word)
      : normalize(word);
  return [...new Set([word, path])];
}

export interface NamingPlace extends OwnPlace {
  readonly cwd: string;
}

function stepMissing(
  steps: readonly StepWithRuns[],
  { word, asked, list }: { word: string; asked: number | null; list: string },
): Error {
  const ids = steps.map(({ id }) => id);
  const rounds = roundsOf(steps, word);
  if (asked !== null && rounds > 0) {
    return notFound(
      `The step "${word}" played ${rounds === 1 ? "1 round" : `${String(rounds)} rounds`}, and no round ${String(asked)}.`,
      list,
    );
  }
  return notFound(
    ids.includes(word)
      ? `The run has not reached the step "${word}" yet.`
      : `The run has no step "${word}". It has: ${ids.join(", ")}.`,
    list,
  );
}

type Finder = (finding: ScopedWord) => Promise<NamedObject>;

export class HostObjectNames implements ObjectNames {
  private readonly finders: Readonly<Record<ObjectKind, Finder>>;

  public constructor(
    private readonly host: ReadingHost,
    private readonly place: NamingPlace,
  ) {
    this.finders = {
      task: ({ word }) => this.taskNamed(word),
      session: ({ word }) => this.sessionNamed(word),
      repo: ({ word }) => this.repoNamed(word),
      organization: ({ word }) => this.organizationNamed(word),
      member: (finding) => this.memberNamed(finding),
      device: (finding) => this.deviceNamed(finding),
      document: (finding) => this.documentNamed(finding),
      flow: ({ word }) => this.flowNamed(word),
      run: (finding) => this.runNamed(finding),
      step: (finding) => this.stepNamed(finding),
      question: ({ word }) => this.questionNamed(word),
    };
  }

  public find(
    kind: ObjectKind,
    word: string | ScopedWord,
  ): Promise<NamedObject> {
    return this.finders[kind](
      typeof word === "string" ? { word, scope: {} } : word,
    );
  }

  public async own(kind: "task" | "session"): Promise<NamedObject> {
    const id = kind === "task" ? this.place.taskId : this.place.sessionId;
    if (id !== null) {
      return this.find(kind, id);
    }
    const here = kind === "task" ? await this.taskHere() : null;
    if (here === null) {
      throw mistyped(`Say which ${kind}.`, `verdikt ${kind} list`);
    }
    return here;
  }

  public async organization(word: string | null): Promise<NamedObject> {
    if (word !== null) {
      return this.find("organization", word);
    }
    const { connections, shown } = await this.host.server.get();
    const current =
      connections.find(({ orgId }) => orgId === shown) ??
      (connections.length === 1 ? connections[0] : undefined);
    if (current === undefined) {
      throw connections.length === 0
        ? new CommandRefusal({
            code: "COMMAND.NOT_CONNECTED",
            message: "Verdikt is connected to no organization.",
            help: "verdikt help organization connect",
          })
        : mistyped(
            "Say which organization with --organization.",
            "verdikt organization list",
          );
    }
    return { id: current.orgId, title: current.organisation.name };
  }

  public async run(
    word: string | null,
    taskId: string | null,
  ): Promise<NamedObject> {
    if (word !== null) {
      return this.find("run", { word, scope: { taskId } });
    }
    const [latest] = await this.runsOf([await this.taskIdOf(taskId)]);
    if (latest === undefined) {
      throw new CommandRefusal({
        code: "COMMAND.NO_RUN",
        message: "This task has no run.",
        help: "verdikt run list --all",
      });
    }
    return latest;
  }

  private async taskIdOf(taskId: string | null): Promise<string> {
    return taskId ?? (await this.own("task")).id;
  }

  private tasks(): Promise<readonly Task[]> {
    return liveTasks(this.host);
  }

  private async taskHere(): Promise<Task | null> {
    const here = (await this.tasks()).filter(
      (task) =>
        task.worktree.kind === "worktree" && isInFolderOf(this.place.cwd, task),
    );
    return here.length === 1 ? (here[0] ?? null) : null;
  }

  private async taskNamed(word: string): Promise<NamedObject> {
    const kind = "task";
    const list = "verdikt task list";
    const live: readonly NamedObject[] = await this.tasks();
    const found = objectNamedOrNull(word, { kind, list, objects: live });
    if (found !== null) {
      return found;
    }
    const archived = await everyArchived(this.host);
    const away =
      objectNamedOrNull(word, { kind, list, objects: putAway(archived) }) ??
      objectNamedOrNull(word, {
        kind,
        list: "verdikt automation archived",
        objects: await archivedRunTasks(this.host),
      });
    if (away !== null) {
      return away;
    }
    await this.refuseMemberTask(word);
    return objectNamed(word, {
      kind,
      list,
      objects: [...live, ...putAway(archived)],
    });
  }

  private async refuseMemberTask(word: string): Promise<void> {
    const { members, cards } = await this.host.team.board();
    const names = new Map(members.map(({ id, name }) => [id, name]));
    const card = objectNamedOrNull(word, {
      kind: "task",
      list: "verdikt task board",
      objects: cards.map(({ taskId, title, memberId }) => ({
        id: taskId,
        title,
        memberId,
      })),
    });
    if (card !== null) {
      throw new CommandRefusal({
        code: "COMMAND.MEMBER_TASK",
        message: `"${oneLine(card.title)}" is a task of ${names.get(card.memberId) ?? "another member"}: nothing of it runs on this device until you pick it up.`,
        help: `verdikt task pick-up ${shortIdOf(card.id)}`,
      });
    }
  }

  private async sessionNamed(word: string): Promise<NamedObject> {
    const [live, archived] = await Promise.all([
      this.tasks(),
      everyArchived(this.host),
    ]);
    const among = {
      kind: "session",
      list: "verdikt session list",
      objects: [
        ...live.flatMap(({ sessions }) => sessions),
        ...archived.sessions,
      ],
    };
    const found = objectNamedOrNull(word, among);
    if (found !== null) {
      return found;
    }
    const task = objectNamedOrNull(word, {
      kind: "task",
      list: "verdikt task list",
      objects: live,
    });
    const own = live.find(({ id }) => id === task?.id)?.sessions ?? [];
    if (task === null || own.length === 0) {
      return objectNamed(word, among);
    }
    const ids = own.map(({ id }) => id);
    throw mistyped(
      [
        `"${word}" is a task. Name one of its sessions:`,
        ...own.map(({ id, title }) => `  ${shortIdOf(id, ids)}  ${title}`),
      ].join("\n"),
      `verdikt session list --task ${shortIdOf(task.id)}`,
    );
  }

  private async repoNamed(word: string): Promise<NamedObject> {
    const { repos } = await this.host.repo.list();
    return objectNamed(word, {
      kind: "repo",
      list: "verdikt repo list",
      objects: repos.map(({ id, name, firstName, root }) => ({
        id,
        title: name,
        also: [firstName, root],
      })),
    });
  }

  private async organizationNamed(word: string): Promise<NamedObject> {
    const { connections } = await this.host.server.get();
    return objectNamed(word, {
      kind: "organization",
      list: "verdikt organization list",
      objects: connections.map(({ orgId, organisation, server }) => ({
        id: orgId,
        title: organisation.name,
        also: [server.host, server.origin],
      })),
    });
  }

  private async memberNamed({ word, scope }: ScopedWord): Promise<NamedObject> {
    const { members } = await this.host.server.listMembers({
      orgId: scope.orgId ?? (await this.organization(null)).id,
    });
    return objectNamed(word, {
      kind: "member",
      list: "verdikt member list",
      objects: members.map(({ id, name, email }) => ({
        id,
        title: name,
        also: [email],
      })),
    });
  }

  private async deviceNamed({ word, scope }: ScopedWord): Promise<NamedObject> {
    const { devices } = await this.host.server.listDevices({
      orgId: scope.orgId ?? (await this.organization(null)).id,
    });
    return objectNamed(word, {
      kind: "device",
      list: "verdikt device list",
      objects: devices.map(({ id, name }) => ({ id, title: name ?? id })),
    });
  }

  private async documentNamed({
    word,
    scope,
  }: ScopedWord): Promise<NamedObject> {
    const taskId = await this.taskIdOf(scope.taskId ?? null);
    const tasks = await this.tasks();
    const documents = tasks.some(({ id }) => id === taskId)
      ? (await this.host.document.list({ taskId })).documents
      : (await archivedDocuments(this.host, taskId)).documents.map((one) => ({
          ...one,
          name: one.path.split("/").at(-1) ?? one.path,
        }));
    const folder = tasks.find(({ id }) => id === taskId)?.worktree.path ?? null;
    const named = pathsIn(word, folder).find((path) =>
      documents.some((one) => one.path === path || one.name === path),
    );
    return objectNamed(named ?? word, {
      kind: "document",
      list:
        taskId === this.place.taskId
          ? "verdikt document list"
          : `verdikt document list --task ${shortIdOf(taskId)}`,
      objects: documents.map(({ path, name, title }) => ({
        id: path,
        title: name,
        also: [title],
        said: name,
      })),
    });
  }

  private async flowNamed(word: string): Promise<NamedObject> {
    const { groups } = await this.host.flow.groups();
    return objectNamed(word, {
      kind: "flow",
      list: "verdikt flow list",
      objects: groups.flatMap(({ flows }) =>
        flows.map(({ id, name, token }) => ({
          id,
          title: name,
          also: [token],
        })),
      ),
    });
  }

  private async runsOf(
    taskIds: readonly string[],
  ): Promise<readonly NamedObject[]> {
    return (await runsOfTasks(this.host, taskIds))
      .toSorted((left, right) => right.number - left.number)
      .map(({ runId, flowName, number }) => ({
        id: runId,
        title: flowName,
        also: [String(number), `#${String(number)}`],
      }));
  }

  private async runNamed({ word, scope }: ScopedWord): Promise<NamedObject> {
    const among = { kind: "run", list: "verdikt run list" };
    const taskId = scope.taskId ?? this.place.taskId;
    if (taskId !== null) {
      const objects = await this.runsOf([taskId]);
      const found =
        scope.taskId === null || scope.taskId === undefined
          ? objectNamedOrNull(word, { ...among, objects })
          : objectNamed(word, { ...among, objects });
      if (found !== null) {
        return found;
      }
    }
    const live = await this.tasks();
    const objects = await this.runsOf(live.map(({ id }) => id));
    if (objectNamedOrNull(word, { ...among, objects }) === null) {
      await this.refuseArchivedRun(word, among);
    }
    return objectNamed(word, { ...among, objects });
  }

  private async refuseArchivedRun(
    word: string,
    among: { readonly kind: string; readonly list: string },
  ): Promise<void> {
    const [list, ofAutomations] = await Promise.all([
      everyArchived(this.host),
      archivedRunTasks(this.host),
    ]);
    const archived: NamedObject[] = [...putAway(list), ...ofAutomations];
    const runs = await runsOfTasks(
      this.host,
      archived.map(({ id }) => id),
    );
    const run = objectNamedOrNull(word, {
      ...among,
      objects: runs.map(({ runId, flowName, taskId }) => ({
        id: runId,
        title: flowName,
        taskId,
      })),
    });
    if (run !== null) {
      const task = archived.find(({ id }) => id === run.taskId);
      throw new CommandRefusal({
        code: "COMMAND.RUN_ARCHIVED",
        message: `The run "${run.title}" (${shortIdOf(run.id)}) belongs to an archived task, "${oneLine(task?.title ?? "")}".`,
        help: `verdikt task restore ${shortIdOf(run.taskId)}`,
      });
    }
  }

  private async stepNamed({ word, scope }: ScopedWord): Promise<NamedObject> {
    const runId =
      scope.runId ?? (await this.run(null, scope.taskId ?? null)).id;
    const read = await this.host.flow.stepsOfRun({ runId });
    const { round: asked = null } = scope;
    const latest = new Map<string, NamedObject>();
    for (const { id, stepRuns: every } of read?.steps ?? []) {
      const stepRuns =
        asked === null
          ? every
          : every.filter(({ round }) => round + 1 === asked);
      for (const { seq, item } of stepRuns) {
        const part = item === null ? id : `${id}/${item.label}`;
        latest.set(part, { id: String(seq), title: part });
      }
      const round = stepRuns.at(-1)?.round;
      const shown =
        stepRuns.findLast(
          (one) => one.round === round && one.status !== "success",
        ) ?? stepRuns.at(-1);
      if (shown !== undefined) {
        latest.set(id, { id: String(shown.seq), title: id });
      }
    }
    const among = {
      kind: "step",
      list: `verdikt run show ${shortIdOf(runId)}`,
      objects: [...latest.values()],
    };
    const found = objectNamedOrNull(word, among);
    if (found === null) {
      throw stepMissing(read?.steps ?? [], { word, asked, list: among.list });
    }
    return found;
  }

  private async questionNamed(word: string): Promise<NamedObject> {
    for await (const {
      questions,
    } of await this.host.commandQuestion.watchOpen()) {
      return objectNamed(word, {
        kind: "question",
        list: "verdikt question list",
        objects: questions.map(({ id, action, subjects }) => ({
          id,
          title: `${action} ${subjects.join(", ")}`,
        })),
      });
    }
    throw notFound(`No question is named "${word}".`, "verdikt question list");
  }
}
