import type { OutputAt, RunnerPlace } from "@repo/host/command/command-plan";
import { oneLine } from "@repo/host/command/command-text";
import type { RunAgainCode } from "@repo/sdk";

type RestartCode = NonNullable<OutputAt<"checkpoint.restartCode">>;

export async function foregroundNote(
  { host }: Pick<RunnerPlace, "host">,
  taskId: string,
): Promise<string[]> {
  const { commands } = await host.terminal.foregroundCommands({ taskId });
  if (commands.length === 0) {
    return [];
  }
  const said = commands.map(oneLine).join(", ");
  return [
    commands.length === 1
      ? `${said} is still running in the terminal: its files change under it.`
      : `${said} are still running in the terminals: their files change under them.`,
  ];
}

export function restartCodeSaid(code: RestartCode | null): string {
  if (code === null) {
    return "Verdikt kept no copy of the files from before this step: they stay as they are now.";
  }
  const { after, created, isThere, branch } = code;
  const files =
    after === null ? "were at the start" : `were after ${oneLine(after)}`;
  const own = isThere ? "still on" : "on its own branch,";
  return `The files go back to what they ${files}, ${created ? "on a new branch," : own} ${branch}. A copy of what is in the worktree now is kept first, your own changes included.`;
}

const FILES = {
  stays: "as they are now",
  now: "as they are now, since Verdikt kept no copy from before this step",
  before: "as they were before the first step it plays",
  left: "as the run left them",
} as const satisfies Record<RunAgainCode["start"], string>;

export function againCodeSaid(code: RunAgainCode | null): string {
  if (code === null) {
    return "The worktree stays as it is, and kept steps are not redone.";
  }
  const { start, branch, current } = code;
  return start === "stays"
    ? `It goes on in the same worktree${current === null ? "" : `, on ${current}`}, with the files ${FILES[start]}.`
    : `It starts on a new branch, ${branch}, from the files ${FILES[start]}.${current === null ? "" : ` The commits stay on ${current}.`}`;
}
