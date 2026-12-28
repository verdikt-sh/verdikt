import {
  AGENT_NAMES,
  type AgentName,
  AGENT_BEFORE_NAMES,
} from "@repo/core/modules/session/domain/session/agent.catalog";
import {
  type ResumedConversation,
  type SessionChoices,
  SessionAggregate,
  type SessionProps,
} from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  SESSION_EFFORTS,
  SESSION_PERMISSION_MODES,
  SESSION_STATUSES,
  type SessionRetitling,
  type SessionState,
  type SessionStatus,
  type StepStart,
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
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import { titleRule } from "@repo/core/test-utils/title-rule";
import * as fc from "fast-check";

type Action =
  | { kind: "turn"; state: SessionState; at: number }
  | { kind: "archive"; at: number }
  | { kind: "restore"; at: number }
  | { kind: "start"; at: number }
  | { kind: "active"; at: number }
  | { kind: "consumePrompt"; at: number }
  | { kind: "mark"; status: SessionStatus; at: number }
  | { kind: "markUnread"; markedUnread: boolean; at: number }
  | { kind: "converse"; conversationId: string; at: number }
  | { kind: "locate"; file: string; at: number }
  | { kind: "rename"; title: string; at: number }
  | { kind: "shortened"; printed: string; at: number }
  | { kind: "shorten"; printed: string; at: number }
  | { kind: "prepareStep"; step: StepStart; at: number }
  | { kind: "resumeConversation"; resumed: ResumedConversation; at: number };

interface History {
  prompt: string;
  choices: SessionChoices;
  laneId: string | null;
  createdAt: number;
  step: { start: StepStart; at: number } | null;
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "created-on-idle-and-never-started",
    statement:
      "a new session is on, idle, unmarked, never started, not archived, with no conversation file, no resumed conversation, no pending prompt and no step, talks to the task's agent, holds the choices and the session lane it was given, and was created, last changed and last active at its creation",
    authority:
      'session.aggregate.spec "starts on, never started, titled by the first line of its prompt that is not blank", "starts idle, …", "starts with no unread mark, …", "knows no conversation file until Claude Code reports one, …"; SessionAggregate.archive spec "is not archived when it is made"; ADR-0227 "any other session takes the task\'s agent, Claude"; session GLOSSARY "Session lane"',
  },
  {
    id: "titled-by-the-first-line",
    statement:
      "the title is the first line that is not blank, trimmed, cut at 120 characters with an ellipsis at the end of a word, or in a word that fills more than half of it, of the prompt, then the title its step gives or that line of its pending prompt, then of the user's rename, or the short title it took; its wording is its id, its task and its title",
    authority:
      'session GLOSSARY "Title"; ADR-0187 "When a session is prepared for a step, its title becomes the first line of its pending prompt [...] The title stays once the first start consumes that prompt"; ADR-0248 "A workflow step titles its session"; title spec "stops at the end of a word and says it was cut", "cuts a word that fills the whole title"; session.aggregate.spec "cuts its title at 120 characters, never in the middle of a word", "gives its wording: its title, without its prompts"; sdk renameSessionInputSchema, which trims a title, so a title that ended with a space would change when it is saved unchanged',
  },
  {
    id: "prepared-for-its-step",
    statement:
      "a session prepared for a step, whatever happened to it before, holds the step run's seq, the step's pending prompt, step instruction, environment, agent, model and effort, keeps its session lane, is titled by that prompt, and keeps its permission mode and fast mode",
    authority:
      'ADR-0175 "with the step\'s model, effort and prompt, the previous session\'s permission mode and fast mode, and the step as its first start: its pending prompt `/<skill> <argument>` and its step instruction"; session GLOSSARY "Step start"; ADR-0187 "When a session is prepared for a step, its title becomes the first line of its pending prompt"; session-start spec "resumes the conversation with the step\'s prompt last, after --", which prepares a started session; ADR-0227 "a session made for a step takes the step\'s agent"; ADR-0224 "A skill session stores these values when its step creates it"; session GLOSSARY "Session lane": "for its whole life"',
  },
  {
    id: "goes-on-from-a-resumed-conversation",
    statement:
      "a session that reuses a conversation takes its id as its own, one that forks it keeps its own id, and both keep the conversation they went on from, so the two are told apart by whether it equals their own; the conversation a session goes on from outlives every move to another conversation",
    authority:
      'ADR-0210 "A `reuse` session takes the conversation id of the session before", "A `fork` session has its own new conversation id", "The session keeps the conversation it went on from in a new column, `resumed_conversation_id`; reuse and fork are told apart by whether it equals the session\'s own conversation id"',
  },
  {
    id: "turns-only-when-it-changes",
    statement:
      "turning a session to a state changes it and tells so only when the state differs, and never turns an archived session on, while an archived session can still turn off",
    authority:
      'session.aggregate.spec "turns off and on, and tells when nothing changed", "cannot be turned on while it is archived, but can be turned off"; ADR-0089 "`SessionAggregate.turn("on")` is refused while it is archived"',
  },
  {
    id: "archive-is-a-date-beside-the-state",
    statement:
      "archiving dates a session that is not archived and keeps its state; archiving it again changes nothing; restoring clears the date of an archived session and changes nothing on one that is not",
    authority:
      'ADR-0089 "An archived session holds a date only, the local `archived_at`, and its `state` stays `on` or `off`"; session GLOSSARY "archiving it again changes nothing"; SessionAggregate.archive spec "is archived at a date and keeps its state", "changes nothing when it is archived already", "is restored without its date, …", "changes nothing when it is restored and was not archived"',
  },
  {
    id: "archived-is-never-on",
    statement:
      "a session is on exactly when its state is on and it is not archived",
    authority:
      'SessionAggregate.archive spec "is not on while it is archived, even when its state stays on"; session GLOSSARY "Archived": "stays off until the user restores it"',
  },
  {
    id: "a-start-makes-it-started-and-active",
    statement:
      "a start makes the session started and active at its instant and the first one dates its first start for good; a reply that starts or ends makes it active and leaves both",
    authority:
      'session.aggregate.spec "is started, and active, once a start went through", "is active again when a reply starts or ends"; ADR-0243 "A step reads only the summaries written since its session first started [...] The limit is the first start of the session and not its creation"',
  },
  {
    id: "a-start-consumes-the-pending-prompt",
    statement:
      "consuming the pending prompt clears it and tells so, and tells nothing changed when none is pending",
    authority:
      'ADR-0160 "The start consumes the pending prompt, so a later resume passes none"; session GLOSSARY "the new session\'s first start consumes the pending prompt"; SessionWriteService "SessionChange = (session, at) => boolean", which saves a session only when its change says so',
  },
  {
    id: "status-and-unread-mark-stand-apart",
    statement:
      "marking a status sets it and tells whether it changed, leaving the unread mark; setting the unread mark sets it whatever the status and tells whether it changed, leaving the status",
    authority:
      'ADR-0068 "The mark is a boolean the host keeps beside the status, never a status"; session.aggregate.spec "starts idle, takes a new status, and tells when nothing changed", "starts with no unread mark, takes one whatever its status, and tells when nothing changed"',
  },
  {
    id: "follows-its-conversation",
    statement:
      "a session follows the conversation Claude Code moved to, forgetting its conversation file only when it moved, and keeps the conversation file last reported; each tells whether it changed",
    authority:
      'session.aggregate.spec "follows the conversation Claude Code moved to, and tells when it did not move", "knows no conversation file until Claude Code reports one, then keeps the one it last reported", "forgets the conversation file once Claude Code moves to another conversation, and keeps it when it stays"',
  },
  {
    id: "renamed-by-the-rule-of-a-title",
    statement:
      "a rename takes the title rule of what the user wrote, and is ignored when that is empty or the title the session already has, a step's session included",
    authority:
      'session.aggregate.spec "takes the title the user wrote, by the rule of a title", "ignores the rename %j, empty or the title it already has"; ADR-0187 "A rename by the user still changes a step\'s session"',
  },
  {
    id: "tells-the-short-title-of-its-prompt",
    statement:
      "the short title of a print is its first line that is not blank, its final periods and the one pair of quotes around the whole of it dropped, matching or not, with the spaces beside them, by the title rule; quotes that open or close a part of it only are its own words and stay, which is so when the quote that opens it closes before another part is quoted, a quote inside a pair of another kind telling nothing; a session tells it from the title line of its prompt, and tells none when it is empty or that very line, changing nothing",
    authority:
      'SessionAggregate.shorten spec "takes %j as the short title %j", "ignores the empty print %j", "still tells the short title of its prompt once renamed, and changes nothing", "tells no short title for the print %j", "keeps the quotes of the print %j, …"; SessionTitleService TITLE_INSTRUCTION "built from the message\'s own words [...] without quotes and without a final period", "A message that is already six words or fewer can be its own title"',
  },
  {
    id: "shortens-only-the-prompt-line-of-a-session-not-made-for-a-step",
    statement:
      "a session takes the short title its prompt tells only while it was made for no step and its title is still the title line of its prompt",
    authority:
      'session GLOSSARY "writes it while the title is still that line and the session is not made for a step"; ADR-0187 "A session made for a step never takes a short title"; SessionAggregate.shorten spec "never shortens a title the user renamed", "never shortens a title that is no longer the first line of its prompt"',
  },
  {
    id: "short-title-for-sessions-not-made-for-later-steps",
    statement:
      "a session takes a short title only when it was made for no step, and asks for one when it was made for no step, or for the first step a session plays, whose prompt is the text of the launch and not its pending prompt, unless its prompt is only a command; it is asked while the pending prompt is still there",
    authority:
      'ADR-0248 "A prompt that is only a command asks for no short title"; ADR-0187 "For the first step\'s session, `SessionTitleService` still asks Claude Code for the short title of its prompt [...] but the session keeps its step\'s title. A later step\'s session asks for none: its prompt is its pending prompt, which titles no task"; session GLOSSARY "Short title"',
  },
  {
    id: "waits-for-its-step-start",
    statement:
      "a session waits for its first start exactly while it is made for a step, the first one included, and still holds its pending prompt",
    authority:
      'ADR-0242 "The host starts every step\'s session, the first one included. On each change of a flow run, the terminal module looks whether the session of a running step still waits for its first start"; session GLOSSARY "Step start"',
  },
  {
    id: "every-change-is-dated",
    statement:
      "a command that tells it changed nothing, or a query, leaves the last change; any other command dates it at its instant, even when the clock went back since",
    authority:
      'session.aggregate.spec and SessionAggregate.archive spec: each "tells when nothing changed" case keeps `updatedAt` at the creation, each change moves it to its instant; SessionWriteService, which hands each change the instant of the clock and compares it with nothing',
  },
];

const LIMITS = [
  "A prompt is never blank: the sdk's sessionPromptSchema trims it and refuses an empty one, the composer does not send one, and a flow's title and prompts start with a slash or are such a prompt.",
  "The services that call the session (refusals of a start, a turn or a rename, events, persistence) and the entity base's equals are out of reach.",
].join(" ");

const ID = "session-1";
const TASK = "task-1";
const FIRST_CONVERSATION = "conversation-a";
const CONVERSATIONS = [FIRST_CONVERSATION, "conversation-b", "conversation-c"];
const FILES = ["/claude/a.jsonl", "/claude/b.jsonl"];
const TITLE_LENGTH = 120;
const QUOTES: readonly (readonly [string, string])[] = [
  ['"', '"'],
  ["'", "'"],
  ["`", "`"],
  ["“", "”"],
  ["‘", "’"],
  ["«", "»"],
];
const QUOTE_KINDS = ['"“”', "'‘’", "`", "«»"];
const OPENING = QUOTES.map(([open]) => open);
const CLOSING = QUOTES.map(([, close]) => close);
const KNOWN_LINES = ["Fix the login", "Login crash", "/review the login"];

const WORD_CHARS = ["a", "b", "z", "é", "😀", ".", "-", "/", "'"];
const TOKEN_CHARS = ["x", "y", "é", "😀", ".", " "];

const word = fc
  .array(fc.constantFrom(...WORD_CHARS), { minLength: 1, maxLength: 6 })
  .map((chars) => chars.join(""));

const phrase = fc
  .array(word, { minLength: 1, maxLength: 8 })
  .map((words) => words.join(" "));

const token = fc
  .array(fc.constantFrom(...TOKEN_CHARS), {
    minLength: TITLE_LENGTH - 10,
    maxLength: TITLE_LENGTH + 15,
  })
  .map((chars) => chars.join(""));

const core = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...KNOWN_LINES) },
  { weight: 3, arbitrary: phrase },
  { weight: 2, arbitrary: token },
);

const blank = fc.constantFrom("", " ", "  \t");

const rest = fc.oneof(
  fc.constant(""),
  fc.tuple(blank, core).map(([lead, line]) => `\n${lead}${line}`),
);

const blankText = fc
  .array(blank, { minLength: 1, maxLength: 3 })
  .map((lines) => lines.join("\n"));

const text = fc
  .record({
    blanks: fc.array(blank, { maxLength: 2 }),
    indent: blank,
    line: core,
    trailing: blank,
    rest,
  })
  .map(({ blanks, indent, line, trailing, rest: after }) =>
    [...blanks, `${indent}${line}${trailing}${after}`].join("\n"),
  );

const space = fc.constantFrom("", "", " ", "\u00a0");

const periods = fc.constantFrom("", "", ".", "...");

const quotes = fc.oneof(
  { weight: 3, arbitrary: fc.constant<readonly [string, string]>(["", ""]) },
  { weight: 6, arbitrary: fc.constantFrom(...QUOTES) },
  {
    weight: 1,
    arbitrary: fc.tuple(
      fc.constantFrom(...OPENING),
      fc.constantFrom(...CLOSING),
    ),
  },
);

const quotedWord = fc
  .tuple(fc.constantFrom(...QUOTES), fc.constantFrom("A", "getUser", "a b"))
  .map(([[open, close], name]) => `${open}${name}${close}`);

const quotingPhrase = fc
  .tuple(
    quotedWord,
    fc.constantFrom("overlaps", "returns", "users' to", '5"', "Don't"),
    quotedWord,
    fc.constantFrom("", " page"),
  )
  .map(
    ([first, between, second, end]) => `${first} ${between} ${second}${end}`,
  );

const wordedPrint = fc
  .record({
    blanks: fc.array(blank, { maxLength: 2 }),
    indent: blank,
    quotes,
    before: space,
    line: fc.oneof(
      { weight: 5, arbitrary: core },
      { weight: 2, arbitrary: quotingPhrase },
      { weight: 1, arbitrary: fc.constant("") },
    ),
    inside: fc.tuple(space, periods, space),
    outside: fc.tuple(space, periods),
    trailing: blank,
    rest,
  })
  .map((print) => {
    const [open, close] = print.quotes;
    const quoted = `${open}${print.before}${print.line}${print.inside.join("")}${close}`;
    return [
      ...print.blanks,
      `${print.indent}${quoted}${print.outside.join("")}${print.trailing}${print.rest}`,
    ].join("\n");
  });

const printed = fc.oneof(
  { weight: 6, arbitrary: wordedPrint },
  { weight: 1, arbitrary: blankText },
);

const effort = fc.constantFrom(...SESSION_EFFORTS);

const LANES = ["lane-1", "lane-2"];

const stepStart: fc.Arbitrary<StepStart> = fc.record({
  seq: fc.nat(2),
  title: fc.option(fc.constant("/plan the login"), { nil: null }),
  prompt: text,
  model: fc.constantFrom("opus", "sonnet"),
  effort,
  instruction: fc.option(fc.constant("Write the plan."), { nil: null }),
  conversation: fc.constant({ kind: "new" }),
  environment: fc.constantFrom<Record<string, string>>(
    {},
    { VERDIKT_RUN: "r1", VERDIKT_STEP: "review" },
  ),
  agent: fc.constantFrom(...AGENT_NAMES),
});

type Untimed<A> = A extends Action ? Omit<A, "at"> : never;

const untimedAction: fc.Arbitrary<Untimed<Action>> = fc.oneof(
  fc.record({
    kind: fc.constant("turn" as const),
    state: fc.constantFrom<SessionState>("on", "off"),
  }),
  fc.record({ kind: fc.constant("archive" as const) }),
  fc.record({ kind: fc.constant("restore" as const) }),
  fc.record({ kind: fc.constant("start" as const) }),
  fc.record({ kind: fc.constant("active" as const) }),
  fc.record({ kind: fc.constant("consumePrompt" as const) }),
  fc.record({
    kind: fc.constant("mark" as const),
    status: fc.constantFrom(...SESSION_STATUSES),
  }),
  fc.record({
    kind: fc.constant("markUnread" as const),
    markedUnread: fc.boolean(),
  }),
  fc.record({
    kind: fc.constant("converse" as const),
    conversationId: fc.constantFrom(...CONVERSATIONS),
  }),
  fc.record({
    kind: fc.constant("locate" as const),
    file: fc.constantFrom(...FILES),
  }),
  fc.record({
    kind: fc.constant("rename" as const),
    title: fc.oneof(
      { weight: 6, arbitrary: text },
      { weight: 1, arbitrary: blankText },
    ),
  }),
  fc.record({ kind: fc.constant("shortened" as const), printed }),
  fc.record({ kind: fc.constant("shorten" as const), printed }),
  fc.record({ kind: fc.constant("prepareStep" as const), step: stepStart }),
  fc.record({
    kind: fc.constant("resumeConversation" as const),
    resumed: fc.record({
      kind: fc.constantFrom("reuse" as const, "fork" as const),
      conversationId: fc.constantFrom(...CONVERSATIONS),
    }),
  }),
);

const delta = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 1, max: 1000 }) },
  { weight: 1, arbitrary: fc.constant(0) },
  { weight: 1, arbitrary: fc.integer({ min: -1000, max: -1 }) },
);

const histories: fc.Arbitrary<History> = fc
  .record({
    prompt: text,
    choices: fc.record({
      model: fc.constantFrom("opus", "sonnet"),
      effort,
      permissionMode: fc.constantFrom(...SESSION_PERMISSION_MODES),
      fastMode: fc.boolean(),
    }),
    laneId: fc.option(fc.constantFrom(...LANES), { nil: null }),
    createdAt: fc.integer({ min: 0, max: 1_000_000 }),
    step: fc.option(fc.record({ start: stepStart, after: delta }), {
      nil: null,
    }),
    actions: fc.array(fc.tuple(untimedAction, delta), { maxLength: 14 }),
  })
  .map(({ prompt, choices, laneId, createdAt, step, actions }) => {
    let at = createdAt + (step?.after ?? 0);
    return {
      prompt,
      choices,
      laneId,
      createdAt,
      step: step === null ? null : { start: step.start, at },
      actions: actions.map(([untimed, after]): Action => {
        at += after;
        return { ...untimed, at };
      }),
    };
  });

function withoutFinalPeriods(line: string): string {
  let end = line.length;
  while (line[end - 1] === ".") end -= 1;
  return line.slice(0, end).trim();
}

function isLetterOrDigit(char: string | undefined): boolean {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

function isSpace(char: string | undefined): boolean {
  return char === undefined || char.trim() === "";
}

function kindOf(quote: string | undefined): string | null {
  return QUOTE_KINDS.find((kind) => kind.includes(quote ?? " ")) ?? null;
}

function partsQuoted(
  inside: readonly string[],
  { opened, closed }: { opened: string; closed: string },
): { closesFirst: boolean; opensLater: boolean } {
  let closesFirst: boolean | null = null;
  let opensLater = false;
  for (const [index, char] of inside.entries()) {
    const before = inside[index - 1];
    const after = inside[index + 1];
    const isApostrophe = isLetterOrDigit(before) && isLetterOrDigit(after);
    if (kindOf(char) === null || isApostrophe) continue;
    const opens =
      OPENING.includes(char) && !isLetterOrDigit(before) && !isSpace(after);
    const closes =
      CLOSING.includes(char) && !isSpace(before) && !isLetterOrDigit(after);
    const isCandidate = opened !== closed || closesFirst !== null;
    if (isCandidate && opens && kindOf(char) === closed) opensLater = true;
    if (kindOf(char) === opened) closesFirst ??= closes;
  }
  return { closesFirst: closesFirst ?? false, opensLater };
}

function withoutQuotes(line: string): string {
  const chars = Array.from(line);
  const opened = OPENING.includes(chars[0] ?? "") ? kindOf(chars[0]) : null;
  const closed = CLOSING.includes(chars.at(-1) ?? "")
    ? kindOf(chars.at(-1))
    : null;
  if (chars.length < 2 || opened === null || closed === null) return line;
  const inside = chars.slice(1, -1);
  const { closesFirst, opensLater } = partsQuoted(inside, { opened, closed });
  const isInParts =
    opened === closed ? closesFirst && opensLater : closesFirst || opensLater;
  return isInParts ? line : inside.join("").trim();
}

function shortRule(print: string): string {
  const line = print.trim().split("\n")[0]?.trim() ?? "";
  return titleRule(
    withoutFinalPeriods(withoutQuotes(withoutFinalPeriods(line))),
  );
}

interface ModelSession {
  title: string;
  prompt: string;
  conversationId: string;
  resumedConversationId: string | null;
  laneId: string | null;
  agent: AgentName;
  state: SessionState;
  status: SessionStatus;
  markedUnread: boolean;
  started: boolean;
  firstStartedAt: number | null;
  conversationFile: string | null;
  pendingPrompt: string | null;
  stepInstruction: string | null;
  stepIndex: number | null;
  stepEnvironment: Record<string, string> | null;
  choices: SessionChoices;
  lastActiveAt: number;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

interface Simulation {
  observations: Observation[];
  states: string[];
  session: ModelSession;
}

function recordOf(session: ModelSession): object {
  return {
    id: ID,
    taskId: TASK,
    prompt: session.prompt,
    conversationId: session.conversationId,
    resumedConversationId: session.resumedConversationId,
    laneId: session.laneId,
    agent: session.agent,
    state: session.state,
    status: session.status,
    markedUnread: session.markedUnread,
    started: session.started,
    firstStartedAt: session.firstStartedAt,
    conversationFile: session.conversationFile,
    pendingPrompt: session.pendingPrompt,
    stepInstruction: session.stepInstruction,
    stepIndex: session.stepIndex,
    stepEnvironment: session.stepEnvironment,
    ...session.choices,
    lastActiveAt: session.lastActiveAt,
    archivedAt: session.archivedAt,
    createdAt: session.createdAt,
  };
}

function isOn(session: ModelSession): boolean {
  return session.state === "on" && session.archivedAt === null;
}

function shortenedOf(
  session: ModelSession,
  print: string,
): SessionRetitling | null {
  const from = titleRule(session.prompt);
  const to = shortRule(print);
  return to === "" || to === from ? null : { from, to };
}

interface Outcome {
  returned?: unknown;
  changed: boolean;
}

interface Play {
  session: ModelSession;
  states: string[];
}

const UNCHANGED: Outcome = { returned: false, changed: false };
const CHANGED: Outcome = { returned: true, changed: true };

const MODEL: Handlers<Action, Play, Outcome> = {
  turn: ({ session, states }, action) => {
    if (action.state === "on" && session.archivedAt !== null) {
      states.push("refused to turn on while archived");
      return UNCHANGED;
    }
    if (session.state === action.state) return UNCHANGED;
    if (action.state === "off" && session.archivedAt !== null) {
      states.push("turned off while archived");
    }
    if (action.state === "on") states.push("turned on again");
    session.state = action.state;
    return CHANGED;
  },
  archive: ({ session, states }, action) => {
    if (session.archivedAt !== null) {
      states.push("archived twice");
      return UNCHANGED;
    }
    session.archivedAt = action.at;
    return CHANGED;
  },
  restore: ({ session, states }) => {
    if (session.archivedAt === null) {
      states.push("restore of a session not archived");
      return UNCHANGED;
    }
    states.push("restored");
    session.archivedAt = null;
    return CHANGED;
  },
  start: ({ session }, action) => {
    session.started = true;
    session.firstStartedAt ??= action.at;
    session.lastActiveAt = action.at;
    return { changed: true };
  },
  active: ({ session }, action) => {
    session.lastActiveAt = action.at;
    return { changed: true };
  },
  consumePrompt: ({ session, states }) => {
    if (session.pendingPrompt === null) {
      states.push("consumed with nothing pending");
      return UNCHANGED;
    }
    states.push("consumed a pending prompt");
    session.pendingPrompt = null;
    return CHANGED;
  },
  mark: ({ session, states }, action) => {
    if (session.status === action.status) return UNCHANGED;
    if (session.markedUnread) states.push("marked a status while unread");
    session.status = action.status;
    return CHANGED;
  },
  markUnread: ({ session, states }, action) => {
    if (session.markedUnread === action.markedUnread) return UNCHANGED;
    if (action.markedUnread && session.status !== "idle") {
      states.push("marked unread while not idle");
    }
    session.markedUnread = action.markedUnread;
    return CHANGED;
  },
  converse: ({ session, states }, action) => {
    if (session.conversationId === action.conversationId) return UNCHANGED;
    if (session.resumedConversationId !== null) {
      states.push("moved away from the conversation it went on from");
    }
    if (session.conversationFile !== null) {
      states.push("moved conversation and forgot its file");
    }
    session.conversationId = action.conversationId;
    session.conversationFile = null;
    return CHANGED;
  },
  locate: ({ session, states }, action) => {
    if (session.conversationFile === action.file) {
      states.push("located the same file again");
      return UNCHANGED;
    }
    session.conversationFile = action.file;
    return CHANGED;
  },
  rename: ({ session, states }, action) => {
    const renamed = titleRule(action.title);
    if (renamed === "") {
      states.push("renamed to nothing");
      return UNCHANGED;
    }
    if (renamed === session.title) {
      states.push("renamed to the title it has");
      return UNCHANGED;
    }
    if (session.stepIndex !== null) states.push("renamed a step's session");
    if (Array.from(renamed).length === TITLE_LENGTH) {
      states.push("title cut at its length");
    }
    session.title = renamed;
    return CHANGED;
  },
  shortened: ({ session, states }, action) => {
    if (action.printed.trim() === "") states.push("a blank print");
    return { returned: shortenedOf(session, action.printed), changed: false };
  },
  shorten: ({ session, states }, action) => {
    if (action.printed.trim() === "") states.push("a blank print");
    const retitling = shortenedOf(session, action.printed);
    if (retitling === null) {
      states.push("no short title in the print");
      return { returned: null, changed: false };
    }
    if (session.stepIndex !== null) {
      states.push("short title refused to a step's session");
      return { returned: null, changed: false };
    }
    if (session.title !== retitling.from) {
      states.push("short title refused to a title no longer the prompt's");
      return { returned: null, changed: false };
    }
    states.push("shortened");
    if (/["'`”’»]/u.test(retitling.to)) {
      states.push("shortened to a title that keeps quotes");
    }
    session.title = retitling.to;
    return { returned: retitling, changed: true };
  },
  prepareStep: ({ session, states }, { step }) => {
    if (session.stepIndex !== null) states.push("prepared for a second step");
    if (session.started) states.push("prepared once started");
    session.stepIndex = step.seq;
    session.stepEnvironment = step.environment;
    session.agent = step.agent;
    session.pendingPrompt = step.prompt;
    session.title = step.title ?? titleRule(step.prompt);
    session.stepInstruction = step.instruction;
    session.choices = {
      ...session.choices,
      model: step.model,
      effort: step.effort,
    };
    return { changed: true };
  },
  resumeConversation: ({ session, states }, { resumed }) => {
    states.push(
      resumed.kind === "reuse"
        ? "goes on with the same conversation"
        : "goes on from a copy of a conversation",
    );
    session.resumedConversationId = resumed.conversationId;
    if (resumed.kind === "reuse") {
      session.conversationId = resumed.conversationId;
    }
    return { changed: true };
  },
};

function simulate(history: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = [];
  const observe = (checkpoint: string, value: unknown): void => {
    observations.push({ checkpoint, value });
  };
  const session: ModelSession = {
    title: titleRule(history.prompt),
    prompt: history.prompt,
    conversationId: FIRST_CONVERSATION,
    resumedConversationId: null,
    laneId: history.laneId,
    agent: AGENT_BEFORE_NAMES,
    state: "on",
    status: "idle",
    markedUnread: false,
    started: false,
    firstStartedAt: null,
    conversationFile: null,
    pendingPrompt: null,
    stepInstruction: null,
    stepIndex: null,
    stepEnvironment: null,
    choices: { ...history.choices },
    lastActiveAt: history.createdAt,
    archivedAt: null,
    createdAt: history.createdAt,
    updatedAt: history.createdAt,
  };
  const observeReads = (): void => {
    observe("title", {
      title: session.title,
      wording: { id: ID, taskId: TASK, title: session.title },
    });
    observe("dated", session.updatedAt);
    observe("is-on", isOn(session));
    observe("short-title-reads", {
      takesShortTitle: session.stepIndex === null,
      asksShortTitle:
        !/^\s*\/\S+\s*$/u.test(session.prompt) &&
        (session.stepIndex === null ||
          session.stepIndex === 0 ||
          (session.pendingPrompt !== null &&
            session.pendingPrompt !== session.prompt)),
    });
    const waits = session.stepIndex !== null && session.pendingPrompt !== null;
    if (waits) {
      states.push(
        session.stepIndex === 0 ? "a first step waits" : "a later step waits",
      );
    }
    observe("awaits-first-start", waits);
  };

  if (Array.from(session.title).length === TITLE_LENGTH) {
    states.push("title cut at its length");
  }
  observe("created", recordOf(session));
  observeReads();
  if (history.step !== null) {
    const { start, at } = history.step;
    states.push(
      start.seq === 0 ? "made for a first step" : "made for a later step",
    );
    session.stepIndex = start.seq;
    session.stepEnvironment = start.environment;
    session.agent = start.agent;
    session.pendingPrompt = start.prompt;
    session.title = start.title ?? titleRule(start.prompt);
    session.stepInstruction = start.instruction;
    session.choices = {
      ...session.choices,
      model: start.model,
      effort: start.effort,
    };
    session.updatedAt = at;
    observe("prepared", recordOf(session));
    observeReads();
  }
  for (const action of history.actions) {
    const outcome = dispatch(MODEL, {
      subject: { session, states },
      action,
    });
    if (outcome.changed) {
      if (action.at < session.updatedAt)
        states.push("dated by a clock gone back");
      session.updatedAt = action.at;
    }
    if ("returned" in outcome) observe(action.kind, outcome.returned);
    observe(`record-after-${action.kind}`, recordOf(session));
    observeReads();
  }
  return { observations, states, session };
}

type Create = (history: History) => SessionAggregate;

function recordOfSession(session: SessionAggregate): object {
  return {
    id: session.id,
    taskId: session.taskId,
    prompt: session.prompt,
    conversationId: session.conversationId,
    resumedConversationId: session.resumedConversationId,
    laneId: session.laneId,
    agent: session.agent,
    state: session.state,
    status: session.status,
    markedUnread: session.markedUnread,
    started: session.started,
    firstStartedAt: session.firstStartedAt?.getTime() ?? null,
    conversationFile: session.conversationFile,
    pendingPrompt: session.pendingPrompt,
    stepInstruction: session.stepInstruction,
    stepIndex: session.stepIndex,
    stepEnvironment: session.stepEnvironment,
    model: session.model,
    effort: session.effort,
    permissionMode: session.permissionMode,
    fastMode: session.fastMode,
    lastActiveAt: session.lastActiveAt.getTime(),
    archivedAt: session.archivedAt?.getTime() ?? null,
    createdAt: session.createdAt.getTime(),
  };
}

const NOTHING_RETURNED = Symbol("nothing returned");

const DRIVE: Handlers<Action, SessionAggregate, unknown> = {
  turn: (session, action) => session.turn(action.state, new Date(action.at)),
  archive: (session, action) => session.archive(new Date(action.at)),
  restore: (session, action) => session.restore(new Date(action.at)),
  start: (session, action) => {
    session.start(new Date(action.at));
    return NOTHING_RETURNED;
  },
  active: (session, action) => {
    session.active(new Date(action.at));
    return NOTHING_RETURNED;
  },
  consumePrompt: (session, action) =>
    session.consumePrompt(new Date(action.at)),
  mark: (session, action) => session.mark(action.status, new Date(action.at)),
  markUnread: (session, action) =>
    session.markUnread(action.markedUnread, new Date(action.at)),
  converse: (session, action) =>
    session.converse(action.conversationId, new Date(action.at)),
  locate: (session, action) => session.locate(action.file, new Date(action.at)),
  rename: (session, action) =>
    session.rename(action.title, new Date(action.at)),
  shortened: (session, action) => session.shortened(action.printed),
  shorten: (session, action) =>
    session.shorten(action.printed, new Date(action.at)),
  prepareStep: (session, action) => {
    session.prepareStep(action.step, new Date(action.at));
    return NOTHING_RETURNED;
  },
  resumeConversation: (session, action) => {
    session.resumeConversation(action.resumed, new Date(action.at));
    return NOTHING_RETURNED;
  },
};

function driverWith(create: Create): Driver<History> {
  return (history, observe) => {
    const session = create(history);
    const observeReads = (): void => {
      observe("title", { title: session.title, wording: session.wording });
      observe("dated", session.updatedAt.getTime());
      observe("is-on", session.isOn());
      observe("short-title-reads", {
        takesShortTitle: session.takesShortTitle(),
        asksShortTitle: session.asksShortTitle(),
      });
      observe("awaits-first-start", session.awaitsFirstStart());
    };
    observe("created", recordOfSession(session));
    observeReads();
    if (history.step !== null) {
      session.prepareStep(history.step.start, new Date(history.step.at));
      observe("prepared", recordOfSession(session));
      observeReads();
    }
    for (const action of history.actions) {
      const returned = dispatch(DRIVE, { subject: session, action });
      if (returned !== NOTHING_RETURNED) observe(action.kind, returned);
      observe(`record-after-${action.kind}`, recordOfSession(session));
      observeReads();
    }
  };
}

function propsOf(history: History): SessionProps {
  return {
    taskId: TASK,
    conversationId: FIRST_CONVERSATION,
    resumedConversationId: null,
    laneId: history.laneId,
    agent: AGENT_BEFORE_NAMES,
    title: titleRule(history.prompt),
    prompt: history.prompt,
    state: "on",
    status: "idle",
    markedUnread: false,
    started: false,
    firstStartedAt: null,
    conversationFile: null,
    pendingPrompt: null,
    stepInstruction: null,
    stepIndex: null,
    stepEnvironment: null,
    ...history.choices,
    lastActiveAt: new Date(history.createdAt),
    archivedAt: null,
  };
}

class TurnsOnWhileArchived extends SessionAggregate {
  public override turn(state: SessionState, at: Date): boolean {
    if (this.props.state === state) return false;
    this.props.state = state;
    this.touch(at);
    return true;
  }
}

class ShortensEveryTitle extends SessionAggregate {
  public override takesShortTitle(): boolean {
    return true;
  }
}

class MarksUnreadAsAStatus extends SessionAggregate {
  public override mark(status: SessionStatus, at: Date): boolean {
    this.props.markedUnread = false;
    return super.mark(status, at);
  }
}

class ForksAsAReuse extends SessionAggregate {
  public override resumeConversation(
    { conversationId }: ResumedConversation,
    at: Date,
  ): void {
    super.resumeConversation({ kind: "reuse", conversationId }, at);
  }
}

function createAs(
  Session:
    | typeof ForksAsAReuse
    | typeof TurnsOnWhileArchived
    | typeof ShortensEveryTitle
    | typeof MarksUnreadAsAStatus,
): Create {
  return (history) =>
    new Session({
      id: ID,
      props: propsOf(history),
      createdAt: new Date(history.createdAt),
      updatedAt: new Date(history.createdAt),
    });
}

const CHOICES: SessionChoices = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
};

const ORACLE: Oracle<History> = {
  name: "session",
  owns: [
    "packages/core/src/modules/session/domain/session/session.aggregate.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    created: "created-on-idle-and-never-started",
    title: "titled-by-the-first-line",
    prepared: "prepared-for-its-step",
    "record-after-prepareStep": "prepared-for-its-step",
    "record-after-resumeConversation": "goes-on-from-a-resumed-conversation",
    turn: "turns-only-when-it-changes",
    "record-after-turn": "turns-only-when-it-changes",
    archive: "archive-is-a-date-beside-the-state",
    "record-after-archive": "archive-is-a-date-beside-the-state",
    restore: "archive-is-a-date-beside-the-state",
    "record-after-restore": "archive-is-a-date-beside-the-state",
    "is-on": "archived-is-never-on",
    "record-after-start": "a-start-makes-it-started-and-active",
    "record-after-active": "a-start-makes-it-started-and-active",
    consumePrompt: "a-start-consumes-the-pending-prompt",
    "record-after-consumePrompt": "a-start-consumes-the-pending-prompt",
    mark: "status-and-unread-mark-stand-apart",
    "record-after-mark": "status-and-unread-mark-stand-apart",
    markUnread: "status-and-unread-mark-stand-apart",
    "record-after-markUnread": "status-and-unread-mark-stand-apart",
    converse: "follows-its-conversation",
    "record-after-converse": "follows-its-conversation",
    locate: "follows-its-conversation",
    "record-after-locate": "follows-its-conversation",
    rename: "renamed-by-the-rule-of-a-title",
    "record-after-rename": "renamed-by-the-rule-of-a-title",
    shortened: "tells-the-short-title-of-its-prompt",
    "record-after-shortened": "tells-the-short-title-of-its-prompt",
    shorten: "shortens-only-the-prompt-line-of-a-session-not-made-for-a-step",
    "record-after-shorten":
      "shortens-only-the-prompt-line-of-a-session-not-made-for-a-step",
    "short-title-reads": "short-title-for-sessions-not-made-for-later-steps",
    "awaits-first-start": "waits-for-its-step-start",
    dated: "every-change-is-dated",
  },
  histories,
  constructed: {
    "archived on, refused on, turned off, restored, turned on": {
      prompt: "Fix the login",
      choices: CHOICES,
      laneId: null,
      createdAt: 0,
      step: null,
      actions: [
        { kind: "archive", at: 10 },
        { kind: "turn", state: "on", at: 20 },
        { kind: "archive", at: 30 },
        { kind: "turn", state: "off", at: 40 },
        { kind: "turn", state: "on", at: 50 },
        { kind: "restore", at: 60 },
        { kind: "restore", at: 70 },
        { kind: "turn", state: "on", at: 80 },
      ],
    },
    "a first step that waits once started, then consumes its prompt": {
      prompt: "the login page",
      choices: CHOICES,
      laneId: null,
      createdAt: 0,
      step: {
        start: {
          seq: 0,
          title: null,
          prompt: "/plan the login page",
          model: "sonnet",
          effort: "low",
          instruction: "Write the plan.",
          conversation: { kind: "new" },
          environment: { VERDIKT_RUN: "r1" },
          agent: "claude",
        },
        at: 0,
      },
      actions: [
        { kind: "start", at: 10 },
        { kind: "shorten", printed: '"Login page."', at: 20 },
        { kind: "consumePrompt", at: 30 },
        { kind: "consumePrompt", at: 40 },
        { kind: "rename", title: "Plan", at: 50 },
      ],
    },
    "a later step that waits before its start, off then archived": {
      prompt: "/review the login",
      choices: { ...CHOICES, permissionMode: "auto", fastMode: true },
      laneId: null,
      createdAt: 5,
      step: {
        start: {
          seq: 2,
          title: null,
          prompt: "/review the login",
          model: "opus",
          effort: "max",
          instruction: null,
          conversation: { kind: "new" },
          environment: { VERDIKT_RUN: "r1" },
          agent: "claude",
        },
        at: 7,
      },
      actions: [
        { kind: "turn", state: "off", at: 10 },
        { kind: "turn", state: "on", at: 20 },
        { kind: "archive", at: 30 },
        { kind: "restore", at: 40 },
        { kind: "start", at: 50 },
      ],
    },
    "shortened, renamed, renamed back, shortened again": {
      prompt: "\n  Fix the login page, which crashes on Safari  \nSee the logs",
      choices: CHOICES,
      laneId: null,
      createdAt: 0,
      step: null,
      actions: [
        { kind: "shortened", printed: "“Login crash on Safari.”", at: 5 },
        { kind: "shorten", printed: "'Login crash on Safari'.", at: 10 },
        { kind: "shorten", printed: "Safari login", at: 20 },
        {
          kind: "rename",
          title: "Fix the login page, which crashes on Safari",
          at: 30,
        },
        {
          kind: "rename",
          title: "  Fix the login page, which crashes on Safari  ",
          at: 40,
        },
        { kind: "shorten", printed: "«Safari login»", at: 50 },
        {
          kind: "shorten",
          printed: "Fix the login page, which crashes on Safari.",
          at: 60,
        },
        { kind: "rename", title: "  \n ", at: 70 },
        { kind: "shortened", printed: "", at: 80 },
        { kind: "shorten", printed: "  \n ", at: 90 },
      ],
    },
    "status and mark stand apart, conversation moves": {
      prompt: "x".repeat(130),
      choices: CHOICES,
      laneId: null,
      createdAt: 0,
      step: null,
      actions: [
        { kind: "mark", status: "working", at: 10 },
        { kind: "markUnread", markedUnread: true, at: 20 },
        { kind: "mark", status: "idle", at: 30 },
        { kind: "markUnread", markedUnread: true, at: 40 },
        { kind: "locate", file: "/claude/a.jsonl", at: 50 },
        { kind: "locate", file: "/claude/a.jsonl", at: 60 },
        { kind: "converse", conversationId: FIRST_CONVERSATION, at: 70 },
        { kind: "converse", conversationId: "conversation-b", at: 80 },
        { kind: "active", at: 90 },
      ],
    },
    "a lane's session that forks a conversation, then one that reuses it": {
      prompt: "/fix the login",
      choices: CHOICES,
      laneId: "lane-1",
      createdAt: 0,
      step: null,
      actions: [
        {
          kind: "resumeConversation",
          resumed: { kind: "fork", conversationId: "conversation-b" },
          at: 10,
        },
        {
          kind: "resumeConversation",
          resumed: { kind: "reuse", conversationId: "conversation-b" },
          at: 20,
        },
        { kind: "converse", conversationId: "conversation-c", at: 30 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((history) => {
    const session = SessionAggregate.create({
      id: ID,
      taskId: TASK,
      conversationId: FIRST_CONVERSATION,
      prompt: history.prompt,
      laneId: history.laneId,
      ...history.choices,
      at: new Date(history.createdAt),
    });
    return session;
  }),
  reach: {
    states: [
      "refused to turn on while archived",
      "turned off while archived",
      "turned on again",
      "archived twice",
      "restore of a session not archived",
      "restored",
      "consumed with nothing pending",
      "consumed a pending prompt",
      "marked a status while unread",
      "marked unread while not idle",
      "moved conversation and forgot its file",
      "located the same file again",
      "renamed to nothing",
      "renamed to the title it has",
      "renamed a step's session",
      "title cut at its length",
      "no short title in the print",
      "a blank print",
      "short title refused to a step's session",
      "short title refused to a title no longer the prompt's",
      "shortened",
      "shortened to a title that keeps quotes",
      "prepared for a second step",
      "prepared once started",
      "dated by a clock gone back",
      "made for a first step",
      "made for a later step",
      "a first step waits",
      "a later step waits",
      "goes on with the same conversation",
      "goes on from a copy of a conversation",
      "moved away from the conversation it went on from",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a session that turns on while archived",
      laws: ["turns-only-when-it-changes"],
      driver: driverWith(createAs(TurnsOnWhileArchived)),
    },
    {
      name: "a step's session that takes a short title",
      laws: ["short-title-for-sessions-not-made-for-later-steps"],
      driver: driverWith(createAs(ShortensEveryTitle)),
    },
    {
      name: "a fork that takes the conversation it copies",
      laws: ["goes-on-from-a-resumed-conversation"],
      driver: driverWith(createAs(ForksAsAReuse)),
    },
    {
      name: "a new status that clears the unread mark",
      laws: ["status-and-unread-mark-stand-apart"],
      driver: driverWith(createAs(MarksUnreadAsAStatus)),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;
const READS_AFTER_AN_ACTION = 6;
const PROMPT = "Fix the login\nSee the logs";

const FIRST_STEP: StepStart = {
  seq: 0,
  title: null,
  prompt: "/plan the login",
  model: "sonnet",
  effort: "low",
  instruction: "Write the plan.",
  conversation: { kind: "new" },
  environment: { VERDIKT_RUN: "r1" },
  agent: "claude",
};
const LATER_STEP: StepStart = {
  seq: 1,
  title: null,
  prompt: "/review the login",
  model: "opus",
  effort: "max",
  instruction: null,
  conversation: { kind: "new" },
  environment: { VERDIKT_RUN: "r1" },
  agent: "claude",
};

exhaustiveSuite<History, StepStart | null, Untimed<Action>>(ORACLE, {
  starts: {
    "made for no step": null,
    "made for the first step": FIRST_STEP,
    "made for a later step": LATER_STEP,
  },
  actions: {
    "turn on": { kind: "turn", state: "on" },
    "turn off": { kind: "turn", state: "off" },
    archive: { kind: "archive" },
    restore: { kind: "restore" },
    start: { kind: "start" },
    active: { kind: "active" },
    "consume the prompt": { kind: "consumePrompt" },
    "mark idle": { kind: "mark", status: "idle" },
    "mark working": { kind: "mark", status: "working" },
    "mark unread": { kind: "markUnread", markedUnread: true },
    "clear the unread mark": { kind: "markUnread", markedUnread: false },
    "stay in its conversation": {
      kind: "converse",
      conversationId: FIRST_CONVERSATION,
    },
    "move to another conversation": {
      kind: "converse",
      conversationId: "conversation-b",
    },
    "locate its file": { kind: "locate", file: "/claude/a.jsonl" },
    "locate another file": { kind: "locate", file: "/claude/b.jsonl" },
    "rename to nothing": { kind: "rename", title: "  \n " },
    "rename to the prompt line": { kind: "rename", title: " Fix the login " },
    "rename past the limit": {
      kind: "rename",
      title: `${"x".repeat(TITLE_LENGTH - 1)} yz`,
    },
    "tell a short title": { kind: "shortened", printed: '"Login crash."' },
    "shorten to nothing": { kind: "shorten", printed: "" },
    "shorten to the prompt line": {
      kind: "shorten",
      printed: "Fix the login.",
    },
    shorten: { kind: "shorten", printed: '"Login crash."' },
    "prepare the first step": { kind: "prepareStep", step: FIRST_STEP },
    "prepare a later step": { kind: "prepareStep", step: LATER_STEP },
    "reuse a conversation": {
      kind: "resumeConversation",
      resumed: { kind: "reuse", conversationId: "conversation-b" },
    },
    "fork a conversation": {
      kind: "resumeConversation",
      resumed: { kind: "fork", conversationId: "conversation-b" },
    },
  },
  history: ({ start, actions }) => ({
    prompt: PROMPT,
    choices: CHOICES,
    laneId: null,
    createdAt: FIRST_INSTANT,
    step: start === null ? null : { start, at: FIRST_INSTANT + 1 },
    actions: actions.map((untimed, index) => ({
      ...untimed,
      at: FIRST_INSTANT + index + 2,
    })),
  }),
  admissible: null,
  state: {
    model: (history) =>
      ranked(simulate(history).session, (value) => value >= FIRST_INSTANT),
    observed: (trace) =>
      ranked(
        trace.slice(-READS_AFTER_AN_ACTION).map(({ value }) => value),
        (value) => value >= FIRST_INSTANT,
      ),
  },
});
