import type { Skill } from "@repo/sdk";
import { ArrowUp } from "lucide-react";
import { useEffect, useRef } from "react";

import { PromptField } from "~/components/flow-fields/prompt-field";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon } from "~/components/ui/input-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { PathOfFile } from "~/lib/dropped-file";
import type { MenuFlow, SkillCalling } from "~/lib/skill-tokens";

type PromptBlockProps = {
  prompt: string;
  onPromptChange: (prompt: string) => void;
  skills: readonly Skill[];
  flows: readonly MenuFlow[];
  calling: SkillCalling;
  onSkillListOpen: () => void;
  pathOfFile: PathOfFile;
  onNoPath: () => void;
  menus: React.ReactNode;
  canLaunch: boolean;
  starting: boolean;
  onLaunch: () => void;
  placeholder: string;
  header?: React.ReactNode;
};

export function PromptBlock({
  prompt,
  onPromptChange,
  skills,
  flows,
  calling,
  onSkillListOpen,
  pathOfFile,
  onNoPath,
  menus,
  canLaunch,
  starting,
  onLaunch,
  placeholder,
  header,
}: PromptBlockProps) {
  const promptRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    promptRef.current?.focus();
  }, []);

  return (
    <InputGroup variant="prompt">
      {header !== undefined && (
        <InputGroupAddon align="header">{header}</InputGroupAddon>
      )}
      <PromptField
        ref={promptRef}
        aria-label="Prompt"
        value={prompt}
        onChange={onPromptChange}
        skills={skills}
        flows={flows}
        calling={calling}
        onListOpen={onSkillListOpen}
        pathOfFile={pathOfFile}
        onNoPath={onNoPath}
        placeholder={placeholder}
      />
      <InputGroupAddon align="toolbar">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 gap-y-2">
          {menus}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              size="sm"
              className="self-end"
              aria-busy={starting ? true : undefined}
              onClick={() => {
                if (canLaunch) {
                  onLaunch();
                }
              }}
            >
              <ArrowUp aria-hidden="true" />
              Launch
              <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <span>Launch</span>
            <ShortcutHint id="confirm" />
          </TooltipContent>
        </Tooltip>
      </InputGroupAddon>
    </InputGroup>
  );
}
