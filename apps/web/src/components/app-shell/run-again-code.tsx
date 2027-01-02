import type { RunAgainCode } from "@repo/sdk";
import type { ReactNode } from "react";

import { messageOf } from "~/lib/messages";
import { runNumberLabel } from "~/lib/run-again";

type RunAgainCodeNoteProps = {
  code: RunAgainCode | null;
  start: RunAgainCode["start"];
  after: string | null;
  earlier: number;
  children?: ReactNode;
};

function filesOf({
  start,
  after,
  earlier,
}: Omit<RunAgainCodeNoteProps, "code" | "children">): string {
  switch (start) {
    case "before":
      return after === null
        ? `as they were before ${runNumberLabel(earlier)}`
        : `as they were after ${after}`;
    case "left":
      return `as ${runNumberLabel(earlier)} left them`;
    case "now":
    case "stays":
      return "as they are now";
  }
}

export function RunAgainCodeNote({
  code,
  start,
  after,
  earlier,
  children,
}: RunAgainCodeNoteProps) {
  if (code === null) {
    return (
      <p className="text-muted-foreground">
        The worktree stays as it is, and kept steps are not redone. A script you
        changed in this task keeps your change.
      </p>
    );
  }
  if (code.blocked !== null) {
    return (
      <p role="status" className="text-warning">
        {code.blocked}
      </p>
    );
  }
  const current =
    code.current === null ? null : (
      <span className="font-mono wrap-anywhere">{code.current}</span>
    );
  if (start === "stays") {
    return (
      <p className="text-muted-foreground">
        Goes on in the same worktree
        {current === null ? null : <>, on {current}</>}, with the files as they
        are now.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground">
      Starts on a new branch,{" "}
      <span className="font-mono wrap-anywhere">{code.branch}</span>, from the
      files {filesOf({ start, after, earlier })}.{" "}
      {start === "now"
        ? "Verdikt kept no copy of the files from before this step. "
        : null}
      {current === null ? null : <>The commits stay on {current}. </>}
      Verdikt itself keeps the files not committed, your own changes included.
      {children}
      {start === "now" ? null : ` ${messageOf("RUN_CODE.IGNORED_STAY").text}`}
    </p>
  );
}
