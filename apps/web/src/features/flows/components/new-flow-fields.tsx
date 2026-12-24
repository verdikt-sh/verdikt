import type { FlowSummary, NewFlowLevel, Repo } from "@repo/sdk";
import { type ReactNode, useId } from "react";

import { ErrorLine } from "~/components/error-line";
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
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import { MESSAGES } from "~/lib/messages";
import type { NewFlowNameProblem } from "~/lib/new-flow-name";

const ADD_REPOSITORY = "add-repository";

export type StartFrom = "empty" | "copy";

const PLACES: readonly {
  level: NewFlowLevel;
  label: string;
  folder: string;
}[] = [
  { level: "project", label: "A repository", folder: ".verdikt/flows/" },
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
      <div className="@container flex min-w-0 flex-wrap items-center gap-2">
        {children}
      </div>
    </div>
  );
}

export function PlaceField({
  level,
  onLevel,
}: {
  level: NewFlowLevel;
  onLevel: (level: NewFlowLevel) => void;
}) {
  const id = useId();
  return (
    <Row label="Saved in" labelId={id}>
      <SegmentedControl size="label" aria-labelledby={id}>
        {PLACES.map((place) => (
          <SegmentedControlItem
            key={place.level}
            type="button"
            size="label"
            aria-current={place.level === level ? "page" : undefined}
            onClick={() => {
              onLevel(place.level);
            }}
          >
            {place.label}
            <span className="ml-1.5 hidden text-detail-muted @xs:inline">
              {place.folder}
            </span>
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </Row>
  );
}

export function RepositoryField({
  repos,
  repo,
  onRepo,
}: {
  repos: readonly Repo[];
  repo: Repo;
  onRepo: (id: string) => void;
}) {
  const connect = useConnectRepo(({ id }) => {
    onRepo(id);
  });
  return (
    <Row label="Repository" labelId={useId()}>
      <Select
        value={repo.id}
        onValueChange={(value) => {
          if (value === ADD_REPOSITORY) {
            connect();
          } else {
            onRepo(value);
          }
        }}
      >
        <SelectTrigger aria-label="Repository" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {repos.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={ADD_REPOSITORY}>Add repository…</SelectItem>
        </SelectContent>
      </Select>
    </Row>
  );
}

function nameProblemText(problem: NewFlowNameProblem): string {
  const { text, detail } = MESSAGES[problem];
  return `${text}. ${detail}`;
}

export function NameField({
  name,
  problem,
  onName,
}: {
  name: string;
  problem: NewFlowNameProblem | null;
  onName: (name: string) => void;
}) {
  const id = useId();
  const problemId = useId();
  return (
    <>
      <Row label="Name" labelId={id}>
        <InputGroup className="w-64">
          <InputGroupAddon>
            <InputGroupText>/</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            aria-labelledby={id}
            aria-invalid={problem !== null || undefined}
            aria-describedby={problem === null ? undefined : problemId}
            placeholder="release-notes"
            value={name}
            maxLength={64}
            onChange={(event) => {
              onName(event.target.value);
            }}
          />
        </InputGroup>
      </Row>
      {problem !== null && (
        <div className="pl-28">
          <ErrorLine id={problemId} text={nameProblemText(problem)} />
        </div>
      )}
    </>
  );
}

function CopyPicker({
  flows,
  from,
  onFrom,
}: {
  flows: readonly Pick<FlowSummary, "id" | "token">[];
  from: string | null;
  onFrom: (id: string) => void;
}) {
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

export function StartField({
  start,
  onStart,
  flows,
  from,
  onFrom,
}: {
  start: StartFrom;
  onStart: (start: StartFrom) => void;
  flows: readonly Pick<FlowSummary, "id" | "token">[];
  from: string | null;
  onFrom: (id: string) => void;
}) {
  const id = useId();
  const offered = STARTS.filter(
    (each) => each.start === "empty" || flows.length > 0,
  );
  return (
    <Row label="Start from" labelId={id}>
      <SegmentedControl size="label" aria-labelledby={id}>
        {offered.map((each) => (
          <SegmentedControlItem
            key={each.start}
            type="button"
            size="label"
            aria-current={each.start === start ? "page" : undefined}
            onClick={() => {
              onStart(each.start);
            }}
          >
            {each.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {start === "copy" && (
        <CopyPicker flows={flows} from={from} onFrom={onFrom} />
      )}
    </Row>
  );
}
