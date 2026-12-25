import { formatCount } from "~/lib/format";

export function launchScriptPromptOf(portRangeSize: number | null): string {
  const ports =
    portRangeSize === null
      ? "the first of the ports"
      : `the first of ${formatCount(portRangeSize)} ports`;
  return `Write .verdikt/launch.sh for this repository. Verdikt runs it once in each new worktree, before the agent starts. Read the repository to find what a fresh checkout needs: install the dependencies, copy the files git ignores such as .env, start the services. VERDIKT_PORT holds ${ports} kept for the task. Keep it short, make it executable, and run it once to check it.`;
}
