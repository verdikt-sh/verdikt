import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import type { Repo } from "@repo/sdk";

function folderOf(given: string | null, cwd: string): string {
  if (given === null) {
    return cwd;
  }
  if (given === "~" || given.startsWith("~/")) {
    return join(homedir(), given.slice(1));
  }
  return resolve(cwd, given);
}

function addedText(
  { id, name, root }: Repo,
  known: ReadonlySet<string>,
): string {
  if (known.has(id)) {
    return `${quoted(name)} is already there, in ${root}.`;
  }
  return `Added ${quoted(name)}, in ${root}. Undo: verdikt repo disconnect ${shellWord(root)}`;
}

async function knownRepos({ host }: RunnerPlace): Promise<ReadonlySet<string>> {
  const { repos } = await host.repo.list();
  return new Set(repos.map(({ id }) => id));
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export class RepoAddRunner implements CommandRunner<"repo add"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"repo add">): Promise<CommandPlan> {
    const before = await knownRepos(at);
    if (options.pick) {
      return this.picked(words.folder, {
        isPerson: at.actor.kind === "person",
        before,
      });
    }
    const path = folderOf(words.folder, at.cwd);
    if (!(await isFolder(path))) {
      throw mistyped(`There is no folder ${path}.`, "verdikt help repo add");
    }
    return {
      kind: "do",
      calls: [
        planned("repo.addFolder", { input: { path }, about: { title: path } }),
      ],
      after: (answers) => {
        const [repo] = answers.flatMap((answer) =>
          isAnswerOf("repo.addFolder", answer) ? [answer.output] : [],
        );
        return Promise.resolve(
          repo === undefined
            ? null
            : { data: repo, text: addedText(repo, before) },
        );
      },
    };
  }

  private picked(
    folder: string | null,
    {
      isPerson,
      before,
    }: { readonly isPerson: boolean; readonly before: ReadonlySet<string> },
  ): Promise<CommandPlan> {
    if (folder !== null) {
      throw mistyped(
        "Give a folder or --pick, not both.",
        "verdikt help repo add",
      );
    }
    if (!isPerson) {
      throw mistyped(
        "Only the user picks a folder in the app. Give the folder instead.",
        "verdikt help repo add",
      );
    }
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("repo.add", { input: undefined, about: { title: null } }),
      ],
      after: (answers) => {
        const [repo] = answers.flatMap((answer) =>
          isAnswerOf("repo.add", answer) ? [answer.output] : [],
        );
        if (repo === undefined || repo === null) {
          throw new CommandRefusal({
            code: "COMMAND.NOTHING_PICKED",
            message: "No folder was chosen. Nothing was added.",
          });
        }
        return Promise.resolve({ data: repo, text: addedText(repo, before) });
      },
    });
  }
}
