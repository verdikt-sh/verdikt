import type {
  CreateSessionInput,
  Effort,
  Repo,
  SessionCreated,
} from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import {
  useAgent,
  useAgentLaunchBlock,
  useAgentModels,
} from "~/api/agent.queries";
import { useFlows } from "~/api/flow.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { useSkills } from "~/api/skill.queries";
import { AccountLabel } from "~/components/app-shell/account-label";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle, PageHeader } from "~/components/app-shell/page";
import { WorkTitle } from "~/components/work-title";
import { FlowVersion } from "~/features/new-task/components/flow-version";
import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { PreferenceMenus } from "~/features/new-task/components/preference-menus";
import { PromptBlock } from "~/features/new-task/components/prompt-block";
import { PromptStage } from "~/features/new-task/components/prompt-stage";
import { TooLongNote } from "~/features/new-task/components/session-note";
import { useFlowVersion } from "~/features/new-task/hooks/use-flow-version";
import { useSessionArrival } from "~/features/new-task/hooks/use-session-arrival";
import {
  placeholderOf,
  PREFERENCES_LOAD,
  retryOf,
  typedIn,
} from "~/features/new-task/lib/composer";
import {
  useSessionDraft,
  useSessionDraftActions,
} from "~/features/new-task/stores/session-drafts";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { pathOfFile } from "~/lib/dropped-file";
import type { Space } from "~/lib/in-space";
import { newSessionLabel } from "~/lib/new-session-label";
import { notify, notifySaveRefused } from "~/lib/notify";
import { isTooLong } from "~/lib/prompt-limit";
import { mayStartAFlow } from "~/lib/skill-tokens";

type SessionComposerProps = {
  taskId: string;
  space: Space;
  title: string;
  standalone: boolean;
  repo: Pick<Repo, "id"> | null;
  flowTaskId: string | null;
  newWorktree: boolean;
  repositoryMenu?: React.ReactNode;
  onRepositoryMissing?: (() => void) | null;
  note: React.ReactNode;
  send: (session: CreateSessionInput) => Promise<SessionCreated>;
};

const PROMPT_PLACEHOLDER = "What should this session do?";

export function SessionComposer({
  taskId,
  space,
  title,
  standalone,
  repo,
  flowTaskId,
  newWorktree,
  repositoryMenu,
  onRepositoryMissing = null,
  note,
  send,
}: SessionComposerProps) {
  const navigate = useNavigate();
  const { arrive, dialog } = useSessionArrival();
  const preferences = usePreferences();
  const agent = useAgent();
  const models = useAgentModels();
  const choose = useSavePreference(notifySaveRefused);
  const prompt = useSessionDraft(taskId);
  const draft = useSessionDraftActions();
  const start = { startRef: null, taskId: flowTaskId };
  const skills = useSkills(repo?.id ?? null, start);
  const flows = useFlows(repo?.id ?? null, start);
  const version = useFlowVersion(prompt, { flows: flows.flows, start });
  const tooLong = isTooLong(prompt);
  const [effort, setEffort] = useState<Effort | null>(null);
  const choice = startChoiceOf(
    withEffort(preferences.data, effort),
    models.data,
  );
  const agentBlock = useAgentLaunchBlock();
  const agentMissing = mayStartAFlow(prompt, flows) ? null : agentBlock;
  const canCreate =
    prompt.trim() !== "" &&
    !tooLong &&
    agentMissing === null &&
    choice?.offered === true;

  const create = (): void => {
    if (!canCreate) {
      return;
    }
    const sessionId = createUuidV7();
    draft.clear(taskId);
    const started = {
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    };
    arrive({
      space,
      at: { taskId, sessionId },
      flowWaitsOn: "this-page",
      asks:
        repo !== null && (newWorktree || mayStartAFlow(prompt, flows))
          ? {
              repoId: repo.id,
              prompt,
              inputs: null,
              from: version.from,
              ...start,
              ...started,
            }
          : null,
      send: async (answers) =>
        send({
          id: sessionId,
          taskId,
          prompt,
          from: version.from,
          ...answers,
          ...started,
        }),
      refused: {
        code: "SESSION.NOT_CREATED",
        restore: () => {
          draft.restore(taskId, prompt);
        },
        back: () =>
          navigate({
            to: "/tasks/$taskId/new-session",
            params: { taskId },
            replace: true,
          }),
      },
    });
  };
  const launch = onRepositoryMissing ?? create;
  const canLaunch = onRepositoryMissing !== null || canCreate;

  useConfirm(launch, canLaunch);
  useClose((event) => {
    if (!typedIn(event)) {
      void navigate({ to: "/tasks/$taskId", params: { taskId } });
    }
  });

  return (
    <>
      <HeaderPortal slot="title">
        <span className="flex min-w-0 items-center gap-1.5">
          <WorkTitle taskId={taskId} title={title} tone="muted" />
          <span
            aria-hidden="true"
            className="shrink-0 text-intro-muted text-muted-foreground/50"
          >
            /
          </span>
          <HeaderTitle tone="current">
            {newSessionLabel(standalone)}
          </HeaderTitle>
        </span>
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <AccountLabel space={space} />
      </HeaderPortal>
      <PromptStage
        header={
          <PageHeader
            scale="prompt"
            title={newSessionLabel(standalone)}
            description={
              <>
                in <span className="text-foreground">{title}</span>
              </>
            }
          />
        }
      >
        <PromptBlock
          prompt={prompt}
          onPromptChange={(text) => {
            draft.change(taskId, text);
          }}
          placeholder={PROMPT_PLACEHOLDER}
          skills={skills.skills}
          flows={flows.flows}
          onSkillListOpen={() => {
            skills.reread();
            flows.reread();
          }}
          pathOfFile={pathOfFile}
          onNoPath={() => {
            notify("DROP.NO_PATH");
          }}
          canLaunch={canLaunch}
          onLaunch={launch}
          menus={
            <>
              {repositoryMenu}
              <PreferenceMenus
                agent={agent}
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
          }
        />
        <FlowVersion version={version} />
        {agentMissing !== null ? (
          <p role="alert" className="text-note-muted">
            {agentMissing}
          </p>
        ) : choice?.offered === false ? (
          <ModelNotOffered />
        ) : tooLong ? (
          <TooLongNote />
        ) : (
          note
        )}
        {dialog}
      </PromptStage>
    </>
  );
}
