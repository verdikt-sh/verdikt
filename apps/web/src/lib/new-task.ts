import type { Repo } from "@repo/sdk";
import type { StartPreferences } from "@repo/sdk/start-choice";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import { startRefOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

export type NewTaskFlow = {
  token: string;
  inputs: readonly { secret: boolean }[];
  onCheckout: boolean;
};

type Given = Pick<NewTask, "prompt" | "inputs" | "from" | "labels"> & {
  flow: NewTaskFlow | null;
};

type Within = {
  repo: Repo;
  choice: StartPreferences;
  orgId: string | null;
  agent: string;
  stepsAgent?: string | null;
};

export function newTaskOf(
  { flow, ...given }: Given,
  { repo, choice, orgId, agent, stepsAgent }: Within,
): NewTask {
  return {
    ...given,
    title:
      flow?.inputs.some(({ secret }) => secret) === true
        ? flow.token
        : given.prompt,
    worktreeKind: flow?.onCheckout === true ? "checkout" : "worktree",
    id: createUuidV7(),
    repoId: repo.id,
    repoName: repo.name,
    startRef: startRefOf(repo),
    withoutTools: [],
    askToolsOf: [],
    orgId,
    stepsAgent,
    session: {
      id: createUuidV7(),
      agent,
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    },
  };
}
