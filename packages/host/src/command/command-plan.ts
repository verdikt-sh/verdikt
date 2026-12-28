import type {
  ContractRouterClient,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from "@orpc/contract";
import type {
  AwaitedAnswer,
  SessionGestures,
} from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import type { AppCalls } from "@repo/host/command/app-calls";
import type { CommandExit } from "@repo/host/command/command-exit";
import type {
  CommandLine,
  SharedGiven,
} from "@repo/host/command/command-words";
import type { NamedObject } from "@repo/host/command/object-names";
import type { HostContract, PermissionMode } from "@repo/sdk";
import type { CommandQuestionShown } from "@repo/sdk/command-question";
import type {
  CardOf,
  CommandName,
  OptionsOf,
  procedureCommands,
  WordsOf,
} from "@repo/sdk/commands";

type Inputs = InferContractRouterInputs<HostContract>;
type Outputs = InferContractRouterOutputs<HostContract>;
type Cards = typeof procedureCommands;
type Client = ContractRouterClient<HostContract>;
type Module = keyof HostContract;

export type ProcedurePath = {
  [Name in Module]: `${Name}.${Extract<keyof HostContract[Name], string>}`;
}[Module];

type At<Table, Path extends string> = Path extends `${infer Name}.${infer Key}`
  ? Name extends keyof Table
    ? Key extends keyof Table[Name]
      ? Table[Name][Key]
      : never
    : never
  : never;

export type CallPath = ProcedurePath | keyof AppCalls;

export type InputAt<Path extends CallPath> = Path extends keyof AppCalls
  ? AppCalls[Path]
  : At<Inputs, Path>;

export type OutputAt<Path extends CallPath> = Path extends keyof AppCalls
  ? null
  : At<Outputs, Path>;

type ReadKeys<Name extends Module> = {
  [Key in keyof Cards[Name]]: Cards[Name][Key] extends {
    readonly effect: "read";
  }
    ? Key
    : never;
}[keyof Cards[Name]];

export type ReadingHost = {
  readonly [Name in Module]: Pick<
    Client[Name],
    Extract<ReadKeys<Name>, keyof Client[Name]>
  >;
};

export interface HiddenInput {
  readonly field: string;
  readonly label: string;
  readonly atLeast: number;
}

export interface CallAboutOptions {
  readonly id?: string | null;
  readonly others?: readonly string[];
  readonly detail?: string | null;
  readonly hidden?: HiddenInput;
  readonly grants?: readonly PermissionMode[];
  readonly byHand?: string | null;
  readonly asOf?: string;
  readonly judged?: unknown;
  readonly reviewed?: unknown;
  readonly question?: string;
  readonly reviewedWith?: string;
}

export interface CallAbout extends CallAboutOptions {
  readonly title: string | null;
}

export interface PlannedCall {
  readonly path: CallPath;
  readonly input: unknown;
  readonly about: CallAbout;
}

export interface CallAnswer<Path extends CallPath = CallPath> {
  readonly path: Path;
  readonly output: OutputAt<Path>;
}

export interface CommandOutputOptions {
  readonly exit?: CommandExit;
  readonly bytes?: Uint8Array;
  readonly verbatim?: true;
}

export interface CommandOutput extends CommandOutputOptions {
  readonly data: unknown;
  readonly text: string;
}

export interface AfterWork {
  readonly waits: boolean;
}

export interface CommandWorkOptions {
  readonly preview?: string;
  readonly lookAgain?: string | (() => string);
  readonly started?: () => unknown;
  readonly after?: (
    answers: readonly CallAnswer[],
    how: AfterWork,
  ) => Promise<CommandOutput | null>;
  readonly failed?: (error: unknown) => Promise<unknown>;
}

export interface CommandWork extends CommandWorkOptions {
  readonly calls: readonly PlannedCall[];
}

export interface ShownPlan {
  readonly kind: "show";
  readonly output: CommandOutput;
}

export interface WatchedPlan {
  readonly kind: "watch";
  readonly pieces: AsyncIterable<CommandOutput>;
}

export interface WorkPlan extends CommandWork {
  readonly kind: "do";
}

export type CommandPlan = ShownPlan | WatchedPlan | WorkPlan;

export interface OwnPlace {
  readonly taskId: string | null;
  readonly sessionId: string | null;
}

export interface NameScopeOptions {
  readonly taskId?: string | null;
  readonly runId?: string | null;
  readonly orgId?: string | null;
  readonly round?: number | null;
}

export type ObjectKind =
  | "task"
  | "session"
  | "repo"
  | "organization"
  | "member"
  | "device"
  | "document"
  | "flow"
  | "run"
  | "step"
  | "question";

export interface ScopedWord {
  readonly word: string;
  readonly scope: NameScopeOptions;
}

export interface ObjectNames {
  find(kind: ObjectKind, word: string | ScopedWord): Promise<NamedObject>;
  own(kind: "task" | "session"): Promise<NamedObject>;
  organization(word: string | null): Promise<NamedObject>;
  run(word: string | null, taskId: string | null): Promise<NamedObject>;
}

export interface AskedQuestion {
  readonly id: string;
  readonly text: string;
  readonly details: readonly string[];
  readonly cannotUndo: boolean;
  readonly lasting: string | null;
  readonly hidden: Omit<HiddenInput, "field"> | null;
  readonly shown: CommandQuestionShown | null;
  readonly settlement: {
    readonly outcome: "done" | "denied" | "failed" | "gone";
    readonly message: string | null;
    readonly data: unknown;
  } | null;
}

export interface RunnerPlace {
  readonly actor: Actor;
  readonly own: OwnPlace;
  readonly cwd: string;
  readonly stdin: string | null;
  readonly host: ReadingHost;
  readonly names: ObjectNames;
  readonly signal: AbortSignal;
  readonly gestures: SessionGestures | null;
  mint(): string;
  shapeOf(path: ProcedurePath): ReadonlyMap<string, unknown>;
  say(text: string, data?: unknown): void;
  question(word: string, waitMs: number | null): Promise<AskedQuestion>;
  awaitedIn(sessionId: string): Promise<readonly AwaitedAnswer[]>;
  startingMode(
    asked: string | null,
    preferred: PermissionMode,
  ): Promise<PermissionMode>;
}

export interface ErasedInput {
  readonly words: CommandLine["words"];
  readonly options: CommandLine["options"];
  readonly shared: SharedGiven;
  readonly line: CommandLine;
  readonly at: RunnerPlace;
}

export interface RunnerInput<Name extends CommandName> {
  readonly words: WordsOf<CardOf<Name>["command"]>;
  readonly options: OptionsOf<CardOf<Name>>;
  readonly shared: SharedGiven;
  readonly line: CommandLine;
  readonly at: RunnerPlace;
}

export interface CommandRunner<Name extends CommandName> {
  plan(input: RunnerInput<Name>): Promise<CommandPlan>;
}

export interface AnyRunner {
  plan(input: ErasedInput): Promise<CommandPlan>;
}

export type RunnersOf<Noun extends string> = {
  readonly [
    Name in CommandName as Name extends Noun | `${Noun} ${string}`
      ? Name
      : never
  ]: CommandRunner<Name>;
};

export function planned<Path extends CallPath>(
  path: Path,
  { input, about }: { input: InputAt<Path>; about: CallAbout },
): PlannedCall {
  return { path, input, about };
}

export function isAnswerOf<Path extends CallPath>(
  path: Path,
  answer: CallAnswer,
): answer is CallAnswer<Path> {
  return answer.path === path;
}

export function showVerbatim(data: unknown, text: string): CommandPlan {
  return { kind: "show", output: { data, text, verbatim: true } };
}

export function show(data: unknown, text: string): CommandPlan {
  return { kind: "show", output: { data, text } };
}
