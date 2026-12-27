import type { NewFlowLevel, Repo } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { useFlowExamples } from "~/api/flow-example.queries";
import { useCreateFlowFile } from "~/api/flow.mutations";
import { useFlowGroups } from "~/api/flow.queries";
import { useAskNewFlow } from "~/api/task.mutations";
import { AskClaudeButton } from "~/components/ask-claude-button";
import { Button } from "~/components/ui/button";
import { Card, CardTitle } from "~/components/ui/card";
import { Textarea } from "~/components/ui/textarea";
import { NewFlowExample } from "~/features/flows/components/new-flow-example";
import {
  NameField,
  type StartFrom,
  StartField,
} from "~/features/flows/components/new-flow-fields";
import { useOpenFlowConversation } from "~/features/flows/hooks/use-open-flow-conversation";
import { useConfirm } from "~/hooks/use-confirm";
import type { useInFlight } from "~/hooks/use-in-flight";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import { flowsOfPlace, newFlowNameProblem } from "~/lib/new-flow-name";
import { notifyFailure } from "~/lib/notify";

type Place = { level: NewFlowLevel; repo: Repo | null };

export type NewFlowDraft = {
  typed: string;
  wanted: StartFrom;
  picked: string | null;
  request: string;
};

export const EMPTY_DRAFT: NewFlowDraft = {
  typed: "",
  wanted: "empty",
  picked: null,
  request: "",
};

function startsOffered({
  canCopy,
  hasExample,
}: {
  canCopy: boolean;
  hasExample: boolean;
}): StartFrom[] {
  const starts: StartFrom[] = ["empty"];
  if (canCopy) starts.push("copy");
  if (hasExample) starts.push("example");
  return starts;
}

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
  draft,
  onDraft,
  children,
}: {
  place: Place;
  draft: NewFlowDraft;
  onDraft: (change: Partial<NewFlowDraft>) => void;
  children: ReactNode;
}) {
  const { level, repo } = place;
  const conversation = useOpenFlowConversation();
  const { blocked, lock } = conversation;
  const ask = useAskNewFlow();
  const { typed, wanted, picked, request } = draft;
  const { groups } = useFlowGroups();
  const here = flowsOfPlace(groups, { level, root: repo?.root ?? null });
  const examples = useFlowExamples(repo?.id ?? null);
  const offered = startsOffered({
    canCopy: here.length > 0,
    hasExample: repo !== null,
  });
  const start = offered.includes(wanted) ? wanted : "empty";
  const copied =
    start === "copy" && here.some(({ id }) => id === picked) ? picked : null;
  const problem = newFlowNameProblem(typed, here);
  const name = typed.trim() === "" || problem !== null ? null : typed.trim();
  const ready =
    start !== "example" &&
    name !== null &&
    request.trim() !== "" &&
    (start === "empty" || copied !== null) &&
    conversation.ready;

  const askClaude = (): void => {
    if (ready) {
      void conversation.open((ids) =>
        ask.mutateAsync({
          ...ids,
          repoId: repo?.id ?? null,
          level,
          name,
          from: copied,
          request: request.trim(),
        }),
      );
    }
  };
  useConfirm(askClaude, true);

  const fields = (
    <div className="flex flex-col gap-3">
      {children}
      {start !== "example" && (
        <NameField
          name={typed}
          problem={problem}
          onName={(next) => {
            onDraft({ typed: next });
          }}
        />
      )}
      <StartField
        start={start}
        offered={offered}
        onStart={(next) => {
          onDraft({ wanted: next });
        }}
        flows={here}
        from={copied}
        onFrom={(id) => {
          onDraft({ picked: id });
        }}
      />
    </div>
  );
  if (start === "example" && repo !== null) {
    return (
      <>
        {fields}
        {examples.map((example) => (
          <NewFlowExample key={example.name} example={example} repo={repo} />
        ))}
      </>
    );
  }
  return (
    <>
      {fields}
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
              onDraft({ request: event.target.value });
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
