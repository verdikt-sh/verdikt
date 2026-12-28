import type { Effort } from "@repo/sdk";
import { useEffect, useId, useRef, useState } from "react";

import {
  useAgent,
  useAgentLaunchBlock,
  useAgentModels,
} from "~/api/agent.queries";
import { useSavePreference } from "~/api/preference.mutations";
import { useSkills } from "~/api/skill.queries";
import { ErrorLine } from "~/components/error-line";
import { PromptField } from "~/components/flow-fields/prompt-field";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { PaneHeader } from "~/features/new-task/components/flow-pane-header";
import { FlowVersion } from "~/features/new-task/components/flow-version";
import {
  type BackToList,
  FillHeader,
} from "~/features/new-task/components/launch-breadcrumb";
import { LaunchPane } from "~/features/new-task/components/launch-frame";
import { LaunchScriptRow } from "~/features/new-task/components/launch-script-row";
import { NewTaskNote } from "~/features/new-task/components/new-task-note";
import { PreferenceMenus } from "~/features/new-task/components/preference-menus";
import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useFlowVersion } from "~/features/new-task/hooks/use-flow-version";
import { useStartBranch } from "~/features/new-task/hooks/use-start-branch";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import {
  placeholderOf,
  PREFERENCES_LOAD,
  PROMPT_PLACEHOLDER,
  retryOf,
} from "~/features/new-task/lib/composer";
import { branchGoneOf } from "~/features/new-task/lib/start-branch-problem";
import { useDraft, useDraftActions } from "~/features/new-task/stores/draft";
import { useConfirm } from "~/hooks/use-confirm";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import { startChoiceOf, withEffort } from "~/lib/choices";
import { pathOfFile } from "~/lib/dropped-file";
import { MESSAGES } from "~/lib/messages";
import { newTaskOf } from "~/lib/new-task";
import { NO_FLOW_NAME, PLAIN_SESSION } from "~/lib/new-task-search";
import { notify, notifySaveRefused } from "~/lib/notify";
import { isTooLong } from "~/lib/prompt-limit";
import { flowNamedIn, localDraftOf, mayStartAFlow } from "~/lib/skill-tokens";
import { startAskOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

export type ChosenEffort = {
  effort: Effort | null;
  onEffort: (effort: Effort) => void;
};

type PromptFormProps = {
  back: BackToList;
  chosenEffort: ChosenEffort;
  starting: boolean;
  onLaunch: (start: NewTask) => void;
};

export function PromptForm({
  back,
  chosenEffort: { effort, onEffort },
  starting,
  onLaunch,
}: PromptFormProps) {
  const prompt = useDraft();
  const draft = useDraftActions();
  const field = useRef<HTMLTextAreaElement>(null);
  const errorId = useId();
  const [tried, setTried] = useState(false);
  const missing = tried && prompt.trim() === "";
  const { repos, preferences, lastRepo, repo, flows } = useTaskRepo();
  const start = startAskOf(repo);
  const startBranch = useStartBranch(repo);
  const gone = branchGoneOf(repo, flows);
  const agent = useAgent();
  const models = useAgentModels();
  const agentBlock = useAgentLaunchBlock();
  const agentMissing = mayStartAFlow(prompt, flows) ? null : agentBlock;
  const chooseRepo = useChooseRepo();
  const addRepository = useConnectRepo(({ id }) => {
    chooseRepo(id);
  });
  const choose = useSavePreference(notifySaveRefused);
  const skills = useSkills(repo?.id ?? null, start);
  const version = useFlowVersion(prompt, { flows: flows.flows, start });
  const localDraft = localDraftOf(prompt, flows.flows);
  const onCheckout = flowNamedIn(prompt, flows.flows)?.onCheckout ?? false;
  const tooLong = isTooLong(prompt);
  const choice = startChoiceOf(
    withEffort(preferences.data, effort),
    models.data,
  );
  useEffect(() => {
    field.current?.focus();
  }, []);

  const launch = (): void => {
    if (
      prompt.trim() === "" ||
      tooLong ||
      repo === null ||
      gone !== null ||
      agentMissing !== null ||
      choice?.offered !== true
    ) {
      setTried(true);
      field.current?.focus();
      return;
    }
    setTried(false);
    onLaunch(
      newTaskOf(
        {
          prompt,
          inputs: null,
          from: version.from,
          flow: version.flow,
        },
        { repo, choice, orgId: preferences.data?.currentOrganisation ?? null },
      ),
    );
  };
  useConfirm(launch, true);

  return (
    <>
      <LaunchPane
        label="Your prompt"
        header={<FillHeader title="Your prompt" back={back} />}
        footer={
          <>
            <div className="-ml-2 min-w-0">
              <RepositoryMenu
                repos={repos}
                lastRepo={lastRepo}
                chosen={repo?.id ?? null}
                onChoose={chooseRepo}
                onAdd={addRepository}
                start={startBranch}
              />
            </div>
            <Button
              size="sm"
              aria-busy={starting ? true : undefined}
              disabled={
                prompt.trim() === "" || gone !== null || agentMissing !== null
              }
              onClick={launch}
            >
              Launch
              <ShortcutHint
                id="confirm"
                tone="on-primary"
                className="ml-0.5 hidden @2xl/launch:inline-flex"
              />
            </Button>
          </>
        }
      >
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1">
            <PromptField
              ref={field}
              size="fill"
              aria-label="Prompt"
              aria-invalid={missing || undefined}
              aria-describedby={missing ? errorId : undefined}
              value={prompt}
              onChange={draft.change}
              skills={skills.skills}
              flows={flows.flows}
              onListOpen={() => {
                skills.reread();
                flows.reread();
              }}
              pathOfFile={pathOfFile}
              onNoPath={() => {
                notify("DROP.NO_PATH");
              }}
              placeholder={PROMPT_PLACEHOLDER}
            />
          </div>
          {localDraft === null && (
            <div className="px-4 pb-3 empty:hidden">
              <FlowVersion version={version} />
            </div>
          )}
          {gone !== null && (
            <div className="px-4 pb-3">
              <ErrorLine id="start-branch-gone" text={gone} />
            </div>
          )}
          {missing && (
            <div className="px-4 pb-3">
              <ErrorLine
                id={errorId}
                text={MESSAGES["FLOW_FORM.PROMPT_MISSING"].text}
              />
            </div>
          )}
        </div>
      </LaunchPane>
      <LaunchPane
        label="Settings of the session"
        header={
          <PaneHeader description={PLAIN_SESSION}>
            <p className="text-section-title">{NO_FLOW_NAME}</p>
          </PaneHeader>
        }
        footer={
          <NewTaskNote
            agentMissing={agentMissing}
            notOffered={choice?.offered === false}
            tooLong={tooLong}
            onCheckout={onCheckout}
            localDraftName={localDraft}
          />
        }
      >
        <div className="flex flex-col divide-y px-4 py-1">
          <PreferenceMenus
            agent={agent}
            layout="rows"
            preferences={preferences.data ?? null}
            effort={effort}
            onEffort={onEffort}
            models={models.data?.models}
            placeholder={placeholderOf(preferences, PREFERENCES_LOAD)}
            extras={retryOf(preferences, PREFERENCES_LOAD.failed)}
            modelExtras={retryOf(models, "MODELS.NOT_LOADED")}
            onChoose={choose}
          />
          <LaunchScriptRow
            start={startBranch}
            onCheckout={onCheckout}
            empty={prompt.trim() === ""}
            onWrite={draft.change}
            field={field}
          />
        </div>
      </LaunchPane>
    </>
  );
}
