import { Injectable } from "@nestjs/common";
import {
  type HookFacts,
  isBusy,
  type LiveStatus,
  type PendingRequest,
  type SessionExit,
  type SessionStatus,
  type StatusChange,
} from "@repo/core/modules/session/domain/session/session.types";

const TOOLS_KEPT = 32;

const QUESTION_TOOL = "AskUserQuestion";

const ASKING_NOTIFICATIONS: ReadonlySet<string> = new Set([
  "permission_prompt",
  "elicitation_dialog",
  "elicitation_url_dialog",
  "agent_needs_input",
]);

const IDLE_NOTIFICATION = "idle_prompt";

const NOTHING_UNDER_WAY: LiveStatus = {
  status: "idle",
  markedUnread: false,
  pending: [],
  tools: [],
  endAnnounced: false,
  starting: false,
};

type Report = Extract<StatusChange, { kind: "report" }>;

@Injectable()
export class SessionStatusDomainService {
  public next(live: LiveStatus, change: StatusChange): LiveStatus {
    if (change.kind === "report") {
      return this.reported({ ...live, starting: false }, change);
    }
    if (change.kind === "blocked") {
      return live.starting
        ? { ...live, status: "needs-input", pending: [] }
        : live;
    }
    if (change.kind === "went-on") {
      return live.starting ? this.startWentOn(live) : live;
    }
    if (change.kind === "started") {
      return {
        status: live.status === "unread" ? "unread" : "idle",
        markedUnread: live.markedUnread,
        pending: [],
        tools: [],
        endAnnounced: false,
        starting: true,
      };
    }
    if (change.kind === "exited") {
      return {
        status: this.exitStatus(live, change),
        markedUnread: live.markedUnread,
        pending: [],
        tools: [],
        endAnnounced: live.endAnnounced,
        starting: false,
      };
    }
    if (change.kind === "interrupted") {
      return isBusy(live.status)
        ? { ...live, status: "idle", pending: [] }
        : live;
    }
    if (change.kind === "replied") {
      return live.status === "working"
        ? this.replyEnded(live, change.viewed)
        : live;
    }
    if (change.kind === "marked-unread") {
      return live.markedUnread ? live : { ...live, markedUnread: true };
    }
    if (change.kind === "marked-read") {
      return this.viewed(live, true);
    }
    return this.viewed(live, change.opened);
  }

  public startsWork(report: Pick<Report, "event" | "facts">): boolean {
    const alone = this.reported(NOTHING_UNDER_WAY, {
      kind: "report",
      ...report,
      viewed: false,
    });
    return isBusy(alone.status);
  }

  public replyMoved(from: SessionStatus, to: SessionStatus): boolean {
    return isBusy(from) !== isBusy(to) && to !== "failed";
  }

  private startWentOn(live: LiveStatus): LiveStatus {
    return {
      ...live,
      status: live.status === "needs-input" ? "idle" : live.status,
    };
  }

  private viewed(live: LiveStatus, opened: boolean): LiveStatus {
    const status = live.status === "unread" ? "idle" : live.status;
    const markedUnread = live.markedUnread && !opened;
    if (status === live.status && markedUnread === live.markedUnread) {
      return live;
    }
    return { ...live, status, markedUnread };
  }

  private reported(
    live: LiveStatus,
    { event, facts, viewed }: Report,
  ): LiveStatus {
    switch (event) {
      case "UserPromptSubmit":
        return { ...live, status: "working", pending: [], endAnnounced: false };
      case "PreToolUse":
        return this.toolStarted(live, facts);
      case "PermissionRequest":
        return this.asking(
          live,
          this.requestOf(facts, this.pairedTool(live, facts)),
        );
      case "Elicitation":
        return this.asking(live, this.requestOf(facts, null));
      case "PostToolUse":
      case "PostToolUseFailure":
        return this.toolEnded(live, facts);
      case "Notification":
        return this.notified(live, { event, facts, viewed, kind: "report" });
      case "SubagentStop":
        return this.agentStopped(live, facts);
      case "Stop":
        return this.replyEnded(live, viewed);
      case "StopFailure":
        return { ...live, status: "failed", pending: [] };
      case "SessionEnd":
        return {
          ...live,
          status: isBusy(live.status) ? "idle" : live.status,
          pending: [],
          endAnnounced: true,
        };
      default:
        return live;
    }
  }

  private toolStarted(live: LiveStatus, facts: HookFacts): LiveStatus {
    const tools = [
      ...live.tools,
      {
        toolUseId: facts.toolUseId,
        toolName: facts.toolName,
        toolInputDigest: facts.toolInputDigest,
        agentId: facts.agentId,
      },
    ].slice(-TOOLS_KEPT);
    const othersPending = this.othersPending(live, facts);
    const pending =
      facts.toolName === QUESTION_TOOL
        ? [...othersPending, this.requestOf(facts, facts.toolUseId)]
        : othersPending;
    return {
      ...live,
      status: pending.length > 0 ? "needs-input" : "working",
      pending,
      tools,
    };
  }

  private agentStopped(live: LiveStatus, facts: HookFacts): LiveStatus {
    if (facts.agentId === null) {
      return live;
    }
    const pending = this.othersPending(live, facts);
    const status =
      live.status === "needs-input" && pending.length === 0
        ? "working"
        : live.status;
    return { ...live, status, pending };
  }

  private othersPending(
    live: LiveStatus,
    facts: HookFacts,
  ): readonly PendingRequest[] {
    return live.pending.filter((request) => request.agentId !== facts.agentId);
  }

  private requestOf(
    facts: HookFacts,
    toolUseId: string | null,
  ): PendingRequest {
    return { toolUseId, agentId: facts.agentId };
  }

  private pairedTool(live: LiveStatus, facts: HookFacts): string | null {
    const paired = live.tools.findLast(
      (tool) =>
        tool.agentId === facts.agentId &&
        tool.toolName === facts.toolName &&
        tool.toolInputDigest === facts.toolInputDigest,
    );
    return paired?.toolUseId ?? null;
  }

  private asking(live: LiveStatus, request: PendingRequest): LiveStatus {
    return {
      ...live,
      status: "needs-input",
      pending: [...live.pending, request],
    };
  }

  private toolEnded(live: LiveStatus, facts: HookFacts): LiveStatus {
    const tools = live.tools.filter(
      (tool) => facts.toolUseId === null || tool.toolUseId !== facts.toolUseId,
    );
    if (facts.interrupted) {
      return isBusy(live.status)
        ? { ...live, status: "idle", pending: [], tools }
        : { ...live, tools };
    }
    const pending = live.pending.filter((request) =>
      request.toolUseId === null
        ? request.agentId !== facts.agentId
        : request.toolUseId !== facts.toolUseId,
    );
    const status =
      live.status === "needs-input" && pending.length === 0
        ? "working"
        : live.status;
    return { ...live, status, pending, tools };
  }

  private notified(live: LiveStatus, { facts, viewed }: Report): LiveStatus {
    if (live.status !== "working" || facts.notificationType === null) {
      return live;
    }
    if (ASKING_NOTIFICATIONS.has(facts.notificationType)) {
      return this.asking(live, this.requestOf(facts, null));
    }
    if (facts.notificationType === IDLE_NOTIFICATION) {
      return this.replyEnded(live, viewed);
    }
    return live;
  }

  private replyEnded(live: LiveStatus, viewed: boolean): LiveStatus {
    return { ...live, status: viewed ? "idle" : "unread", pending: [] };
  }

  private exitStatus(
    live: LiveStatus,
    { exit, asked }: { exit: SessionExit | null; asked: boolean },
  ): SessionStatus {
    if (!asked && !live.endAnnounced && exit !== null && this.isFailure(exit)) {
      return "failed";
    }
    return isBusy(live.status) ? "idle" : live.status;
  }

  private isFailure(exit: SessionExit): boolean {
    return (
      (exit.code !== null && exit.code !== 0) ||
      exit.signal !== null ||
      exit.error !== null
    );
  }
}
