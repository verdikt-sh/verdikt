export type CommandEffect = "read" | "act" | "ask";

export type AskReason =
  | "cannot-undo"
  | "widens-rights"
  | "answers-for-person"
  | "reaches-many-tasks";

export type AskRule =
  | "leaves-sandbox"
  | "wider-rights"
  | "person-awaited"
  | "removes-lanes"
  | "new-audience"
  | "adds-command"
  | "rewrites-person";

export type CommandReview = "scripts" | "step" | "report";

export type SharedOption =
  | "task"
  | "session"
  | "run"
  | "organization"
  | "watch"
  | "wait"
  | "yes"
  | "dry-run";

export interface CommandOptionInput {
  readonly value?: string;
  readonly many?: true;
  readonly help: string;
}

export type FixedInput = Readonly<Record<string, string | boolean>>;

interface CommandWordingInput {
  readonly command: string;
  readonly help: string;
  readonly example: string;
  readonly examples?: readonly string[];
  readonly also?: readonly string[];
  readonly options?: Readonly<Record<string, CommandOptionInput>>;
  readonly takes?: readonly SharedOption[];
  readonly fixed?: FixedInput;
  readonly named?: true;
  readonly passes?: true;
}

interface NeverAsksInput {
  readonly asksWhen?: never;
  readonly question?: never;
  readonly asks?: never;
  readonly lasting?: never;
  readonly review?: never;
}

interface AsksSometimesInput {
  readonly asksWhen?: readonly [AskRule, ...AskRule[]];
  readonly question: string;
  readonly lasting?: never;
  readonly asks?: never;
  readonly review?: never;
}

interface AsksAlwaysInput {
  readonly asks: AskReason;
  readonly question: string;
  readonly lasting?: string;
  readonly review?: CommandReview;
  readonly asksWhen?: readonly [AskRule, ...AskRule[]];
}

export type ReadEffect = { readonly effect: "read" } & NeverAsksInput;

export type ActEffect = { readonly effect: "act" } & AsksSometimesInput;

export type AskEffect = { readonly effect: "ask" } & AsksAlwaysInput;

export type ProcedureEffect = ReadEffect | ActEffect | AskEffect;

interface ChangeWordingInput {
  readonly done: string;
  readonly undo?: string;
}

interface ChangesNothingInput {
  readonly done?: never;
  readonly undo?: never;
}

export type ReadCard = CommandWordingInput & ReadEffect & ChangesNothingInput;

export type ChangeCard = CommandWordingInput &
  ChangeWordingInput &
  (ActEffect | AskEffect);

export type WordedCard = ReadCard | ChangeCard;

export type PartCard = { readonly partOf: string } & ProcedureEffect;

export interface ScreenCard {
  readonly none: "window" | "plumbing";
  readonly because: string;
}

export type SeveralCards = readonly [WordedCard, WordedCard, ...WordedCard[]];

export type CommandCard = WordedCard | PartCard | ScreenCard | SeveralCards;

export type CommandsOf<Procedures> = {
  readonly [Procedure in keyof Procedures]: CommandCard;
};

export type OwnCommands = Readonly<Record<string, WordedCard>>;

export type CommandNameOf<Usage extends string> =
  Usage extends `${infer Head} <${string}`
    ? CommandNameOf<Head>
    : Usage extends `${infer Head} [${string}`
      ? CommandNameOf<Head>
      : Usage;

type WordedIn<Card> = Card extends readonly unknown[]
  ? Card[number]
  : Card extends { readonly command: string }
    ? Card
    : never;

export type EveryCard<Tables> = {
  [Table in keyof Tables]: {
    [Key in keyof Tables[Table]]: WordedIn<Tables[Table][Key]>;
  }[keyof Tables[Table]];
}[keyof Tables];

export type CommandNamesOf<Card> = Card extends {
  readonly command: infer Usage extends string;
}
  ? CommandNameOf<Usage>
  : never;

export type CardNamed<Card, Name extends string> = Card extends {
  readonly command: infer Usage extends string;
}
  ? CommandNameOf<Usage> extends Name
    ? Card
    : never
  : never;

type OneWord<Word extends string> = Word extends `<${infer Name}...>`
  ? { readonly [Key in Name]: readonly string[] }
  : Word extends `[${infer Name}...]`
    ? { readonly [Key in Name]: readonly string[] }
    : Word extends `<${infer Name}>`
      ? { readonly [Key in Name]: string }
      : Word extends `[${infer Name}]`
        ? { readonly [Key in Name]: string | null }
        : unknown;

export type WordsOf<Usage extends string> =
  Usage extends `${infer Word} ${infer Rest}`
    ? OneWord<Word> & WordsOf<Rest>
    : OneWord<Usage>;

type OptionGiven<Option> = Option extends { readonly many: true }
  ? readonly string[]
  : Option extends { readonly value: string }
    ? string | null
    : boolean;

export type OptionsOf<Card> = Card extends { readonly options: infer Options }
  ? { readonly [Name in keyof Options]: OptionGiven<Options[Name]> }
  : unknown;

export type PartsMissing<Tables, Name extends string> = {
  [Table in keyof Tables]: {
    [Key in keyof Tables[Table]]: Tables[Table][Key] extends {
      readonly partOf: infer Whole extends string;
    }
      ? Whole extends Name
        ? never
        : Whole
      : never;
  }[keyof Tables[Table]];
}[keyof Tables];

function isSeveral(card: CommandCard): card is SeveralCards {
  return Array.isArray(card);
}

export function commandNameOf(usage: string): string {
  return usage
    .split(" ")
    .filter((word) => !/^[<[]/u.test(word))
    .join(" ");
}

export function wordedCardsOf(card: CommandCard): readonly WordedCard[] {
  if (isSeveral(card)) {
    return card;
  }
  return "command" in card ? [card] : [];
}

export function effectsOf(card: CommandCard): readonly ProcedureEffect[] {
  if (isSeveral(card)) {
    return card;
  }
  return "effect" in card ? [card] : [];
}
