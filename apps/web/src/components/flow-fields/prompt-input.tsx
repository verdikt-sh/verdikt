import type { ComponentProps } from "react";

import { PromptField } from "~/components/flow-fields/prompt-field";
import { InputGroup } from "~/components/ui/input-group";
import type { CalledSkills } from "~/hooks/use-called-skills";
import { pathOfFile } from "~/lib/dropped-file";
import { notify } from "~/lib/notify";
import type { MenuFlow } from "~/lib/skill-tokens";

const NO_FLOWS: readonly MenuFlow[] = [];

type PromptInputProps = Omit<
  ComponentProps<typeof PromptField>,
  | "skills"
  | "calling"
  | "flows"
  | "onListOpen"
  | "pathOfFile"
  | "onNoPath"
  | "size"
> & { called: CalledSkills };

export function PromptInput({
  called: { skills, calling, reread },
  ...props
}: PromptInputProps) {
  return (
    <InputGroup variant="field">
      <PromptField
        {...props}
        skills={skills}
        calling={calling}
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
