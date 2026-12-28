import { isAbsolute, relative } from "node:path";

import {
  type CommandPlan,
  type CommandRunner,
  type ReadingHost,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { printedFile } from "@repo/host/command/document-bytes";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";

async function pathIn(
  host: ReadingHost,
  { taskId, given }: { taskId: string; given: string },
): Promise<string> {
  if (!isAbsolute(given)) {
    return given.replace(/^\.\//u, "");
  }
  const root = (await liveTasks(host)).find(({ id }) => id === taskId)?.worktree
    .path;
  return root === undefined || root === null ? given : relative(root, given);
}

export class FileReadRunner implements CommandRunner<"file read"> {
  public async plan({
    words,
    shared,
    at: { host, names },
  }: RunnerInput<"file read">): Promise<CommandPlan> {
    const { id: taskId } =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    const path = await pathIn(host, { taskId, given: words.file });
    const { paths } = await host.document.checkPaths({ taskId, paths: [path] });
    if ((paths[0]?.kind ?? null) === null) {
      throw mistyped(
        `The worktree of this task has no file "${words.file}".`,
        `verdikt file list --task ${shortIdOf(taskId)}`,
      );
    }
    return {
      kind: "show",
      output: await printedFile({
        path,
        asText: () => host.document.readFile({ taskId, path }),
        asBytes: () => host.document.readBytes({ taskId, path }),
      }),
    };
  }
}
