import type { AgentEvent } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { SessionStatusDomainService } from "@repo/core/modules/session/domain/services/session-status/session-status.domain-service";
import type {
  HookFacts,
  LiveStatus,
  PendingRequest,
  SessionExit,
  SessionStatus,
  StatusChange,
  ToolInFlight,
} from "@repo/core/modules/session/domain/session/session.types";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type RestingStatus = Extract<SessionStatus, "idle" | "unread" | "failed">;

interface Tool {
  toolUseId: string | null;
  toolName: string | null;
  toolInputDigest: string | null;
  agentId: string | null;
}

type Action =
  | { kind: "prompt" }
  | { kind: "tool-starts"; tool: Tool }
  | { kind: "permission"; tool: Omit<Tool, "toolUseId"> }
  | { kind: "elicitation"; agentId: string | null }
  | {
      kind: "tool-ends";
      event: "tool-ended" | "tool-failed";
      toolUseId: string | null;
      agentId: string | null;
      interrupted: boolean;
    }
  | { kind: "notification"; notice: "asks" | "waits" | null; viewed: boolean }
  | { kind: "agent-stops"; agentId: string | null }
  | { kind: "stop"; viewed: boolean }
  | { kind: "stop-failure" }
  | { kind: "session-end" }
  | { kind: "unknown-report" }
  | { kind: "started" }
  | { kind: "exited"; exit: SessionExit | null; asked: boolean }
  | { kind: "blocked" }
  | { kind: "went-on" }
  | { kind: "interrupted" }
  | { kind: "replied"; viewed: boolean }
  | { kind: "viewed"; opened: boolean }
  | { kind: "marked-unread" };

interface History {
  stored: { status: RestingStatus; markedUnread: boolean };
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "a-prompt-starts-work",
    statement:
      "a prompt makes the session working and forgets the requests of every agent",
    authority:
      'ADR-0054 "A prompt or a tool that starts makes a session working", "the next tool, a prompt or the end of the reply clears it"; ADR-0167 "They still clear the requests of every agent"',
  },
  {
    id: "a-tool-that-starts-clears-its-own-agent",
    statement:
      "a tool that starts puts the session at work, clears the requests of its own agent only, and adds one when it asks the user a question",
    authority:
      'ADR-0167 "A tool that starts clears only the requests of its own agent", "A question adds to the pending requests, as a permission request already did"',
  },
  {
    id: "a-request-waits-on-the-user",
    statement:
      "a permission request, paired with the last tool in flight of the same agent, name and input, or with the last one of the same agent when it names no tool, and an elicitation add one request to those pending",
    authority:
      'ADR-0167 "A permission request is paired with the last tool of the same agent, name and input"; ADR-0328 "ties a request that names no tool to the last one started"; ADR-0054 "a permission request, a question, an elicitation [...] makes it need input"',
  },
  {
    id: "a-tool-that-ends-clears-its-request",
    statement:
      "a tool that ends clears the request paired with it and the unpaired requests of its own agent, never puts a resting session at work, and ends a busy reply at idle when the user interrupted it",
    authority:
      'ADR-0167 "A tool that ends clears the request paired with it, and the unpaired requests of its own agent only"; ADR-0054 "A tool the user interrupted ends a working or needing-input reply at idle, and leaves any other status as it is"',
  },
  {
    id: "a-notification-speaks-only-while-working",
    statement:
      "only while the session works, a notification that asks makes it need input and one that waits ends its reply; any other notification changes nothing",
    authority:
      'ADR-0054 "a permission notification while working, makes it need input", "`idle_prompt` ends a working reply the same way [...] and never makes a session need input"; session-status spec "that neither asks nor waits changes nothing"',
  },
  {
    id: "a-subagent-that-stops-waits-no-more",
    statement:
      "a SubagentStop clears the requests of the subagent it names, and nothing when it names none; the session works again once none is left",
    authority:
      'ADR-0167 "its requests go, and a session left with none works again"; session-status spec "keeps the main agent\'s requests on a SubagentStop that names no agent"',
  },
  {
    id: "a-reply-ends-read-unread-or-failed",
    statement:
      "a Stop ends the reply idle on the viewed session and unread elsewhere, a StopFailure fails it, and both forget every request",
    authority:
      'ADR-0054 "The end of a reply is idle on the viewed session and unread elsewhere", "`StopFailure` fails it"',
  },
  {
    id: "a-process-that-ends-never-leaves-work",
    statement:
      "a SessionEnd or the end of the process takes a busy session to idle and keeps unread and failed; the process fails the session when it ends on a code other than 0, a signal or an error, unless Verdikt asked for it or SessionEnd came first since the last prompt or start",
    authority:
      'ADR-0054 "A process that ends never leaves a session working [...] unless a turn off or Verdikt asked for that end or `SessionEnd` came first; any end takes it out of working and needing input"; session-status spec "session-ended", "the end of the process"',
  },
  {
    id: "a-start-keeps-only-unread",
    statement:
      "a start keeps an unread session unread, puts any other one at idle, and forgets the last start",
    authority:
      'session-status spec "keeps unread, turns failed back to idle, and forgets the last start"',
  },
  {
    id: "a-status-report-only-ends-a-reply",
    statement:
      "an interruption takes a busy session to idle, a reply claude says is done ends a working one as a Stop would, and neither changes any other status",
    authority:
      'ADR-0060 "a working or needing-input session goes to idle [...] Any other status is left as it is", "a working session ends its reply as `Stop` would, idle on the viewed session and unread elsewhere"',
  },
  {
    id: "a-block-before-the-first-hook-needs-input",
    statement:
      "a claude blocked before its first hook since it started makes the session need input, any other report puts it back to idle, and from the first hook on neither changes anything",
    authority:
      'ADR-0258 "A `blocked` report makes a session need input as long as its `claude` has called no hook since it started", "`working`, `idle` or `done` puts the session back to idle", "from the first hook on, the hooks are the masters again and a `blocked` report changes nothing"',
  },
  {
    id: "the-mark-goes-only-when-opened",
    statement:
      "a view reads an unread session; the unread mark is set whatever the status and goes only when the user opens the session",
    authority:
      'ADR-0068 "`marked-unread` sets it in every status and leaves the status as it is; `viewed` still turns an unread session idle, and clears the mark only when it says the user opened the session; every other change keeps it"',
  },
  {
    id: "an-unknown-report-says-nothing",
    statement: "a hook report the rule does not know changes nothing",
    authority: 'session-status spec "ignores an event it does not know"',
  },
  {
    id: "a-reply-moves-when-it-starts-or-ends",
    statement:
      "a reply moved when the session went to work or came to rest, a failure aside",
    authority:
      'ADR-0054 "`last_active_at` moves when a reply starts and ends"; session-status spec "whether a reply moved"',
  },
];

const LIMITS = [
  "A tool use id is given to one tool only, as Claude Code does; a report of its end may come twice, or before its start.",
  "No history starts more than 32 tools, so the bound on the tools kept in mind is left to the hand spec.",
  "The order of the reports, those too old and the delays of a status report belong to the services that call the rule.",
].join(" ");

const QUESTION = "AskUserQuestion";
const agentId = fc.constantFrom(null, "sub-a", "sub-b");

const toolLook = fc.record({
  toolName: fc.constantFrom("Bash", "Read", QUESTION),
  toolInputDigest: fc.constantFrom("input-1", "input-2"),
  agentId,
});

interface ToolRef {
  which: number;
  known: boolean;
}

type Draft =
  | Exclude<
      Action,
      { kind: "tool-starts" } | { kind: "tool-ends" } | { kind: "permission" }
    >
  | { kind: "tool-starts"; look: Omit<Tool, "toolUseId">; readable: boolean }
  | { kind: "permission"; look: Omit<Tool, "toolUseId">; of: ToolRef }
  | {
      kind: "tool-ends";
      event: "tool-ended" | "tool-failed";
      of: ToolRef;
      interrupted: boolean;
    };

const toolRef: fc.Arbitrary<ToolRef> = fc.record({
  which: fc.nat(5),
  known: fc.oneof(
    { weight: 6, arbitrary: fc.constant(true) },
    { weight: 1, arbitrary: fc.constant(false) },
  ),
});

const exit: fc.Arbitrary<SessionExit | null> = fc.constantFrom(
  null,
  { code: 0, signal: null, error: null },
  { code: 1, signal: null, error: null },
  { code: null, signal: "SIGSEGV", error: null },
  { code: null, signal: null, error: "the pty process is gone" },
  { code: null, signal: null, error: null },
);

const draft: fc.Arbitrary<Draft> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("prompt" as const) }) },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("tool-starts" as const),
      look: toolLook,
      readable: fc.integer({ min: 0, max: 9 }).map((roll) => roll > 0),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("permission" as const),
      look: toolLook,
      of: toolRef,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("elicitation" as const),
      agentId,
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant("tool-ends" as const),
      event: fc.constantFrom("tool-ended", "tool-failed"),
      of: toolRef,
      interrupted: fc.integer({ min: 0, max: 4 }).map((roll) => roll === 0),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("notification" as const),
      notice: fc.constantFrom("asks" as const, "waits" as const, null),
      viewed: fc.boolean(),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("agent-stops" as const),
      agentId,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("stop" as const),
      viewed: fc.boolean(),
    }),
  },
  fc.record({ kind: fc.constant("stop-failure" as const) }),
  fc.record({ kind: fc.constant("session-end" as const) }),
  fc.record({ kind: fc.constant("unknown-report" as const) }),
  fc.record({ kind: fc.constant("started" as const) }),
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("exited" as const),
      exit,
      asked: fc.boolean(),
    }),
  },
  fc.record({ kind: fc.constant("blocked" as const) }),
  fc.record({ kind: fc.constant("went-on" as const) }),
  fc.record({ kind: fc.constant("interrupted" as const) }),
  fc.record({ kind: fc.constant("replied" as const), viewed: fc.boolean() }),
  fc.record({ kind: fc.constant("viewed" as const), opened: fc.boolean() }),
  fc.record({ kind: fc.constant("marked-unread" as const) }),
);

const UNREADABLE: Tool = {
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
};

function toolOf({ which, known }: ToolRef, started: readonly Tool[]): Tool {
  return known && started.length > 0
    ? (started[which % started.length] ?? UNREADABLE)
    : UNREADABLE;
}

function settled(drafts: readonly Draft[]): Action[] {
  const started: Tool[] = [];
  return drafts.map((each): Action => {
    if (each.kind === "tool-starts") {
      const tool = each.readable
        ? { ...each.look, toolUseId: `tool-${String(started.length)}` }
        : UNREADABLE;
      started.push(tool);
      return { kind: "tool-starts", tool };
    }
    if (each.kind === "permission") {
      const {
        toolName,
        toolInputDigest,
        agentId: agent,
      } = each.of.known ? toolOf(each.of, started) : each.look;
      return {
        kind: "permission",
        tool: { toolName, toolInputDigest, agentId: agent },
      };
    }
    if (each.kind === "tool-ends") {
      const { toolUseId, agentId: agent } = toolOf(each.of, started);
      return {
        kind: "tool-ends",
        event: each.event,
        toolUseId,
        agentId: agent,
        interrupted: each.interrupted,
      };
    }
    return each;
  });
}

const histories: fc.Arbitrary<History> = fc.record({
  stored: fc.record({
    status: fc.constantFrom<RestingStatus>("idle", "unread", "failed"),
    markedUnread: fc.boolean(),
  }),
  actions: fc.array(draft, { minLength: 1, maxLength: 16 }).map(settled),
});

interface ModelSession {
  busy: boolean;
  rest: RestingStatus;
  markedUnread: boolean;
  waiting: PendingRequest[];
  inFlight: Tool[];
  endAnnounced: boolean;
  starting: boolean;
  isBlocked: boolean;
  states: string[];
}

function statusOf({
  busy,
  rest,
  waiting,
  isBlocked,
}: ModelSession): SessionStatus {
  if (!busy) return rest;
  return isBlocked || waiting.length > 0 ? "needs-input" : "working";
}

function comeToRest(session: ModelSession, rest: RestingStatus): void {
  session.busy = false;
  session.rest = rest;
  session.waiting = [];
  session.isBlocked = false;
}

function goToWork(session: ModelSession): void {
  session.busy = true;
  session.isBlocked = false;
}

function pairOf(
  { inFlight }: ModelSession,
  wanted: Omit<Tool, "toolUseId">,
): string | null {
  const matches = inFlight.filter(
    (tool) =>
      tool.agentId === wanted.agentId &&
      (wanted.toolName === null ||
        (tool.toolName === wanted.toolName &&
          tool.toolInputDigest === wanted.toolInputDigest)),
  );
  return matches.at(-1)?.toolUseId ?? null;
}

function isFailure(ended: SessionExit | null): boolean {
  if (ended === null) return false;
  return (
    ended.signal !== null || ended.error !== null || (ended.code ?? 0) !== 0
  );
}

const MODEL: Handlers<Action, ModelSession, void> = {
  prompt: (session) => {
    if (session.waiting.length > 0) {
      session.states.push("a prompt over pending requests");
    }
    goToWork(session);
    session.waiting = [];
    session.endAnnounced = false;
  },
  "tool-starts": (session, { tool }) => {
    session.inFlight.push(tool);
    session.waiting = session.waiting.filter(
      (request) => request.agentId !== tool.agentId,
    );
    if (session.waiting.length > 0) {
      session.states.push("a tool starts while another agent waits");
    }
    if (tool.toolName === QUESTION) {
      session.waiting.push({
        toolUseId: tool.toolUseId,
        agentId: tool.agentId,
      });
    }
    goToWork(session);
  },
  permission: (session, { tool }) => {
    const toolUseId = pairOf(session, tool);
    session.states.push(
      toolUseId === null ? "an unpaired request" : "a paired request",
    );
    goToWork(session);
    session.waiting.push({ toolUseId, agentId: tool.agentId });
  },
  elicitation: (session, action) => {
    goToWork(session);
    session.waiting.push({ toolUseId: null, agentId: action.agentId });
  },
  "tool-ends": (session, action) => {
    if (action.toolUseId !== null) {
      session.inFlight = session.inFlight.filter(
        (tool) => tool.toolUseId !== action.toolUseId,
      );
    }
    if (!session.busy) {
      session.states.push("a tool ends at rest");
      return;
    }
    if (action.interrupted) {
      session.states.push("a tool the user interrupted");
      comeToRest(session, "idle");
      return;
    }
    session.isBlocked = false;
    const before = session.waiting.length;
    session.waiting = session.waiting.filter((request) =>
      request.toolUseId === null
        ? request.agentId !== action.agentId
        : request.toolUseId !== action.toolUseId,
    );
    if (before > 0) {
      session.states.push(
        session.waiting.length === 0
          ? "a tool ends and answers the last request"
          : "a tool ends while a request still waits",
      );
    }
  },
  notification: (session, action) => {
    if (statusOf(session) !== "working") {
      session.states.push("a notification while not working");
      return;
    }
    if (action.notice === "asks") {
      session.waiting.push({ toolUseId: null, agentId: null });
    }
    if (action.notice === "waits") {
      session.states.push("a notice that it waits ends a reply");
      comeToRest(session, action.viewed ? "idle" : "unread");
    }
  },
  "agent-stops": (session, action) => {
    if (action.agentId === null) return;
    session.isBlocked = false;
    const before = session.waiting.length;
    session.waiting = session.waiting.filter(
      (request) => request.agentId !== action.agentId,
    );
    if (session.waiting.length < before) {
      session.states.push("a subagent stops with its requests");
    }
  },
  stop: (session, action) => {
    comeToRest(session, action.viewed ? "idle" : "unread");
  },
  "stop-failure": (session) => {
    comeToRest(session, "failed");
  },
  "session-end": (session) => {
    comeToRest(session, session.busy ? "idle" : session.rest);
    session.endAnnounced = true;
  },
  "unknown-report": () => undefined,
  started: (session) => {
    comeToRest(session, statusOf(session) === "unread" ? "unread" : "idle");
    session.inFlight = [];
    session.endAnnounced = false;
    session.starting = true;
  },
  exited: (session, action) => {
    const failed = isFailure(action.exit);
    if (failed && action.asked) session.states.push("a failed end asked for");
    if (failed && !action.asked && session.endAnnounced) {
      session.states.push("a failed end after SessionEnd");
    }
    if (failed && !action.asked && !session.endAnnounced) {
      session.states.push("a process that fails");
      comeToRest(session, "failed");
    } else {
      comeToRest(session, session.busy ? "idle" : session.rest);
    }
    session.inFlight = [];
    session.starting = false;
  },
  blocked: (session) => {
    if (!session.starting) {
      session.states.push("blocked after a hook");
      return;
    }
    session.states.push("blocked before its first hook");
    session.busy = true;
    session.isBlocked = true;
  },
  "went-on": (session) => {
    if (!session.isBlocked || !session.starting) return;
    session.states.push("went on after a block");
    comeToRest(session, "idle");
  },
  interrupted: (session) => {
    if (session.busy) comeToRest(session, "idle");
  },
  replied: (session, action) => {
    if (statusOf(session) === "working") {
      session.states.push("a lost Stop");
      comeToRest(session, action.viewed ? "idle" : "unread");
    }
  },
  viewed: (session, action) => {
    if (!session.busy && session.rest === "unread") session.rest = "idle";
    if (action.opened) session.markedUnread = false;
  },
  "marked-unread": (session) => {
    if (session.busy) session.states.push("marked while busy");
    session.markedUnread = true;
  },
};

const HOOKS: ReadonlySet<Action["kind"]> = new Set([
  "prompt",
  "tool-starts",
  "permission",
  "elicitation",
  "tool-ends",
  "notification",
  "agent-stops",
  "stop",
  "stop-failure",
  "session-end",
  "unknown-report",
]);

interface Simulation {
  observations: Observation[];
  states: string[];
  session: Omit<ModelSession, "states">;
}

function simulate({ stored, actions }: History): Simulation {
  const session: ModelSession = {
    busy: false,
    rest: stored.status,
    markedUnread: stored.markedUnread,
    waiting: [],
    inFlight: [],
    endAnnounced: false,
    starting: false,
    isBlocked: false,
    states: [],
  };
  const observations = actions.flatMap((action): Observation[] => {
    const wasBusy = session.busy;
    if (HOOKS.has(action.kind)) session.starting = false;
    dispatch(MODEL, { subject: session, action });
    const status = statusOf(session);
    return [
      {
        checkpoint: action.kind,
        value: {
          status,
          markedUnread: session.markedUnread,
          pending: [...session.waiting],
        },
      },
      {
        checkpoint: "reply-moved",
        value: wasBusy !== session.busy && status !== "failed",
      },
    ];
  });
  const { states, ...rest } = session;
  return { observations, states, session: rest };
}

const NO_FACTS: HookFacts = {
  permissionMode: null,
  conversationId: null,
  conversationFile: null,
  conversationCleared: false,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
  asksUser: false,
  waitsForUser: false,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
  signInCommand: null,
  promptId: null,
  skillCall: null,
  typedSkills: [],
  switchedModel: null,
  effortLevel: null,
  workflowRunId: null,
  workflowScriptPath: null,
  workflowRunning: false,
};

function report(
  event: AgentEvent,
  { viewed = false, ...facts }: Partial<HookFacts> & { viewed?: boolean } = {},
): StatusChange {
  return { kind: "report", event, facts: { ...NO_FACTS, ...facts }, viewed };
}

const CHANGE: Handlers<Action, null, StatusChange> = {
  prompt: () => report("prompt-submitted"),
  "tool-starts": (_, { tool }) =>
    report("tool-started", {
      ...tool,
      asksUser: tool.toolName === QUESTION,
    }),
  permission: (_, { tool }) => report("permission-asked", tool),
  elicitation: (_, action) =>
    report("answer-asked", { agentId: action.agentId }),
  "tool-ends": (_, action) =>
    report(action.event, {
      toolUseId: action.toolUseId,
      agentId: action.agentId,
      interrupted: action.interrupted,
    }),
  notification: (_, action) =>
    report("notified", {
      asksUser: action.notice === "asks",
      waitsForUser: action.notice === "waits",
      viewed: action.viewed,
    }),
  "agent-stops": (_, action) =>
    report("subagent-ended", { agentId: action.agentId }),
  stop: (_, action) => report("reply-ended", { viewed: action.viewed }),
  "stop-failure": () => report("reply-failed"),
  "session-end": () => report("session-ended"),
  "unknown-report": () => report("model-switched"),
  started: () => ({ kind: "started" }),
  exited: (_, action) => ({
    kind: "exited",
    exit: action.exit,
    asked: action.asked,
  }),
  blocked: () => ({ kind: "blocked" }),
  "went-on": () => ({ kind: "went-on" }),
  interrupted: () => ({ kind: "interrupted" }),
  replied: (_, action) => ({ kind: "replied", viewed: action.viewed }),
  viewed: (_, action) => ({ kind: "viewed", opened: action.opened }),
  "marked-unread": () => ({ kind: "marked-unread" }),
};

function driverWith(rule: SessionStatusDomainService): Driver<History> {
  return ({ stored, actions }, observe) => {
    let live: LiveStatus = {
      ...stored,
      pending: [],
      tools: [],
      endAnnounced: false,
      starting: false,
    };
    for (const action of actions) {
      const next = rule.next(live, dispatch(CHANGE, { subject: null, action }));
      observe(action.kind, {
        status: next.status,
        markedUnread: next.markedUnread,
        pending: next.pending,
      });
      observe("reply-moved", rule.replyMoved(live.status, next.status));
      live = next;
    }
  };
}

class ClearsEveryAgentsRequests extends SessionStatusDomainService {
  public override next(live: LiveStatus, change: StatusChange): LiveStatus {
    return change.kind === "report" && change.event === "tool-started"
      ? super.next({ ...live, pending: [] }, change)
      : super.next(live, change);
  }
}

class ForgetsTheAnnouncedEnd extends SessionStatusDomainService {
  public override next(live: LiveStatus, change: StatusChange): LiveStatus {
    return super.next({ ...live, endAnnounced: false }, change);
  }
}

class PairsWithTheFirstTool extends SessionStatusDomainService {
  public override next(live: LiveStatus, change: StatusChange): LiveStatus {
    const tools: readonly ToolInFlight[] = live.tools.toReversed();
    return change.kind === "report" && change.event === "permission-asked"
      ? { ...super.next({ ...live, tools }, change), tools: live.tools }
      : super.next(live, change);
  }
}

const BASH: Omit<Tool, "toolUseId"> = {
  toolName: "Bash",
  toolInputDigest: "input-1",
  agentId: null,
};

const ORACLE: Oracle<History> = {
  name: "session status",
  owns: [
    "packages/core/src/modules/session/domain/services/session-status/session-status.domain-service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    prompt: "a-prompt-starts-work",
    "tool-starts": "a-tool-that-starts-clears-its-own-agent",
    permission: "a-request-waits-on-the-user",
    elicitation: "a-request-waits-on-the-user",
    "tool-ends": "a-tool-that-ends-clears-its-request",
    notification: "a-notification-speaks-only-while-working",
    "agent-stops": "a-subagent-that-stops-waits-no-more",
    stop: "a-reply-ends-read-unread-or-failed",
    "stop-failure": "a-reply-ends-read-unread-or-failed",
    "session-end": "a-process-that-ends-never-leaves-work",
    exited: "a-process-that-ends-never-leaves-work",
    started: "a-start-keeps-only-unread",
    interrupted: "a-status-report-only-ends-a-reply",
    replied: "a-status-report-only-ends-a-reply",
    viewed: "the-mark-goes-only-when-opened",
    blocked: "a-block-before-the-first-hook-needs-input",
    "went-on": "a-block-before-the-first-hook-needs-input",
    "marked-unread": "the-mark-goes-only-when-opened",
    "unknown-report": "an-unknown-report-says-nothing",
    "reply-moved": "a-reply-moves-when-it-starts-or-ends",
  },
  histories,
  constructed: {
    "two equal tools in flight, the last one asks, then the first one ends": {
      stored: { status: "idle", markedUnread: false },
      actions: [
        { kind: "prompt" },
        { kind: "tool-starts", tool: { ...BASH, toolUseId: "tool-0" } },
        { kind: "tool-starts", tool: { ...BASH, toolUseId: "tool-1" } },
        { kind: "permission", tool: BASH },
        {
          kind: "tool-ends",
          event: "tool-ended",
          toolUseId: "tool-0",
          agentId: null,
          interrupted: false,
        },
        {
          kind: "tool-ends",
          event: "tool-ended",
          toolUseId: "tool-1",
          agentId: null,
          interrupted: false,
        },
        { kind: "stop", viewed: false },
      ],
    },
    "a report too large to read ends no tool in flight": {
      stored: { status: "idle", markedUnread: false },
      actions: [
        { kind: "tool-starts", tool: { ...BASH, toolUseId: "tool-0" } },
        {
          kind: "tool-ends",
          event: "tool-ended",
          toolUseId: null,
          agentId: null,
          interrupted: false,
        },
        { kind: "permission", tool: BASH },
      ],
    },
    "one of two tools ends, then the other one asks": {
      stored: { status: "idle", markedUnread: false },
      actions: [
        { kind: "tool-starts", tool: { ...BASH, toolUseId: "tool-0" } },
        {
          kind: "tool-starts",
          tool: { ...BASH, toolName: "Read", toolUseId: "tool-1" },
        },
        {
          kind: "tool-ends",
          event: "tool-ended",
          toolUseId: "tool-1",
          agentId: null,
          interrupted: false,
        },
        { kind: "permission", tool: BASH },
      ],
    },
    "an end announced, a new start, then a crash": {
      stored: { status: "idle", markedUnread: false },
      actions: [
        { kind: "session-end" },
        { kind: "started" },
        {
          kind: "exited",
          exit: { code: 1, signal: null, error: null },
          asked: false,
        },
      ],
    },
    "blocked at two questions, then a prompt, then blocked again": {
      stored: { status: "unread", markedUnread: false },
      actions: [
        { kind: "started" },
        { kind: "blocked" },
        { kind: "went-on" },
        { kind: "blocked" },
        { kind: "prompt" },
        { kind: "blocked" },
        { kind: "went-on" },
      ],
    },
    "an end announced, then a new prompt and a crash": {
      stored: { status: "unread", markedUnread: true },
      actions: [
        { kind: "session-end" },
        {
          kind: "exited",
          exit: { code: 1, signal: null, error: null },
          asked: false,
        },
        { kind: "prompt" },
        {
          kind: "exited",
          exit: { code: 1, signal: null, error: null },
          asked: false,
        },
        { kind: "started" },
        { kind: "viewed", opened: true },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(new SessionStatusDomainService()),
  reach: {
    states: [
      "a prompt over pending requests",
      "a tool starts while another agent waits",
      "an unpaired request",
      "a paired request",
      "a tool ends at rest",
      "a tool the user interrupted",
      "a tool ends and answers the last request",
      "a tool ends while a request still waits",
      "a notification while not working",
      "a notice that it waits ends a reply",
      "a subagent stops with its requests",
      "a failed end asked for",
      "a failed end after SessionEnd",
      "a process that fails",
      "a lost Stop",
      "marked while busy",
      "blocked before its first hook",
      "blocked after a hook",
      "went on after a block",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a tool that clears the requests of every agent",
      laws: ["a-tool-that-starts-clears-its-own-agent"],
      driver: driverWith(new ClearsEveryAgentsRequests()),
    },
    {
      name: "a crash told after the session announced its end",
      laws: ["a-process-that-ends-never-leaves-work"],
      driver: driverWith(new ForgetsTheAnnouncedEnd()),
    },
    {
      name: "a permission request paired with the first equal tool",
      laws: ["a-request-waits-on-the-user"],
      driver: driverWith(new PairsWithTheFirstTool()),
    },
  ],
};

oracleSuite(ORACLE);

const CRASH: SessionExit = { code: 1, signal: null, error: null };
const FIRST_TOOL: ToolRef = { which: 0, known: true };
const SECOND_TOOL: ToolRef = { which: 1, known: true };
const NO_TOOL: ToolRef = { which: 0, known: false };

function liveAfter({ stored, actions }: History): LiveStatus {
  const rule = new SessionStatusDomainService();
  return actions.reduce<LiveStatus>(
    (live, action) =>
      rule.next(live, dispatch(CHANGE, { subject: null, action })),
    { ...stored, pending: [], tools: [], endAnnounced: false, starting: false },
  );
}

exhaustiveSuite<History, History["stored"], Draft>(ORACLE, {
  starts: {
    idle: { status: "idle", markedUnread: false },
    "unread and marked": { status: "unread", markedUnread: true },
    failed: { status: "failed", markedUnread: false },
  },
  actions: {
    prompt: { kind: "prompt" },
    "a tool starts": { kind: "tool-starts", look: BASH, readable: true },
    "a tool of a subagent starts": {
      kind: "tool-starts",
      look: { ...BASH, agentId: "sub-a" },
      readable: true,
    },
    "a question starts": {
      kind: "tool-starts",
      look: { ...BASH, toolName: QUESTION },
      readable: true,
    },
    "an unreadable tool starts": {
      kind: "tool-starts",
      look: BASH,
      readable: false,
    },
    "the first tool asks": { kind: "permission", look: BASH, of: FIRST_TOOL },
    "the second tool asks": {
      kind: "permission",
      look: BASH,
      of: SECOND_TOOL,
    },
    "an unseen tool asks": {
      kind: "permission",
      look: { ...BASH, toolInputDigest: "input-2" },
      of: NO_TOOL,
    },
    "an elicitation": { kind: "elicitation", agentId: null },
    "an elicitation of a subagent": { kind: "elicitation", agentId: "sub-a" },
    "the first tool ends": {
      kind: "tool-ends",
      event: "tool-ended",
      of: FIRST_TOOL,
      interrupted: false,
    },
    "the second tool fails": {
      kind: "tool-ends",
      event: "tool-failed",
      of: SECOND_TOOL,
      interrupted: false,
    },
    "an unreadable tool ends": {
      kind: "tool-ends",
      event: "tool-ended",
      of: NO_TOOL,
      interrupted: false,
    },
    "the first tool is interrupted": {
      kind: "tool-ends",
      event: "tool-failed",
      of: FIRST_TOOL,
      interrupted: true,
    },
    "a notification that asks": {
      kind: "notification",
      notice: "asks",
      viewed: true,
    },
    "a notification of idle": {
      kind: "notification",
      notice: "waits",
      viewed: false,
    },
    "a notification of idle, viewed": {
      kind: "notification",
      notice: "waits",
      viewed: true,
    },
    "another notification": {
      kind: "notification",
      notice: null,
      viewed: true,
    },
    "a subagent stops": { kind: "agent-stops", agentId: "sub-a" },
    "an unnamed subagent stops": { kind: "agent-stops", agentId: null },
    stop: { kind: "stop", viewed: false },
    "stop, viewed": { kind: "stop", viewed: true },
    "stop on a failure": { kind: "stop-failure" },
    "the session ends": { kind: "session-end" },
    "an unknown report": { kind: "unknown-report" },
    "the process starts": { kind: "started" },
    "the process ends": {
      kind: "exited",
      exit: { ...CRASH, code: 0 },
      asked: false,
    },
    "the process crashes": { kind: "exited", exit: CRASH, asked: false },
    "the process is stopped": {
      kind: "exited",
      exit: { code: null, signal: "SIGTERM", error: null },
      asked: true,
    },
    "the process is gone": { kind: "exited", exit: null, asked: false },
    "blocked at a question": { kind: "blocked" },
    "went on": { kind: "went-on" },
    interrupted: { kind: "interrupted" },
    replied: { kind: "replied", viewed: false },
    "replied, viewed": { kind: "replied", viewed: true },
    viewed: { kind: "viewed", opened: false },
    opened: { kind: "viewed", opened: true },
    "marked unread": { kind: "marked-unread" },
  },
  history: ({ start, actions }) => ({
    stored: start,
    actions: settled(actions),
  }),
  admissible: null,
  state: {
    model: (history) => ({
      session: simulate(history).session,
      started: history.actions.flatMap((action) =>
        action.kind === "tool-starts" ? [action.tool] : [],
      ),
      live: liveAfter(history),
    }),
    observed: (trace) => ({ last: trace.at(-2)?.value ?? null }),
  },
});
