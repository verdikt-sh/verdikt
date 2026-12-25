import { Plus, SquareTerminal } from "lucide-react";
import { type RefObject, useRef, useState } from "react";

import { useLaunchScript } from "~/api/flow.queries";
import { usePortRangeSize } from "~/api/script.queries";
import { ChoiceButton } from "~/components/choice-menu";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { SettingRow } from "~/features/new-task/components/setting-row";
import {
  type StartFrom,
  useStartName,
} from "~/features/new-task/hooks/use-start-branch";
import { launchScriptPromptOf } from "~/features/new-task/lib/launch-script-prompt";
import { MESSAGES } from "~/lib/messages";

const LABEL = "Setup script";

type Writing = {
  empty: boolean;
  onWrite: (prompt: string) => void;
};

type LaunchScriptRowProps = Writing & {
  start: StartFrom | null;
  field: RefObject<HTMLTextAreaElement | null>;
};

function NoScript({ start, empty, onWrite }: Writing & { start: StartFrom }) {
  const branch = useStartName(start);
  const portRangeSize = usePortRangeSize();
  return (
    <>
      <p className="text-note-muted">
        {start.chosen === null ? "This repository" : "This branch"} has none. It
        runs once in each new worktree, before Claude starts: install
        dependencies, copy .env, start Docker.
      </p>
      <Button
        size="sm"
        disabled={!empty}
        onClick={() => {
          onWrite(launchScriptPromptOf(portRangeSize));
        }}
      >
        Write it with Claude
      </Button>
      <p className="text-note-muted wrap-anywhere">
        Fills your prompt: you read it, then launch. New tasks use the script
        once it is on {branch ?? "the branch they start from"}.
      </p>
    </>
  );
}

function ScriptButton({
  start,
  found,
  empty,
  onWrite,
  field,
}: Writing & {
  start: StartFrom;
  found: boolean;
  field: LaunchScriptRowProps["field"];
}) {
  const [open, setOpen] = useState(false);
  const wrote = useRef(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <ChoiceButton
          type="button"
          label={LABEL}
          icon={
            found ? (
              <SquareTerminal aria-hidden="true" />
            ) : (
              <Plus aria-hidden="true" />
            )
          }
          name={found ? "launch.sh" : "Add one"}
          detail={null}
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        size="about"
        aria-label={LABEL}
        onCloseAutoFocus={(event) => {
          if (wrote.current) {
            wrote.current = false;
            event.preventDefault();
            field.current?.focus();
          }
        }}
      >
        <p className="font-mono text-command">.verdikt/launch.sh</p>
        {found ? (
          <p className="text-note-muted">
            Runs once in each new worktree, before Claude starts.
          </p>
        ) : (
          <NoScript
            start={start}
            empty={empty}
            onWrite={(prompt) => {
              wrote.current = true;
              setOpen(false);
              onWrite(prompt);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export function LaunchScriptRow({ start, ...rest }: LaunchScriptRowProps) {
  const { found, failed } = useLaunchScript(
    start === null
      ? null
      : { repoId: start.repoId, startRef: start.chosen?.ref ?? null },
  );
  return (
    <SettingRow label={LABEL}>
      {failed && (
        <span className="text-note-muted">
          {MESSAGES["LAUNCH_SCRIPT.NOT_READ"].text}
        </span>
      )}
      {start !== null && found !== null && (
        <ScriptButton start={start} found={found} {...rest} />
      )}
    </SettingRow>
  );
}
