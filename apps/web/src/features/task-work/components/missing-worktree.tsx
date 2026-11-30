import { FolderX, GitBranch, RotateCcw } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { EmptyIcon } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { MESSAGES } from "~/lib/messages";
import {
  baseName,
  type MissingPresence,
  type RestoreChoice,
  restoreChoiceOf,
} from "~/lib/missing-worktree";

type MissingWorktreeProps = {
  presence: MissingPresence;
  repoName: string;
  blockReason: string | null;
  onRestore: (branch: RestoreChoice["branch"]) => void;
};

type Branch = NonNullable<MissingPresence["branch"]>;

const PLACEHOLDER = /\{(\w+)\}/u;

function filled(template: string, parts: Record<string, ReactNode>) {
  return template
    .split(PLACEHOLDER)
    .map((piece, at) => (
      <Fragment key={at}>
        {at % 2 === 0 ? piece : (parts[piece] ?? piece)}
      </Fragment>
    ));
}

function BranchState({ state }: { state: Branch["state"] }) {
  switch (state) {
    case "kept":
      return (
        <dd className="shrink-0 text-success">
          {MESSAGES["WORKTREE.BRANCH_KEPT"].text}
        </dd>
      );
    case "gone":
      return (
        <dd className="shrink-0 text-destructive">
          {MESSAGES["WORKTREE.BRANCH_DELETED"].text}
        </dd>
      );
    case "unknown":
      return null;
  }
}

function Row({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <dl className="flex h-9 items-center gap-3 px-3 text-row">
      <dt className="flex w-24 shrink-0 items-center gap-1.5 text-muted-foreground">
        {icon}
        {label}
      </dt>
      {children}
    </dl>
  );
}

export function MissingWorktree({
  presence,
  repoName,
  blockReason,
  onRestore,
}: MissingWorktreeProps) {
  const choice = restoreChoiceOf(presence);
  const { branch } = presence;
  const gone = branch?.state === "gone";
  const message =
    MESSAGES[gone ? "WORKTREE.MISSING_BRANCH" : "WORKTREE.MISSING"];
  const note =
    MESSAGES[gone ? "WORKTREE.MISSING_BRANCH_NOTE" : "WORKTREE.MISSING_NOTE"];
  const blocked = blockReason !== null;
  return (
    <section
      role="alert"
      aria-label="Missing worktree"
      className="flex min-h-0 flex-1 flex-col"
    >
      <Stage>
        <div className="mx-auto w-full max-w-140 px-8">
          <EmptyIcon>
            <FolderX aria-hidden="true" className="size-4.5" />
          </EmptyIcon>
          <p className="mt-4 text-title">{message.text}</p>
          <p className="mt-1.5 text-body-muted">
            {filled(message.detail, {
              launch: <code className="font-mono">launch</code>,
              repo: <span className="text-foreground">{repoName}</span>,
              base: (
                <code className="font-mono text-foreground">
                  {baseName(branch?.base ?? null)}
                </code>
              ),
            })}
          </p>
          <Card size="list" className="mt-5">
            <Row
              icon={<FolderX aria-hidden="true" className="size-3.5" />}
              label="Path"
            >
              <dd className="min-w-0 flex-1 truncate font-mono">
                {presence.shown}
              </dd>
              <dd className="shrink-0 text-destructive">
                {MESSAGES["WORKTREE.PATH_NOT_FOUND"].text}
              </dd>
            </Row>
            {branch !== null && (
              <Row
                icon={<GitBranch aria-hidden="true" className="size-3.5" />}
                label="Branch"
              >
                <dd className="min-w-0 flex-1 truncate font-mono">
                  {gone ? (
                    <del className="text-muted-foreground">{branch.name}</del>
                  ) : (
                    branch.name
                  )}
                </dd>
                <BranchState state={branch.state} />
              </Row>
            )}
          </Card>
          <div className="mt-5 flex flex-col items-start gap-2.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  aria-disabled={blocked ? true : undefined}
                  onClick={() => {
                    if (!blocked) {
                      onRestore(choice.branch);
                    }
                  }}
                >
                  <RotateCcw aria-hidden="true" />
                  {choice.label}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{blockReason ?? choice.hint}</TooltipContent>
            </Tooltip>
            <p className="text-note-muted">{note.text}</p>
          </div>
        </div>
      </Stage>
    </section>
  );
}
