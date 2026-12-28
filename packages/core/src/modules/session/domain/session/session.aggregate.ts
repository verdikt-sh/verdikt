import { Entity } from "@repo/core/libs/ddd/entity.base";
import { isBareCommand } from "@repo/core/libs/text/bare-command";
import { titleOf } from "@repo/core/libs/text/title";
import { AGENT_BEFORE_NAMES } from "@repo/core/modules/session/domain/session/agent.catalog";
import type {
  SessionEffort,
  SessionPermissionMode,
  SessionRetitling,
  SessionState,
  SessionStatus,
  SessionWording,
  StepStart,
} from "@repo/core/modules/session/domain/session/session.types";

interface QuotePair {
  opening: string;
  closing: string;
}

const QUOTE_PAIRS: readonly QuotePair[] = [
  { opening: '"“', closing: '"”' },
  { opening: "'‘", closing: "'’" },
  { opening: "`", closing: "`" },
  { opening: "«", closing: "»" },
];

const WORD_CHAR = /[\p{L}\p{N}]/u;

const FINAL_PERIODS = /\.+$/u;

function withoutFinalPeriods(line: string): string {
  return line.replace(FINAL_PERIODS, "").trim();
}

function quotesIn(
  text: string,
  { opening, closing }: QuotePair,
): { opens: boolean; closes: boolean }[] {
  const chars = [" ", ...text, " "];
  return chars.flatMap((char, index) => {
    const before = chars[index - 1] ?? " ";
    const after = chars[index + 1] ?? " ";
    const isAfterWord = WORD_CHAR.test(before);
    const isBeforeWord = WORD_CHAR.test(after);
    const isApostrophe = isAfterWord && isBeforeWord;
    return isApostrophe || !`${opening}${closing}`.includes(char)
      ? []
      : [
          {
            opens:
              opening.includes(char) && !isAfterWord && after.trim() !== "",
            closes:
              closing.includes(char) && !isBeforeWord && before.trim() !== "",
          },
        ];
  });
}

function quotesPartsOnly(
  inside: string,
  { opened, closed }: { opened: QuotePair; closed: QuotePair },
): boolean {
  const [first, ...next] = quotesIn(inside, opened);
  const closesFirst = first?.closes === true;
  return opened === closed
    ? closesFirst && next.some(({ opens }) => opens)
    : closesFirst || quotesIn(inside, closed).some(({ opens }) => opens);
}

function withoutQuotes(line: string): string {
  const opened = QUOTE_PAIRS.find(({ opening }) =>
    opening.includes(line.charAt(0)),
  );
  const closed = QUOTE_PAIRS.find(({ closing }) =>
    closing.includes(line.slice(-1)),
  );
  if (line.length < 2 || opened === undefined || closed === undefined) {
    return line;
  }
  const inside = line.slice(1, -1);
  return quotesPartsOnly(inside, { opened, closed }) ? line : inside.trim();
}

function shortTitleOf(printed: string): string {
  const firstLine =
    printed
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? "";
  return titleOf(
    withoutFinalPeriods(withoutQuotes(withoutFinalPeriods(firstLine))),
  );
}

export interface SessionChoices {
  model: string;
  effort: SessionEffort;
  permissionMode: SessionPermissionMode;
  fastMode: boolean;
}

export interface SessionProps extends SessionChoices {
  taskId: string;
  conversationId: string;
  resumedConversationId: string | null;
  title: string;
  prompt: string;
  state: SessionState;
  status: SessionStatus;
  markedUnread: boolean;
  started: boolean;
  conversationFile: string | null;
  pendingPrompt: string | null;
  stepInstruction: string | null;
  stepIndex: number | null;
  stepEnvironment: Record<string, string> | null;
  laneId: string | null;
  agent: string;
  lastActiveAt: Date;
  firstStartedAt: Date | null;
  archivedAt: Date | null;
}

export interface ResumedConversation {
  kind: "reuse" | "fork";
  conversationId: string;
}

export interface CreateSessionInput extends SessionChoices {
  id: string;
  taskId: string;
  conversationId: string;
  prompt: string;
  agent?: string | null;
  laneId?: string | null;
  at: Date;
}

export class SessionAggregate extends Entity<SessionProps> {
  public static create(input: CreateSessionInput): SessionAggregate {
    return new SessionAggregate({
      id: input.id,
      props: {
        taskId: input.taskId,
        conversationId: input.conversationId,
        resumedConversationId: null,
        title: titleOf(input.prompt),
        prompt: input.prompt,
        state: "on",
        status: "idle",
        markedUnread: false,
        started: false,
        conversationFile: null,
        pendingPrompt: null,
        stepInstruction: null,
        stepIndex: null,
        stepEnvironment: null,
        laneId: input.laneId ?? null,
        agent: input.agent ?? AGENT_BEFORE_NAMES,
        model: input.model,
        effort: input.effort,
        permissionMode: input.permissionMode,
        fastMode: input.fastMode,
        lastActiveAt: input.at,
        firstStartedAt: null,
        archivedAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get conversationId(): string {
    return this.props.conversationId;
  }

  public get resumedConversationId(): string | null {
    return this.props.resumedConversationId;
  }

  public get title(): string {
    return this.props.title;
  }

  public get prompt(): string {
    return this.props.prompt;
  }

  public get wording(): SessionWording {
    return { id: this.id, taskId: this.taskId, title: this.title };
  }

  public get state(): SessionState {
    return this.props.state;
  }

  public get status(): SessionStatus {
    return this.props.status;
  }

  public get markedUnread(): boolean {
    return this.props.markedUnread;
  }

  public get started(): boolean {
    return this.props.started;
  }

  public get conversationFile(): string | null {
    return this.props.conversationFile;
  }

  public get pendingPrompt(): string | null {
    return this.props.pendingPrompt;
  }

  public get stepInstruction(): string | null {
    return this.props.stepInstruction;
  }

  public get stepEnvironment(): Record<string, string> | null {
    return this.props.stepEnvironment;
  }

  public get laneId(): string | null {
    return this.props.laneId;
  }

  public get stepIndex(): number | null {
    return this.props.stepIndex;
  }

  public get agent(): string {
    return this.props.agent;
  }

  public takesShortTitle(): boolean {
    return this.props.stepIndex === null;
  }

  public asksShortTitle(): boolean {
    const { stepIndex, prompt, pendingPrompt } = this.props;
    const isLaunched = pendingPrompt !== null && pendingPrompt !== prompt;
    const titlesTask = stepIndex === null || stepIndex === 0 || isLaunched;
    return titlesTask && !isBareCommand(prompt);
  }

  public get model(): string {
    return this.props.model;
  }

  public get effort(): SessionEffort {
    return this.props.effort;
  }

  public get permissionMode(): SessionPermissionMode {
    return this.props.permissionMode;
  }

  public get fastMode(): boolean {
    return this.props.fastMode;
  }

  public get lastActiveAt(): Date {
    return this.props.lastActiveAt;
  }

  public get firstStartedAt(): Date | null {
    return this.props.firstStartedAt;
  }

  public get archivedAt(): Date | null {
    return this.props.archivedAt;
  }

  public isOn(): boolean {
    return this.props.state === "on" && !this.isArchived();
  }

  public isArchived(): boolean {
    return this.props.archivedAt !== null;
  }

  public archive(at: Date): boolean {
    if (this.isArchived()) {
      return false;
    }
    this.props.archivedAt = at;
    this.touch(at);
    return true;
  }

  public restore(at: Date): boolean {
    if (!this.isArchived()) {
      return false;
    }
    this.props.archivedAt = null;
    this.touch(at);
    return true;
  }

  public turn(state: SessionState, at: Date): boolean {
    if (this.props.state === state || (state === "on" && this.isArchived())) {
      return false;
    }
    this.props.state = state;
    this.touch(at);
    return true;
  }

  public start(at: Date): void {
    this.props.firstStartedAt ??= this.props.started ? this.createdAt : at;
    this.props.started = true;
    this.props.lastActiveAt = at;
    this.touch(at);
  }

  public prepareStep(step: StepStart, at: Date): void {
    this.props.stepIndex = step.seq;
    this.props.pendingPrompt = step.prompt;
    this.props.title = step.title ?? titleOf(step.prompt);
    this.props.stepInstruction = step.instruction;
    this.props.stepEnvironment = step.environment;
    this.props.model = step.model;
    this.props.effort = step.effort;
    this.props.agent = step.agent;
    this.touch(at);
  }

  public continueStep(prompt: string, at: Date): void {
    this.props.pendingPrompt ??= prompt;
    this.props.state = "on";
    this.touch(at);
  }

  public resumeConversation(
    { kind, conversationId }: ResumedConversation,
    at: Date,
  ): void {
    this.props.resumedConversationId = conversationId;
    if (kind === "reuse") {
      this.props.conversationId = conversationId;
    }
    this.touch(at);
  }

  public awaitsFirstStart(): boolean {
    return this.props.stepIndex !== null && this.props.pendingPrompt !== null;
  }

  public consumePrompt(at: Date): boolean {
    if (this.props.pendingPrompt === null) {
      return false;
    }
    this.props.pendingPrompt = null;
    this.touch(at);
    return true;
  }

  public mark(status: SessionStatus, at: Date): boolean {
    if (this.props.status === status) {
      return false;
    }
    this.props.status = status;
    this.touch(at);
    return true;
  }

  public markUnread(markedUnread: boolean, at: Date): boolean {
    if (this.props.markedUnread === markedUnread) {
      return false;
    }
    this.props.markedUnread = markedUnread;
    this.touch(at);
    return true;
  }

  public converse(conversationId: string, at: Date): boolean {
    if (this.props.conversationId === conversationId) {
      return false;
    }
    this.props.conversationId = conversationId;
    this.props.conversationFile = null;
    this.touch(at);
    return true;
  }

  public locate(conversationFile: string, at: Date): boolean {
    if (this.props.conversationFile === conversationFile) {
      return false;
    }
    this.props.conversationFile = conversationFile;
    this.touch(at);
    return true;
  }

  public rename(title: string, at: Date): boolean {
    const renamed = titleOf(title);
    if (renamed === "" || renamed === this.props.title) {
      return false;
    }
    this.props.title = renamed;
    this.touch(at);
    return true;
  }

  public shortened(printed: string): SessionRetitling | null {
    const from = titleOf(this.props.prompt);
    const to = shortTitleOf(printed);
    return to === "" || to === from ? null : { from, to };
  }

  public shorten(printed: string, at: Date): SessionRetitling | null {
    const retitling = this.shortened(printed);
    if (
      retitling === null ||
      !this.takesShortTitle() ||
      this.props.title !== retitling.from
    ) {
      return null;
    }
    this.props.title = retitling.to;
    this.touch(at);
    return retitling;
  }

  public active(at: Date): void {
    this.props.lastActiveAt = at;
    this.touch(at);
  }
}
