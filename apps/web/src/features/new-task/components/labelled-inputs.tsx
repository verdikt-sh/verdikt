import type { Repo } from "@repo/sdk";
import { useId, useRef } from "react";

import { useRepos } from "~/api/repo.queries";
import type { OfferedSkills } from "~/api/skill.queries";
import { FlowFields } from "~/components/flow-fields/flow-fields";
import type { LabelledStart } from "~/features/new-task/hooks/use-flow-in-task";
import { useSingleEnter } from "~/features/new-task/hooks/use-single-enter";
import type { CalledSkills } from "~/hooks/use-called-skills";
import { refusedOf } from "~/lib/flow-form";

type LabelledInputsProps = {
  start: LabelledStart | null;
  repo: Pick<Repo, "id"> | null;
  skills: OfferedSkills;
  called: CalledSkills;
  onEdited: () => void;
  onLaunch: () => void;
};

function noted(): void {
  return undefined;
}

function InputsForm({
  start: { flow, fields, values, change },
  repo,
  skills,
  called,
  onEdited,
  onLaunch,
}: Omit<LabelledInputsProps, "start"> & { start: LabelledStart }) {
  const repos = useRepos();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  useSingleEnter(form);
  return (
    <form
      ref={form}
      aria-label={`Inputs of ${flow.token}`}
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        onLaunch();
      }}
    >
      <FlowFields
        flow={{ ...flow, inputs: [...fields] }}
        repo={
          repos.data?.repos.find(({ id: known }) => known === repo?.id) ?? null
        }
        values={values}
        errors={refusedOf(fields, values)}
        skills={skills}
        called={called}
        idOf={(input) => `${id}-${input}`}
        onEdited={noted}
        onChange={(input, value) => {
          onEdited();
          change(input, value);
        }}
      />
    </form>
  );
}

export function LabelledInputs({ start, ...props }: LabelledInputsProps) {
  return start === null ? null : <InputsForm start={start} {...props} />;
}
