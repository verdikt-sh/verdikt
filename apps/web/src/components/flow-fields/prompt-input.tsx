import type { ComponentProps } from "react";

import type { OfferedSkills } from "~/api/skill.queries";
import { PromptField } from "~/components/flow-fields/prompt-field";
import { InputGroup } from "~/components/ui/input-group";
import { pathOfFile } from "~/lib/dropped-file";
import { notify } from "~/lib/notify";
import type { MenuFlow } from "~/lib/skill-tokens";

const NO_FLOWS: readonly MenuFlow[] = [];

type PromptInputProps = Omit<
  ComponentProps<typeof PromptField>,
  "skills" | "flows" | "onListOpen" | "pathOfFile" | "onNoPath" | "size"
> & { skills: OfferedSkills };

export function PromptInput({
  skills: { skills, reread },
  ...props
}: PromptInputProps) {
  return (
    <InputGroup variant="field">
      <PromptField
        {...props}
        skills={skills}
        flows={NO_FLOWS}
        onListOpen={reread}
        pathOfFile={pathOfFile}
        onNoPath={() => {
          notify("DROP.NO_PATH");
        }}
      />
    </InputGroup>
  );
}
