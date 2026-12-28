import type { FlowDetail, Repo } from "@repo/sdk";
import type { StartChoice } from "@repo/sdk/start-choice";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import { startRefOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

type Given = Pick<NewTask, "prompt" | "inputs" | "from" | "labels"> & {
  flow: Pick<FlowDetail, "token" | "inputs" | "onCheckout"> | null;
};

type Within = {
  repo: Repo;
  choice: StartChoice;
  orgId: string | null;
  agent: string;
};

export function newTaskOf(
  { flow, ...given }: Given,
  { repo, choice, orgId, agent }: Within,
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
