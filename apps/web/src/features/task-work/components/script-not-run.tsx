import type { ScriptRun } from "@repo/sdk";
import { FileTerminal, LoaderCircle } from "lucide-react";
import { Fragment } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Stage } from "~/components/ui/stage";
import { HowScriptsWork } from "~/features/task-work/components/how-scripts-work";
import { scriptMessages } from "~/features/task-work/lib/script-end";
import { MESSAGES } from "~/lib/messages";
import { scriptFileName } from "~/lib/script-file";

export type DeclinedCode =
  | "SCRIPT.LAUNCH_DECLINED"
  | "SCRIPT.LAUNCH_DECLINED_STEP"
  | "SCRIPT.TEARDOWN_DECLINED";

type ScriptNotRunProps = {
  run: ScriptRun;
  declined?: DeclinedCode | undefined;
  waiting: boolean;
  reviewing: boolean;
  onReview: () => void;
};

const PLACEHOLDER = /(\{\w+\})/u;

function withPaths(text: string, paths: Record<string, string>) {
  return text.split(PLACEHOLDER).map((part, index) => {
    const path = paths[part.slice(1, -1)];
    return part.startsWith("{") && path !== undefined ? (
      <span key={index} className="font-mono text-command leading-5">
        {path}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    );
  });
}

export function ScriptNotRun({
  run,
  declined: code,
  waiting,
  reviewing,
  onReview,
}: ScriptNotRunProps) {
  const declined = MESSAGES[code ?? scriptMessages(run.script).declined];
  return (
    <section
      aria-label="Scripts not run"
      className="flex min-h-0 flex-1 flex-col"
    >
      <Stage>
        <div className="mx-auto w-full max-w-140 px-8">
          <Card
            aria-hidden="true"
            size="list"
            tone="code"
            className="size-9 shrink-0 items-center justify-center"
          >
            <FileTerminal className="size-4.5 text-muted-foreground" />
          </Card>
          <p className="mt-4 text-title">
            {waiting
              ? MESSAGES["SCRIPT.WAITING"].text.replace(
                  "{file}",
                  scriptFileName(run),
                )
              : declined.text}
          </p>
          <p className="mt-1.5 text-body-muted">
            {waiting
              ? MESSAGES["SCRIPT.WAITING"].detail
              : withPaths(declined.detail, {
                  file: `${run.repoName}/${run.file}`,
                  worktree: run.worktree,
                })}
          </p>
          {!waiting && (
            <div className="mt-5 flex items-center gap-3">
              <Button
                size="sm"
                variant="outline"
                disabled={reviewing}
                aria-busy={reviewing ? true : undefined}
                onClick={onReview}
              >
                {reviewing && (
                  <LoaderCircle
                    aria-hidden="true"
                    data-icon="inline-start"
                    className="animate-spin motion-reduce:animate-pulse!"
                  />
                )}
                Review the script
              </Button>
              <HowScriptsWork />
            </div>
          )}
        </div>
      </Stage>
    </section>
  );
}
