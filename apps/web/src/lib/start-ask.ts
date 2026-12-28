import type { LaunchFrom, Repo } from "@repo/sdk";

export type StartAsk = { startRef: string | null; taskId: string | null };

export type SkillAsk = StartAsk & { agent?: string | null };

export type FlowReadOptions = { from?: LaunchFrom; start?: StartAsk };

export const AT_DEFAULT: StartAsk = { startRef: null, taskId: null };

export function startRefOf(
  repo: Pick<Repo, "startBranch"> | null,
): string | null {
  return repo?.startBranch?.ref ?? null;
}

export function startAskAt(startRef: string | null): StartAsk {
  return { startRef, taskId: null };
}

export function startAskOf(repo: Pick<Repo, "startBranch"> | null): StartAsk {
  return startAskAt(startRefOf(repo));
}
