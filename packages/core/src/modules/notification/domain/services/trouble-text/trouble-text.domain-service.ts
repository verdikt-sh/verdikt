import { Injectable } from "@nestjs/common";
import { onOneLine } from "@repo/core/libs/text/short-text";
import { agentDescriptionOf } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import type { Notification } from "@repo/core/modules/notification/domain/notification/notification.types";
import type { ScriptRunFailedEvent } from "@repo/core/modules/script/domain/script-run/script-run-failed.event";
import type { WorktreeFailedEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-failed.event";

type WorktreeFailure = WorktreeFailedEvent["failure"];

interface WorktreeTrouble {
  kind: "worktree";
  failure: WorktreeFailure;
}

interface LaunchTrouble extends Pick<
  ScriptRunFailedEvent["props"],
  "failure" | "exitCode" | "signal"
> {
  kind: "launch";
}

export type TaskStartFailure = WorktreeTrouble | LaunchTrouble;

export interface TaskNotStartedText {
  taskId: string;
  task: string;
  failed: TaskStartFailure;
  sound: boolean;
}

export interface SignedOutText {
  accountId: string;
  provider: string;
  email: string | null;
  sound: boolean;
}

export interface OrganisationText {
  orgId: string;
  organisation: string;
  sound: boolean;
}

export interface WorkUnsentText extends OrganisationText {
  count: number;
}

const WORKTREE_FAILURES: Readonly<Record<WorktreeFailure, string>> = {
  "repo-missing": "The repository is no longer where Verdikt found it.",
  "base-missing": "The repository has no branch to start the worktree from.",
  "branch-unavailable": "The branch of its worktree could not be made.",
  "path-taken": "The folder of its worktree is already taken.",
  "timed-out": "Git took too long to make its worktree.",
  "git-missing": "Git is not installed on this device.",
  "git-too-old": "The git on this device is too old.",
  interrupted: "Verdikt stopped while it made the worktree.",
  "never-made": "Verdikt stopped before it made the worktree.",
  unknown: "Its worktree could not be made.",
};

const LAUNCH_FAILURES: Readonly<Record<LaunchTrouble["failure"], string>> = {
  exit: "Its launch script failed.",
  signal: "Its launch script was stopped by a signal.",
  unreadable: "Its launch script could not be read.",
  spawn: "Its launch script could not start.",
  prepare: "Its launch script could not start.",
};

function launchFailureOf({ failure, exitCode, signal }: LaunchTrouble): string {
  if (failure === "exit" && exitCode !== null) {
    return `Its launch script ended with exit code ${String(exitCode)}.`;
  }
  return failure === "signal" && signal !== null
    ? `Its launch script was stopped by ${signal}.`
    : LAUNCH_FAILURES[failure];
}

@Injectable()
export class TroubleTextDomainService {
  public taskNotStartedId(taskId: string): string {
    return `task-not-started:${taskId}`;
  }

  public taskNotStarted({
    taskId,
    task,
    failed,
    sound,
  }: TaskNotStartedText): Notification {
    return {
      id: this.taskNotStartedId(taskId),
      kind: "step-failed",
      title: onOneLine(task),
      subtitle: "Not started",
      body:
        failed.kind === "worktree"
          ? WORKTREE_FAILURES[failed.failure]
          : launchFailureOf(failed),
      target: { kind: "task", taskId },
      sound,
    };
  }

  public signedOutId(accountId: string): string {
    return `agent-signed-out:${accountId}`;
  }

  public signedOut({
    accountId,
    provider,
    email,
    sound,
  }: SignedOutText): Notification {
    const agent = agentDescriptionOf(provider)?.shortLabel ?? provider;
    return {
      id: this.signedOutId(accountId),
      kind: "needs-you",
      title: `${agent} is signed out`,
      subtitle: email ?? "",
      body: "No session can start with this account until you sign in again.",
      target: { kind: "agents" },
      sound,
    };
  }

  public workUnsentId(orgId: string): string {
    return `work-unsent:${orgId}`;
  }

  public workUnsent({
    orgId,
    organisation,
    count,
    sound,
  }: WorkUnsentText): Notification {
    const isOne = count === 1;
    return {
      id: this.workUnsentId(orgId),
      kind: "needs-you",
      title: `${String(count)} ${isOne ? "change was" : "changes were"} not sent`,
      subtitle: organisation,
      body: isOne
        ? "The server refused it. It stays on this device."
        : "The server refused them. They stay on this device.",
      target: { kind: "unsent", orgId },
      sound,
    };
  }

  public serverUnreachableId(orgId: string): string {
    return `server-unreachable:${orgId}`;
  }

  public serverUnreachable({
    orgId,
    organisation,
    sound,
  }: OrganisationText): Notification {
    return {
      id: this.serverUnreachableId(orgId),
      kind: "needs-you",
      title: "The server cannot be reached",
      subtitle: organisation,
      body: "For more than an hour. Your work stays on this device until it is back.",
      target: { kind: "organisation", orgId },
      sound,
    };
  }
}
