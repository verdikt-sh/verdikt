import type { Skill } from "@repo/sdk";
import { ArrowUp } from "lucide-react";
import { useEffect, useRef } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { InputGroup, InputGroupAddon } from "~/components/ui/input-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { PromptField } from "~/features/new-task/components/prompt-field";
import type { MenuFlow } from "~/features/new-task/lib/skill-tokens";
import type { PathOfFile } from "~/lib/dropped-file";

type PromptBlockProps = {
  prompt: string;
  onPromptChange: (prompt: string) => void;
  skills: readonly Skill[];
  flows: readonly MenuFlow[];
  onSkillListOpen: () => void;
  pathOfFile: PathOfFile;
  onNoPath: () => void;
  menus: React.ReactNode;
  canLaunch: boolean;
  onLaunch: () => void;
  placeholder?: string;
  header?: React.ReactNode;
};

const PROMPT_PLACEHOLDER =
  "Describe the task. Type / for skills, drop a file to insert its path.";

export function PromptBlock({
  prompt,
  onPromptChange,
  skills,
  flows,
  onSkillListOpen,
  pathOfFile,
  onNoPath,
  menus,
  canLaunch,
  onLaunch,
  placeholder = PROMPT_PLACEHOLDER,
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
        value={prompt}
        onChange={onPromptChange}
        skills={skills}
        flows={flows}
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
