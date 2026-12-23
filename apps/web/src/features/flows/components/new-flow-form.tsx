import type { NewFlowLevel, Repo } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
  useAgentLaunchBlock,
  useClaudeModels,
} from "~/api/claude-code.queries";
import { useCreateFlowFile } from "~/api/flow.mutations";
import { useFlowGroups } from "~/api/flow.queries";
import { usePreferences } from "~/api/preference.queries";
import { useAskNewFlow } from "~/api/task.mutations";
import { Button } from "~/components/ui/button";
import { Card, CardTitle } from "~/components/ui/card";
import { Textarea } from "~/components/ui/textarea";
import { AskClaudeButton } from "~/features/flows/components/ask-claude-button";
import {
  NameField,
  type StartFrom,
  StartField,
} from "~/features/flows/components/new-flow-fields";
import { useConfirmOverMenus } from "~/hooks/use-confirm";
import { useInFlight } from "~/hooks/use-in-flight";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import { startChoiceOf } from "~/lib/choices";
import { flowsOfPlace, newFlowNameProblem } from "~/lib/new-flow-name";
import { notifyFailure } from "~/lib/notify";

type Place = { level: NewFlowLevel; repo: Repo | null };

function whereWritten(repo: Repo | null): string {
  return repo === null
    ? "Claude writes the flow and its scripts in ~/.verdikt/flows/, so you have it in all your repositories. Then Verdikt checks the file. Nothing is pushed."
    : `Claude writes the flow and its scripts in your checkout of ${repo.name}, on the branch it is on. Then Verdikt checks the file. Nothing is pushed.`;
}

function WriteItYourself({
  place: { level, repo },
  name,
  lock: { inFlight, begin, end },
}: {
  place: Place;
  name: string | null;
  lock: ReturnType<typeof useInFlight>;
}) {
  const navigate = useNavigate();
  const editor = useDefaultEditorName();
  const createFile = useCreateFlowFile();
  if (editor === undefined) {
    return null;
  }
  const openEmpty = (): void => {
    if (name === null || !begin()) {
      return;
    }
    createFile.mutate(
      { repoId: repo?.id ?? null, level, name },
      {
        onSuccess: ({ id }) => {
          void navigate({ to: "/flows/$flowId", params: { flowId: id } });
        },
        onError: (error) => {
          notifyFailure(error, {
            code: "UNEXPECTED",
            values: { name: editor },
          });
        },
        onSettled: end,
      },
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-note-muted">Or write it yourself:</span>
      <Button
        variant="outline"
        size="sm"
        disabled={name === null || inFlight}
        onClick={openEmpty}
      >
        <SquareArrowOutUpRight aria-hidden="true" data-icon="inline-start" />
        Open an empty file in {editor}
      </Button>
    </div>
  );
}

export function NewFlowForm({
  place,
  children,
}: {
  place: Place;
  children: ReactNode;
}) {
  const { level, repo } = place;
  const navigate = useNavigate();
  const preferences = usePreferences();
  const models = useClaudeModels();
  const blocked = useAgentLaunchBlock();
  const ask = useAskNewFlow();
  const lock = useInFlight();
  const [typed, setTyped] = useState("");
  const [wanted, setWanted] = useState<StartFrom>("empty");
  const [picked, setPicked] = useState<string | null>(null);
  const [request, setRequest] = useState("");
  const { groups } = useFlowGroups();
  const here = flowsOfPlace(groups, { level, root: repo?.root ?? null });
  const start = here.length === 0 ? "empty" : wanted;
  const copied =
    start === "copy" && here.some(({ id }) => id === picked) ? picked : null;
  const problem = newFlowNameProblem(typed, here);
  const name = typed.trim() === "" || problem !== null ? null : typed.trim();
  const choice = startChoiceOf(preferences.data, models.data);
  const ready =
    name !== null &&
    request.trim() !== "" &&
    (start === "empty" || copied !== null) &&
    choice?.offered === true &&
    blocked === null &&
    !lock.inFlight;

  const askClaude = (): void => {
    if (!ready || !lock.begin()) {
      return;
    }
    const id = createUuidV7();
    const session = {
      id: createUuidV7(),
      model: choice.model,
      effort: choice.effort,
      permissionMode: choice.permissionMode,
      fastMode: choice.fastMode,
    };
    ask.mutate(
      {
        id,
        repoId: repo?.id ?? null,
        level,
        name,
        from: copied,
        request: request.trim(),
        session,
      },
      {
        onSuccess: ({ flowId }) => {
          void navigate({
            to: "/flows/$flowId/edit",
            params: { flowId },
            search: { conversation: id },
          });
        },
        onError: (error) => {
          notifyFailure(error, "TASK.NOT_CREATED");
        },
        onSettled: lock.end,
      },
    );
  };
  useConfirmOverMenus(askClaude);

  return (
    <>
      <div className="flex flex-col gap-3">
        {children}
        <NameField name={typed} problem={problem} onName={setTyped} />
        <StartField
          start={start}
          onStart={setWanted}
          flows={here}
          from={copied}
          onFrom={setPicked}
        />
      </div>
      <Card edge="border" size="sm">
        <form
          aria-label="Describe this flow"
          className="flex flex-col gap-3 px-3"
          onSubmit={(event) => {
            event.preventDefault();
            askClaude();
          }}
        >
          <CardTitle>Describe this flow</CardTitle>
          <Textarea
            aria-label="What the flow should do"
            text="body"
            placeholder="e.g. list the PRs merged since the last tag, draft release notes, ask me to approve them, then publish the GitHub release."
            value={request}
            onChange={(event) => {
              setRequest(event.target.value);
            }}
          />
          <p className="text-note-muted">{whereWritten(repo)}</p>
          <div>
            <AskClaudeButton ready={ready} blocked={blocked} />
          </div>
        </form>
      </Card>
      <WriteItYourself place={place} name={name} lock={lock} />
    </>
  );
}
