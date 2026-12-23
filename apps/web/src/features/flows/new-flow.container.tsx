import type { FlowSummary, NewFlowLevel, Repo } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { useCreateFlowFile } from "~/api/flow.mutations";
import { useFlowGroups, useFlows } from "~/api/flow.queries";
import { usePreferences } from "~/api/preference.queries";
import { useAskNewFlow } from "~/api/task.mutations";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { Card, CardTitle } from "~/components/ui/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "~/components/ui/input-group";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import { FlowsBreadcrumb } from "~/features/flows/components/flows-breadcrumb";
import { useChosenRepo } from "~/hooks/use-chosen-repo";
import { useInFlight } from "~/hooks/use-in-flight";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import { startChoiceOf } from "~/lib/choices";
import { MESSAGES } from "~/lib/messages";
import {
  newFlowNameProblem,
  type NewFlowNameProblem,
} from "~/lib/new-flow-name";
import { notifyFailure } from "~/lib/notify";

type StartFrom = "empty" | "copy";

const PLACES: readonly {
  level: NewFlowLevel;
  label: string;
  folder: string;
}[] = [
  { level: "project", label: "This repository", folder: ".verdikt/flows/" },
  { level: "personal", label: "Personal", folder: "~/.verdikt/flows/" },
];

const STARTS: readonly { start: StartFrom; label: string }[] = [
  { start: "empty", label: "Empty" },
  { start: "copy", label: "Copy of a flow" },
];

function Row({
  label,
  labelId,
  children,
}: {
  label: string;
  labelId: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-4">
      <span id={labelId} className="text-note-muted">
        {label}
      </span>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
    </div>
  );
}

function nameProblemText(problem: NewFlowNameProblem): string {
  const { text, detail } = MESSAGES[problem];
  return `${text}. ${detail}`;
}

function CopyPicker({
  flows,
  from,
  onFrom,
}: {
  flows: readonly FlowSummary[];
  from: string | null;
  onFrom: (id: string) => void;
}) {
  if (flows.length === 0) {
    return <span className="text-note-muted">No flow to copy here.</span>;
  }
  return (
    <Select value={from ?? ""} onValueChange={onFrom}>
      <SelectTrigger aria-label="Flow to copy" size="sm">
        <SelectValue placeholder="Pick a flow" />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {flows.map((flow) => (
          <SelectItem key={flow.id} value={flow.id}>
            {flow.token}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RepositoryPicker({
  repos,
  repo,
  onRepo,
}: {
  repos: readonly Repo[];
  repo: Repo;
  onRepo: (id: string) => void;
}) {
  return (
    <Select value={repo.id} onValueChange={onRepo}>
      <SelectTrigger aria-label="Repository" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {repos.map(({ id, name }) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function whereWritten(level: NewFlowLevel, repoName: string): string {
  return level === "personal"
    ? `Claude writes the flow and its scripts in ~/.verdikt/flows/, for all your repositories, from a session in your checkout of ${repoName}. Then Verdikt checks the file. Nothing is pushed.`
    : `Claude writes the flow and its scripts in your checkout of ${repoName}, on the branch it is on. Then Verdikt checks the file. Nothing is pushed.`;
}

function NewFlowForm({
  repos,
  initialRepo,
}: {
  repos: readonly Repo[];
  initialRepo: Repo;
}) {
  const [repoId, setRepoId] = useState(initialRepo.id);
  const repo = repos.find(({ id }) => id === repoId) ?? initialRepo;
  const { flows } = useFlows(repo.id);
  const navigate = useNavigate();
  const preferences = usePreferences();
  const models = useClaudeModels();
  const editor = useDefaultEditorName();
  const ask = useAskNewFlow();
  const createFile = useCreateFlowFile();
  const { inFlight, begin, end } = useInFlight();
  const [name, setName] = useState("");
  const [level, setLevel] = useState<NewFlowLevel>("project");
  const [start, setStart] = useState<StartFrom>("empty");
  const [from, setFrom] = useState<string | null>(null);
  const [request, setRequest] = useState("");
  const ids = {
    name: useId(),
    place: useId(),
    start: useId(),
    repo: useId(),
    problem: useId(),
  };
  const choice = startChoiceOf(preferences.data, models.data);
  const { groups } = useFlowGroups();
  const problem = newFlowNameProblem({ name, level, root: repo.root, groups });
  const named = name.trim() !== "" && problem === null;
  const copied =
    start === "copy" && flows.some(({ id }) => id === from) ? from : null;
  const asking =
    named &&
    request.trim() !== "" &&
    (start === "empty" || copied !== null) &&
    choice?.offered === true &&
    !inFlight;

  const askClaude = (): void => {
    if (!asking || !begin()) {
      return;
    }
    ask.mutate(
      {
        id: createUuidV7(),
        orgId: preferences.data?.currentOrganisation ?? null,
        repoId: repo.id,
        level,
        name: name.trim(),
        from: copied,
        request: request.trim(),
        session: {
          id: createUuidV7(),
          model: choice.model,
          effort: choice.effort,
          permissionMode: choice.permissionMode,
          fastMode: choice.fastMode,
        },
      },
      {
        onSuccess: ({ flowId }) => {
          void navigate({ to: "/flows/new/$flowId", params: { flowId } });
        },
        onError: (error) => {
          end();
          notifyFailure(error, "TASK.NOT_CREATED");
        },
      },
    );
  };

  const openEmpty = (): void => {
    if (!named || editor === undefined || !begin()) {
      return;
    }
    createFile.mutate(
      { repoId: repo.id, level, name: name.trim() },
      {
        onSuccess: ({ id }) => {
          void navigate({ to: "/flows/new/$flowId", params: { flowId: id } });
        },
        onError: (error) => {
          end();
          notifyFailure(error, {
            code: "UNEXPECTED",
            values: { name: editor },
          });
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Row label="Name" labelId={ids.name}>
          <InputGroup className="w-64">
            <InputGroupAddon>
              <InputGroupText>/</InputGroupText>
            </InputGroupAddon>
            <InputGroupInput
              aria-labelledby={ids.name}
              aria-invalid={problem !== null || undefined}
              aria-describedby={problem === null ? undefined : ids.problem}
              placeholder="release-notes"
              value={name}
              maxLength={64}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </InputGroup>
        </Row>
        {problem !== null && (
          <div className="pl-28">
            <ErrorLine id={ids.problem} text={nameProblemText(problem)} />
          </div>
        )}
        <Row label="Saved in" labelId={ids.place}>
          <SegmentedControl size="label" aria-labelledby={ids.place}>
            {PLACES.map((place) => (
              <SegmentedControlItem
                key={place.level}
                size="label"
                aria-current={place.level === level ? "page" : undefined}
                onClick={() => {
                  setLevel(place.level);
                }}
              >
                {place.label}
                <span className="ml-1.5 text-detail-muted">{place.folder}</span>
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </Row>
        {repos.length > 1 && (
          <Row label="Repository" labelId={ids.repo}>
            <RepositoryPicker repos={repos} repo={repo} onRepo={setRepoId} />
          </Row>
        )}
        <Row label="Start from" labelId={ids.start}>
          <SegmentedControl size="label" aria-labelledby={ids.start}>
            {STARTS.map((each) => (
              <SegmentedControlItem
                key={each.start}
                size="label"
                aria-current={each.start === start ? "page" : undefined}
                onClick={() => {
                  setStart(each.start);
                }}
              >
                {each.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          {start === "copy" && (
            <CopyPicker flows={flows} from={copied} onFrom={setFrom} />
          )}
        </Row>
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-note-muted">{whereWritten(level, repo.name)}</p>
            <Button type="submit" size="sm" disabled={!asking}>
              Ask Claude
            </Button>
          </div>
        </form>
      </Card>
      {editor !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-note-muted">Or write it yourself:</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!named || inFlight}
            onClick={openEmpty}
          >
            <SquareArrowOutUpRight
              aria-hidden="true"
              data-icon="inline-start"
            />
            Open an empty file in {editor}
          </Button>
        </div>
      )}
    </div>
  );
}

function NewFlowBody() {
  const { repos, repo } = useChosenRepo();
  if (repos.isPending) {
    return <LoadingIndicator />;
  }
  if (repo === null) {
    return (
      <p className="text-note-muted">
        Add a repository first: a new flow is written in a checkout.
      </p>
    );
  }
  return <NewFlowForm repos={repos.data?.repos ?? [repo]} initialRepo={repo} />;
}

export function NewFlowContainer() {
  return (
    <main
      aria-label="New flow"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <FlowsBreadcrumb name="New flow" />
      </HeaderPortal>
      <div className="mx-auto flex w-full max-w-156 flex-col gap-6 px-6 pt-10 pb-16">
        <PageHeader
          scale="view"
          title="New flow"
          description="Say what the flow should do. Claude writes the file, then you open it like any other flow."
        />
        <NewFlowBody />
      </div>
    </main>
  );
}
