import type { Effort } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { type ReactNode, useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import type { useFlows } from "~/api/flow.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { useSkills } from "~/api/skill.queries";
import { NewTaskNote } from "~/features/new-task/components/new-task-note";
import { PreferenceMenus } from "~/features/new-task/components/preference-menus";
import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { useAddRepository } from "~/features/new-task/hooks/use-add-repository";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import {
  isTooLong,
  placeholderOf,
  PREFERENCES_LOAD,
  retryOf,
  typedIn,
} from "~/features/new-task/lib/composer";
import { localDraftOf } from "~/features/new-task/lib/skill-tokens";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { notifySaveRefused } from "~/lib/notify";
import type { NewTask } from "~/lib/task-cache";

type Composer = {
  canLaunch: boolean;
  launch: () => void;
  skills: ReturnType<typeof useSkills>;
  flows: ReturnType<typeof useFlows>;
  menus: ReactNode;
  note: ReactNode;
};

export function useComposer({
  prompt,
  onLaunch,
  onClose,
}: {
  prompt: string;
  onLaunch: (start: NewTask) => void;
  onClose: () => void;
}): Composer {
  const { repos, preferences, lastRepo, repo, flows } = useTaskRepo();
  const models = useClaudeModels();
  const addRepository = useAddRepository();
  const chooseRepo = useChooseRepo();
  const choose = useSavePreference(notifySaveRefused);
  const skills = useSkills(repo?.id ?? null);
  const tooLong = isTooLong(prompt);
  const [effort, setEffort] = useState<Effort | null>(null);
  const choice = startChoiceOf(
    withEffort(preferences.data, effort),
    models.data,
  );
  const canLaunch =
    prompt.trim() !== "" &&
    !tooLong &&
    repo !== null &&
    choice?.offered === true;

  const launch = (): void => {
    if (!canLaunch) {
      return;
    }
    onLaunch({
      id: createUuidV7(),
      prompt,
      inputs: null,
      from: "base",
      repoId: repo.id,
      repoName: repo.name,
      orgId: preferences.data?.currentOrganisation ?? null,
      session: {
        id: createUuidV7(),
        model: choice.model,
        effort: choice.effort,
        permissionMode: choice.permissionMode,
        fastMode: choice.fastMode,
      },
    });
  };

  useConfirm(launch, canLaunch);
  useClose((event) => {
    if (!typedIn(event)) {
      onClose();
    }
  });

  return {
    canLaunch,
    launch,
    skills,
    flows,
    menus: (
      <>
        <RepositoryMenu
          repos={repos}
          lastRepo={lastRepo}
          chosen={repo?.id ?? null}
          onChoose={chooseRepo}
          onAdd={addRepository}
        />
        <PreferenceMenus
          preferences={preferences.data ?? null}
          effort={effort}
          onEffort={setEffort}
          models={models.data?.models}
          placeholder={placeholderOf(preferences, PREFERENCES_LOAD)}
          extras={retryOf(preferences, PREFERENCES_LOAD.failed)}
          modelExtras={retryOf(models, "MODELS.NOT_LOADED")}
          onChoose={choose}
        />
      </>
    ),
    note: (
      <NewTaskNote
        notOffered={choice?.offered === false}
        tooLong={tooLong}
        firstName={repo?.firstName ?? null}
        localDraftName={localDraftOf(prompt, flows.flows)}
      />
    ),
  };
}
