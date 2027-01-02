import { everyArchived } from "@repo/host/command/archived-tasks";
import {
  type CommandPlan,
  type CommandRunner,
  type ReadingHost,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { shellWord, table } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";

interface Findable {
  readonly kind: string;
  readonly id: string;
  readonly title: string;
  readonly where: string | null;
  readonly open: string;
  readonly words: readonly (string | null)[];
}

const TASKS_AT_ONCE = 8;

async function documentsOf(
  host: ReadingHost,
  tasks: readonly { id: string; title: string }[],
): Promise<Findable[]> {
  const found: Findable[] = [];
  for (let from = 0; from < tasks.length; from += TASKS_AT_ONCE) {
    const lists = await Promise.all(
      tasks.slice(from, from + TASKS_AT_ONCE).map(async (task) => ({
        task,
        read: await host.document.list({ taskId: task.id }),
      })),
    );
    for (const { task, read } of lists) {
      found.push(
        ...read.documents.map(({ path, name, title, excerpt }) => ({
          kind: "document",
          id: path,
          title: name,
          where: task.title,
          open: `verdikt document read ${shellWord(name)} --task ${shortIdOf(task.id)}`,
          words: [name, title, excerpt],
        })),
      );
    }
  }
  return found;
}

async function everything(host: ReadingHost): Promise<Findable[]> {
  const [live, archived, { repos }, { groups }, board] = await Promise.all([
    liveTasks(host),
    everyArchived(host),
    host.repo.list(),
    host.flow.groups(),
    host.team.board(),
  ]);
  const flowNames = groups.flatMap(({ flows }) =>
    flows.map(({ name }) => name),
  );
  const mine = new Set(live.map(({ id }) => id));
  return [
    ...live.map(({ id, title, repoName, branch }) => ({
      kind: "task",
      id,
      title,
      where: repoName,
      open: `verdikt task show ${shortIdOf(id)}`,
      words: [title, branch],
    })),
    ...live.flatMap((task) =>
      task.sessions.map(({ id, title }) => ({
        kind: "session",
        id,
        title,
        where: task.title,
        open: `verdikt session screen ${shortIdOf(id)}`,
        words: [title],
      })),
    ),
    ...(await documentsOf(host, live)),
    ...repos.map(({ id, name, root }) => ({
      kind: "repo",
      id,
      title: name,
      where: root,
      open: `verdikt repo branches ${shellWord(name)}`,
      words: [name, root],
    })),
    ...groups.flatMap(({ flows, label }) =>
      flows.map(({ id, name, description }) => ({
        kind: "flow",
        id,
        title: name,
        where: label,
        open: `verdikt flow show ${shellWord(flowNames.filter((one) => one === name).length > 1 ? `${label}/${name}` : name)}`,
        words: [name, description],
      })),
    ),
    ...archived.tasks.map(({ id, title, repoName }) => ({
      kind: "archived task",
      id,
      title,
      where: repoName,
      open: `verdikt task show ${shortIdOf(id)}`,
      words: [title],
    })),
    ...archived.sessions.map(({ id, title, taskTitle }) => ({
      kind: "archived session",
      id,
      title,
      where: taskTitle,
      open: `verdikt session restore ${shortIdOf(id)}`,
      words: [title],
    })),
    ...board.cards
      .filter(({ taskId }) => !mine.has(taskId))
      .map(({ taskId, title, memberId }) => ({
        kind: "task of a member",
        id: taskId,
        title,
        where: board.members.find(({ id }) => id === memberId)?.name ?? null,
        open: `verdikt task show ${shortIdOf(taskId)}`,
        words: [title],
      })),
  ];
}

export class SearchRunner implements CommandRunner<"search"> {
  public async plan({
    words,
    at: { host },
  }: RunnerInput<"search">): Promise<CommandPlan> {
    const asked = words.words
      .flatMap((word) => word.toLowerCase().split(/\s+/u))
      .filter((word) => word !== "");
    if (asked.length === 0) {
      throw mistyped("Say which words to look for.", "verdikt help search");
    }
    const found = (await everything(host)).filter((one) => {
      const own = one.words.join(" ").toLowerCase();
      const around = `${own} ${one.where ?? ""}`.toLowerCase();
      return (
        (asked.some((word) => own.includes(word)) &&
          asked.every((word) => around.includes(word))) ||
        asked.some((word) => word.length > 3 && one.id.endsWith(word))
      );
    });
    return show(
      {
        found: found.map(({ kind, id, title, where, open }) => ({
          kind,
          id,
          title,
          where,
          open,
        })),
      },
      table(found, {
        none: `Nothing holds "${asked.join(" ")}". The words of conversations are not searched.`,
        columns: [
          { head: "kind", cell: ({ kind }) => kind },
          { head: "title", cell: ({ title }) => title },
          { head: "in", cell: ({ where }) => where },
          { head: "open it with", cell: ({ open }) => open, whole: true },
        ],
      }),
    );
  }
}
