import type { FlowDetail } from "@repo/sdk";
import { Plus } from "lucide-react";

import { ChoiceMenu } from "~/components/choice-menu";

type AddStepMenuProps = {
  skills: FlowDetail["allowedSkills"];
  onAdd: (skill: string) => void;
};

export function AddStepMenu({ skills, onAdd }: AddStepMenuProps) {
  return (
    <ChoiceMenu
      label="Skills"
      icon={<Plus aria-hidden="true" />}
      choices={skills.map((skill) => ({
        value: skill.name,
        label: `/${skill.name}`,
        description: skill.description,
      }))}
      chosen={null}
      placeholder="Add step"
      chevron={false}
      onChoose={onAdd}
    />
  );
}
