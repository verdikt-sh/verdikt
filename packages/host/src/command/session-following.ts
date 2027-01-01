import { setTimeout as pause } from "node:timers/promises";

import {
  COMMAND_EXIT,
  type CommandExit,
} from "@repo/host/command/command-exit";
import type {
  CommandOutput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { liveTasks } from "@repo/host/command/live-tasks";
import { shortIdOf } from "@repo/host/command/object-names";
import type { Session, SessionStatusChanges, Task } from "@repo/sdk";
import type { SessionStartOutcome } from "@repo/sdk/session";

const LOOK_AGAIN_MS = 2000;

export interface SessionFollowingTimings {
  readonly screenKeptAtLatestMs: number;
}

const DEFAULT_TIMINGS: SessionFollowingTimings = {
  screenKeptAtLatestMs: 1500,
};

export interface FoundSession {
  readonly session: Session;
  readonly task: Task;
}

export interface FollowedSession {
  readonly sessionId: string;
  readonly since: string | null;
}

interface End {
  readonly exit: CommandExit;
  readonly text: string;
}

const NOT_TRUSTED = "FLOW_START.NOT_TRUSTED";

function whyNotStarted(
  start: SessionStartOutcome,
  sessionId: string,
): string | null {
  if (start?.kind === "worktree-failed") {
    return "its worktree could not be made.";
  }
  if (start?.kind === "off") {
    return "it was turned off.";
  }
  if (start?.kind === "failed" && start.code === NOT_TRUSTED) {
    return `its step runs scripts nobody trusted yet. Trust them: verdikt step trust --session ${shortIdOf(sessionId)}`;
  }
  return start?.kind === "failed"
    ? `Verdikt could not start its agent${start.code === null || start.code === "" ? "" : ` (${start.code})`}.`
    : null;
}

interface Progress {
  readonly since: string | null;
  readonly hasWorked: boolean;
}

function hasReplied(
  { status, lastActiveAt }: Session,
  { since, hasWorked }: Progress,
): boolean {
  if (status === "working") {
    return false;
  }
  return (
    hasWorked || (since === null ? status === "unread" : lastActiveAt !== since)
  );
}

function endOf(
  { session, task }: FoundSession,
  progress: Progress,
): End | null {
  const { id, title, status, state } = session;
  const short = shortIdOf(id);
  const named = `${quoted(title)} (${short})`;
  const screen = `verdikt session screen ${short}`;
  if (task.worktree.status === "failed") {
    return {
      exit: COMMAND_EXIT.refused,
      text: `${named} did not start: the worktree of its task could not be made. Try again: verdikt task retry-worktree ${shortIdOf(task.id)}`,
    };
  }
  if (status === "needs-input") {
    return {
      exit: COMMAND_EXIT.personNeeded,
      text: `${named} waits for an answer. See what it asks: ${screen}`,
    };
  }
  if (status === "failed") {
    return {
      exit: COMMAND_EXIT.refused,
      text: `${named} failed. See why: ${screen}`,
    };
  }
  if (state === "off" && status !== "unread") {
    return {
      exit: COMMAND_EXIT.refused,
      text: `${named} is off. Turn it on: verdikt session on ${short}`,
    };
  }
  if (hasReplied(session, progress)) {
    return {
      exit: COMMAND_EXIT.done,
      text: `${named} finished its reply. Read it: ${screen}`,
    };
  }
  return null;
}

function isSeenWorking(
  { changes }: SessionStatusChanges,
  sessionId: string,
): boolean {
  return changes.some(
    (change) => change.sessionId === sessionId && change.status === "working",
  );
}

export class SessionFollowing {
  public constructor(
    private readonly at: Pick<RunnerPlace, "host" | "signal">,
    private readonly timings: SessionFollowingTimings = DEFAULT_TIMINGS,
  ) {}

  public async everyOne(): Promise<FoundSession[]> {
    return (await liveTasks(this.at.host)).flatMap((task) =>
      task.sessions.map((session) => ({ session, task })),
    );
  }

  public async find(sessionId: string): Promise<FoundSession | null> {
    return (
      (await this.everyOne()).find(({ session }) => session.id === sessionId) ??
      null
    );
  }

  public async settled({
    sessionId,
    since,
  }: FollowedSession): Promise<CommandOutput> {
    const { host, signal } = this.at;
    const why = whyNotStarted(
      await host.session.startSettled({ sessionId }),
      sessionId,
    );
    if (why !== null) {
      return {
        data: { session: (await this.find(sessionId))?.session ?? null },
        text: `The session (${shortIdOf(sessionId)}) did not start: ${why}`,
        exit: COMMAND_EXIT.refused,
      };
    }
    const changes = await host.session.watchStatuses(undefined, { signal });
    const iterator = changes[Symbol.asyncIterator]();
    let hasWorked = false;
    try {
      let coming = iterator.next();
      for (;;) {
        const found = await this.find(sessionId);
        if (found === null) {
          return {
            data: { session: null },
            text: `The session (${shortIdOf(sessionId)}) is gone.`,
            exit: COMMAND_EXIT.refused,
          };
        }
        hasWorked ||= found.session.status === "working";
        const end = endOf(found, { since, hasWorked });
        if (end !== null) {
          await this.screenKept(sessionId, end);
          return { data: { session: found.session }, ...end };
        }
        const moved = await Promise.race([
          coming,
          pause(LOOK_AGAIN_MS, null, { signal }),
        ]);
        if (moved?.done === true) {
          coming = Promise.withResolvers<never>().promise;
        } else if (moved !== null) {
          hasWorked ||= isSeenWorking(moved.value, sessionId);
          coming = iterator.next();
        }
      }
    } finally {
      iterator.return().catch(() => null);
    }
  }

  private async screenKept(sessionId: string, { exit }: End): Promise<void> {
    const { host, signal } = this.at;
    const latest = pause(this.timings.screenKeptAtLatestMs, false, { signal });
    if (exit !== COMMAND_EXIT.done) {
      await latest;
      return;
    }
    const asked = host.session
      .keepScreen({ sessionId }, { signal })
      .then(({ kept }) => kept)
      .catch(() => false);
    if (!(await Promise.race([asked, latest]))) {
      await latest;
    }
  }
}
