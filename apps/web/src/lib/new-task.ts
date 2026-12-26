import type { Repo } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";

import type { StartChoice } from "~/lib/choices";
import { startRefOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

type Given = Pick<NewTask, "prompt" | "inputs" | "from">;

type Within = { repo: Repo; choice: StartChoice; orgId: string | null };

export function newTaskOf(
  given: Given,
  { repo, choice, orgId }: Within,
): NewTask {
  return {
    ...given,
    id: createUuidV7(),
    repoId: repo.id,
    repoName: repo.name,
    startRef: startRefOf(repo),
    orgId,
    session: {
      id: createUuidV7(),
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    },
  };
}
