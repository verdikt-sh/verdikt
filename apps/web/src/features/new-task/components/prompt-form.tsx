import { useEffect, useId, useRef, useState } from "react";

import { useAgentsNamed } from "~/api/agent.queries";
import { AgentMenus } from "~/components/agent-menus/agent-menus";
import { DraftLabels } from "~/components/app-shell/draft-labels";
import { ErrorLine } from "~/components/error-line";
import { PromptField } from "~/components/flow-fields/prompt-field";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { PaneHeader } from "~/features/new-task/components/flow-pane-header";
import { FlowVersion } from "~/features/new-task/components/flow-version";
import { LaunchAccount } from "~/features/new-task/components/launch-account";
import {
  type BackToList,
  FillHeader,
} from "~/features/new-task/components/launch-breadcrumb";
import { LaunchPane } from "~/features/new-task/components/launch-frame";
import { LaunchScriptRow } from "~/features/new-task/components/launch-script-row";
import { NewTaskNote } from "~/features/new-task/components/new-task-note";
import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import {
  type ChosenEffort,
  useAgentChoice,
} from "~/features/new-task/hooks/use-agent-choice";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useFlowVersion } from "~/features/new-task/hooks/use-flow-version";
import { usePromptSkills } from "~/features/new-task/hooks/use-prompt-skills";
import { useStartBranch } from "~/features/new-task/hooks/use-start-branch";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { PROMPT_PLACEHOLDER } from "~/features/new-task/lib/composer";
import { branchGoneOf } from "~/features/new-task/lib/start-branch-problem";
import { useDraft, useDraftActions } from "~/features/new-task/stores/draft";
import { useConfirm } from "~/hooks/use-confirm";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNewTaskLabels } from "~/hooks/use-new-task-labels";
import { pathOfFile } from "~/lib/dropped-file";
import { MESSAGES } from "~/lib/messages";
import { newTaskOf } from "~/lib/new-task";
import { NO_FLOW, NO_FLOW_NAME, PLAIN_SESSION } from "~/lib/new-task-search";
import { notify } from "~/lib/notify";
import { isTooLong } from "~/lib/prompt-limit";
import { flowNamedIn, localDraftOf, flowStartOf } from "~/lib/skill-tokens";
import { startAskOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

type PromptFormProps = {
  back: BackToList;
  chosenEffort: ChosenEffort;
  starting: boolean;
  onLaunch: (start: NewTask, agents: readonly string[]) => void;
};

export function PromptForm({
  back,
  chosenEffort,
  starting,
  onLaunch,
}: PromptFormProps) {
  const space = useShownSpace().current;
  const prompt = useDraft(space);
  const draft = useDraftActions();
  const changePrompt = (text: string): void => {
    draft.change(space, text);
  };
  const labels = useNewTaskLabels(NO_FLOW);
  const field = useRef<HTMLTextAreaElement>(null);
  const errorId = useId();
  const [tried, setTried] = useState(false);
  const missing = tried && prompt.trim() === "";
  const { repos, preferences, lastRepo, repo, flows } = useTaskRepo();
  const start = startAskOf(repo);
  const startBranch = useStartBranch(repo);
  const gone = branchGoneOf(repo, flows);
  const { skills, calling, chosen } = usePromptSkills(
    useAgentChoice(chosenEffort, {
      needs: "sessions",
      flowStart: flowStartOf(prompt, flows),
    }),
    { repoId: repo?.id ?? null, start, prompt, onPrompt: changePrompt },
  );
  const agentsNamed = useAgentsNamed();
  const { choice, problem } = chosen;
  const chooseRepo = useChooseRepo();
  const addRepository = useConnectRepo(({ id }) => {
    chooseRepo(id);
  });
  const version = useFlowVersion(prompt, { flows: flows.flows, start });
  const agents = agentsNamed(version.flow?.agents ?? [chosen.id]);
  const localDraft = localDraftOf(prompt, flows.flows);
  const onCheckout = flowNamedIn(prompt, flows.flows)?.onCheckout ?? false;
  const tooLong = isTooLong(prompt);
  useEffect(() => {
    field.current?.focus();
  }, []);

  const launch = (): void => {
    if (
      prompt.trim() === "" ||
      tooLong ||
      repo === null ||
      gone !== null ||
      problem !== null ||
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
          labels: [...labels],
        },
        {
          repo,
          choice,
          orgId: preferences.data?.currentOrganisation ?? null,
          agent: chosen.id,
        },
      ),
      agents,
    );
  };
  useConfirm(launch, true);

  return (
    <>
      <LaunchAccount agents={agents} />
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
                prompt.trim() === "" || gone !== null || problem !== null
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
          <div className="min-h-22 flex-1">
            <PromptField
              ref={field}
              size="fill"
              aria-label="Prompt"
              aria-invalid={missing || undefined}
              aria-describedby={missing ? errorId : undefined}
              value={prompt}
              onChange={changePrompt}
              skills={skills.skills}
              flows={flows.flows}
              calling={calling}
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
          <div className="px-4 pb-3">
            <DraftLabels draft={NO_FLOW} />
          </div>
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
            problem={problem}
            flowNote={chosen.flowNote}
            notOffered={choice?.offered === false}
            tooLong={tooLong}
            onCheckout={onCheckout}
            localDraftName={localDraft}
          />
        }
      >
        <div className="flex flex-col divide-y px-4 py-1">
          <AgentMenus layout="rows" chosen={chosen} />
          <LaunchScriptRow
            start={startBranch}
            onCheckout={onCheckout}
            empty={prompt.trim() === ""}
            onWrite={changePrompt}
            field={field}
          />
        </div>
      </LaunchPane>
    </>
  );
}
