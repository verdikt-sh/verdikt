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
import { formatCount } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

const LABEL = "Setup script";

type Writing = {
  empty: boolean;
  onWrite: (prompt: string) => void;
};

type LaunchScriptRowProps = Writing & {
  start: StartFrom | null;
  onCheckout: boolean;
  field: RefObject<HTMLTextAreaElement | null>;
};

function launchScriptPromptOf(portRangeSize: number | null): string {
  const ports =
    portRangeSize === null
      ? "the first of the ports"
      : `the first of ${formatCount(portRangeSize)} ports`;
  return `Write .verdikt/launch.sh for this repository. Verdikt runs it once in each new worktree, before the agent starts. Read the repository to find what a fresh checkout needs: install the dependencies, copy the files git ignores such as .env, start the services. VERDIKT_PORT holds ${ports} kept for the task. Keep it short, make it executable, and run it once to check it.`;
}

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
        {empty
          ? "Fills your prompt: you read it, then launch."
          : "Your prompt already has text: empty it first."}{" "}
        New tasks use the script once it is on{" "}
        {branch ?? "the branch they start from"}.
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
  reread,
}: Writing & {
  start: StartFrom;
  found: boolean;
  reread: () => void;
  field: LaunchScriptRowProps["field"];
}) {
  const [open, setOpen] = useState(false);
  const wrote = useRef(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          reread();
        }
      }}
    >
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
        <p className="font-mono text-item">.verdikt/launch.sh</p>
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

function NotRead({ onRetry }: { onRetry: () => void }) {
  const { text, action } = MESSAGES["LAUNCH_SCRIPT.NOT_READ"];
  return (
    <span className="flex min-w-0 items-center gap-1 text-note-muted">
      <span className="truncate">{text}</span>
      <Button variant="ghost-muted" size="sm" onClick={onRetry}>
        {action}
      </Button>
    </span>
  );
}

export function LaunchScriptRow({
  start,
  onCheckout,
  ...rest
}: LaunchScriptRowProps) {
  const { found, failed, reread } = useLaunchScript(
    start === null
      ? null
      : { repoId: start.repoId, startRef: start.chosen?.ref ?? null },
  );
  if (onCheckout) {
    return (
      <SettingRow label={LABEL}>
        <span className="text-note-muted">
          {MESSAGES["LAUNCH_SCRIPT.NOT_USED"].text}
        </span>
      </SettingRow>
    );
  }
  return (
    <SettingRow label={LABEL}>
      {failed && <NotRead onRetry={reread} />}
      {start !== null && found !== null && (
        <ScriptButton start={start} found={found} reread={reread} {...rest} />
      )}
    </SettingRow>
  );
}
