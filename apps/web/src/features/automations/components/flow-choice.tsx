import type { FlowEntry, FlowGroup, Repo } from "@repo/sdk";
import { useId } from "react";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { flowFaultOf } from "~/features/automations/lib/flow-fault";

type FlowChoiceProps = {
  id: string;
  groups: readonly FlowGroup[];
  flow: FlowEntry | null;
  gone: string | null;
  error: string | null;
  where: string | null;
  onChoose: (flowId: string) => void;
};

type RepositoryChoiceProps = {
  id: string;
  repos: readonly Repo[];
  repo: Repo | null;
  error: string | null;
  where: string | null;
  onChoose: (repoId: string) => void;
};

function whyNot(flow: FlowEntry): string | null {
  switch (flowFaultOf(flow)) {
    case "on-checkout":
      return "runs in your checkout";
    case "broken":
    case "missing":
      return "cannot run";
    case null:
      return null;
  }
}

function FlowOption({ flow }: { flow: FlowEntry }) {
  const reason = whyNot(flow);
  return (
    <SelectItem value={flow.id} disabled={reason !== null}>
      <span className="font-mono text-row">{flow.token}</span>
      {reason !== null && (
        <span className="ml-2 text-note-muted">{reason}</span>
      )}
    </SelectItem>
  );
}

export function FlowChoice({
  id,
  groups,
  flow,
  gone,
  error,
  where,
  onChoose,
}: FlowChoiceProps) {
  const own = useId();
  const described = `${own}-about`;
  return (
    <Field data-invalid={error === null ? undefined : true}>
      <FieldLabel htmlFor={id}>Flow</FieldLabel>
      <Select value={flow?.id ?? ""} onValueChange={onChoose}>
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={error === null ? undefined : true}
          aria-describedby={described}
        >
          <SelectValue
            placeholder={
              gone === null ? (
                "Choose a flow"
              ) : (
                <span className="font-mono text-row">{gone}</span>
              )
            }
          />
        </SelectTrigger>
        <SelectContent position="popper">
          {groups.map((group) => (
            <SelectGroup key={`${group.kind}:${group.repoPath ?? ""}`}>
              <SelectLabel>{group.label}</SelectLabel>
              {group.flows.map((one) => (
                <FlowOption key={one.id} flow={one} />
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {error === null ? (
        where !== null && (
          <FieldDescription id={described} scale="note">
            {where}
          </FieldDescription>
        )
      ) : (
        <FieldError id={described}>{error}</FieldError>
      )}
    </Field>
  );
}

export function RepositoryChoice({
  id,
  repos,
  repo,
  error,
  where,
  onChoose,
}: RepositoryChoiceProps) {
  const own = useId();
  const described = `${own}-about`;
  return (
    <Field data-invalid={error === null ? undefined : true}>
      <FieldLabel htmlFor={id}>Repository</FieldLabel>
      <Select value={repo?.id ?? ""} onValueChange={onChoose}>
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={error === null ? undefined : true}
          aria-describedby={described}
        >
          <SelectValue placeholder="Choose a repository" />
        </SelectTrigger>
        <SelectContent position="popper">
          {repos.map((one) => (
            <SelectItem key={one.id} value={one.id}>
              {one.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error === null ? (
        where !== null && (
          <FieldDescription id={described} scale="note">
            {where}
          </FieldDescription>
        )
      ) : (
        <FieldError id={described}>{error}</FieldError>
      )}
    </Field>
  );
}
