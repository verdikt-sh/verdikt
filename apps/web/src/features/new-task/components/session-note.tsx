import type { Task } from "@repo/sdk";
import { Power } from "lucide-react";

import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { TOO_LONG } from "~/features/new-task/lib/composer";
import { MESSAGES } from "~/lib/messages";
import { memberTaskNoteOf } from "~/lib/picked-up-task";

const LAUNCH_SCRIPT = "{script}";

const REPO_NAME = "{repoName}";

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-center text-note-muted">{children}</p>;
}

function TooLongNote() {
  return (
    <p role="alert" className="mt-3 text-center text-note-muted">
      {TOO_LONG.text} {TOO_LONG.detail}
    </p>
  );
}

export function ComposerNote({
  problem,
  offered,
  tooLong,
  flowNote,
  children,
}: {
  problem: string | null;
  offered: boolean;
  tooLong: boolean;
  flowNote: string | null;
  children: React.ReactNode;
}) {
  if (problem !== null) {
    return (
      <p role="alert" className="text-note-muted">
        {problem}
      </p>
    );
  }
  if (!offered) {
    return <ModelNotOffered />;
  }
  if (tooLong) {
    return <TooLongNote />;
  }
  return flowNote === null ? children : <Note>{flowNote}</Note>;
}

export function TaskSessionNote({
  task,
  standalone,
}: {
  task: Task;
  standalone: boolean;
}) {
  if (task.state === "off") {
    const [before, after] =
      MESSAGES["SESSION.TASK_OFF"].text.split(LAUNCH_SCRIPT);
    return (
      <p className="mt-3 flex items-center justify-center gap-1.5 text-prompt-note-muted">
        <Power aria-hidden="true" className="size-3.5" />
        {before}
        <span className="font-mono text-note-muted">launch</span>
        {after}
      </p>
    );
  }
  if (task.pickedUp !== null) {
    return <Note>{memberTaskNoteOf(task.pickedUp.memberName)}</Note>;
  }
  if (task.worktree.kind === "checkout") {
    return <Note>{MESSAGES["SESSION.IN_CHECKOUT"].text}</Note>;
  }
  return (
    <Note>
      {
        MESSAGES[standalone ? "SESSION.OUTSIDE_FLOW" : "SESSION.NEXT_TO_OTHERS"]
          .text
      }
    </Note>
  );
}

export function MemberSessionNote({
  memberName,
  missingRepo,
}: {
  memberName: string;
  missingRepo: string | null;
}) {
  if (missingRepo === null) {
    return <Note>{memberTaskNoteOf(memberName)}</Note>;
  }
  const [before, after] =
    MESSAGES["SESSION.REPO_NOT_HERE"].text.split(REPO_NAME);
  return (
    <Note>
      {before}
      <span className="text-foreground">{missingRepo}</span>
      {after}
    </Note>
  );
}
