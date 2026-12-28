import {
  type CommandEntry,
  type CommandTree,
  nearestOf,
} from "@repo/host/command/command-tree";

export type Meant =
  | { readonly entry: CommandEntry; readonly isSure: boolean }
  | { readonly noun: string };

const NOUNS: ReadonlyMap<string, string> = new Map([
  ["setting", "preference"],
  ["config", "preference"],
  ["configuration", "preference"],
  ["pref", "preference"],
  ["org", "organization"],
  ["organisation", "organization"],
  ["team", "organization"],
  ["user", "member"],
  ["people", "member"],
  ["doc", "document"],
  ["thread", "comment"],
  ["workflow", "flow"],
  ["repository", "repo"],
  ["project", "repo"],
  ["conversation", "session"],
  ["chat", "session"],
]);

const MAKE = ["new", "create", "add", "write", "invite", "connect"];
const PLAY = ["run", "on", "new", "again", "rerun", "resume"];
const REMOVE = ["delete", "remove", "discard", "revoke", "clear"];
const PUT_AWAY = ["archive", "off", "stop", "resolve", "disconnect"];
const PRINT = ["show", "read", "screen", "logs", "get", "list"];
const OPEN = ["open", ...PRINT];
const LIST = ["list", "show"];
const CHANGE = ["set", "change", "edit", "rename"];
const SAY = ["send", "reply", "answer", "add"];
const FOLLOW = ["watch", "show", "list"];

const VERBS: ReadonlyMap<string, readonly string[]> = new Map([
  ...["create", "new", "make", "add"].map((verb) => [verb, MAKE] as const),
  ...["start", "launch", "begin"].map(
    (verb) => [verb, ["new", ...PLAY, ...MAKE]] as const,
  ),
  ...["run", "play", "exec", "execute"].map((verb) => [verb, PLAY] as const),
  ...["rm", "delete", "remove", "del", "destroy", "erase"].map(
    (verb) => [verb, [...REMOVE, ...PUT_AWAY]] as const,
  ),
  ...["close", "finish", "done", "end", "complete"].map(
    (verb) => [verb, ["resolve", ...PUT_AWAY, ...REMOVE]] as const,
  ),
  ...["stop", "kill", "cancel", "abort", "disable"].map(
    (verb) => [verb, ["stop", "off", "interrupt"]] as const,
  ),
  ...["show", "read", "view", "get", "cat", "print", "info"].map(
    (verb) => [verb, PRINT] as const,
  ),
  ["open", OPEN],
  ["status", ["status", "show", "list"]],
  ...["ls", "list", "all"].map((verb) => [verb, LIST] as const),
  ...["edit", "update", "change", "set", "modify"].map(
    (verb) => [verb, CHANGE] as const,
  ),
  ["title", ["rename"]],
  ...["share", "publish"].map(
    (verb) => [verb, ["move-to-organization", "link"]] as const,
  ),
  ...["send", "say", "tell", "message", "write", "post", "prompt"].map(
    (verb) => [verb, [...SAY, "new"]] as const,
  ),
  ...["reply", "answer", "respond"].map(
    (verb) => [verb, ["reply", "answer", "press", "send"]] as const,
  ),
  ...["approve", "accept", "allow", "yes"].map(
    (verb) => [verb, ["approve", "trust", "answer"]] as const,
  ),
  ...["reject", "refuse", "deny", "no"].map(
    (verb) => [verb, ["reject", "revoke", "answer"]] as const,
  ),
  ...["retry", "rerun", "replay", "redo", "restart"].map(
    (verb) => [verb, ["again", "rerun", "restart", "on"]] as const,
  ),
  ...["resume", "continue", "unpause", "wake"].map(
    (verb) => [verb, ["resume", "continue", "on", "restore"]] as const,
  ),
  ...["pause", "hold", "suspend"].map(
    (verb) => [verb, ["pause", "off"]] as const,
  ),
  ...["wait", "follow", "watch", "tail"].map((verb) => [verb, FOLLOW] as const),
  ...["log", "logs", "output"].map(
    (verb) => [verb, ["logs", "screen", "show"]] as const,
  ),
  ...["unarchive", "reopen", "undo", "recover"].map(
    (verb) => [verb, ["restore", "reopen", "on"]] as const,
  ),
]);

const EVERYWHERE: ReadonlyMap<string, string> = new Map([
  ["find", "search"],
  ["grep", "search"],
  ["look", "search"],
  ["search", "search"],
  ["query", "search"],
]);

function singular(word: string): string {
  return word.length > 2 && word.endsWith("s") ? word.slice(0, -1) : word;
}

export class CommandMeanings {
  private readonly ways: ReadonlyMap<string, CommandEntry>;

  public constructor(private readonly tree: CommandTree) {
    this.ways = new Map(
      tree.entries
        .toReversed()
        .flatMap((entry) =>
          (entry.card.also ?? []).map((way) => [way, entry] as const),
        ),
    );
  }

  public meant(first: string, second: string): Meant | null {
    const noun = this.nounOf(first);
    if (noun !== null) {
      return this.verbMeant(noun, second);
    }
    const everywhere = EVERYWHERE.get(first);
    if (everywhere !== undefined) {
      return this.sure(this.tree.named(everywhere));
    }
    const turned = this.nounOf(second);
    if (turned !== null && VERBS.has(first)) {
      return this.verbMeant(turned, first);
    }
    const way = this.ways.get(`${first} ${second}`.trim());
    if (way !== undefined) {
      return this.sure(way);
    }
    const near = nearestOf(first, this.tree.nouns);
    return near === null ? null : this.verbMeant(near, second);
  }

  private nounOf(word: string): string | null {
    const one = singular(word);
    const known = [word, one, NOUNS.get(word), NOUNS.get(one)];
    return known.find((noun) => this.isNoun(noun)) ?? null;
  }

  private isNoun(noun: string | undefined): boolean {
    return noun !== undefined && this.tree.nouns.includes(noun);
  }

  private sure(entry: CommandEntry | null): Meant | null {
    return entry && { entry, isSure: true };
  }

  private verbMeant(noun: string, verb: string): Meant | null {
    if (verb === "") {
      return { noun };
    }
    const exact = this.tree.named(`${noun} ${verb}`);
    if (exact !== null) {
      return { entry: exact, isSure: false };
    }
    const way = this.ways.get(`${noun} ${verb}`);
    if (way !== undefined) {
      return this.sure(way);
    }
    const everywhere = EVERYWHERE.get(verb);
    if (everywhere !== undefined) {
      return this.sure(this.tree.named(everywhere));
    }
    const verbs = this.tree.verbsOf(noun).flatMap((known) => known.verb ?? []);
    const near =
      (VERBS.get(verb) ?? []).find((known) => verbs.includes(known)) ??
      nearestOf(verb, verbs);
    const entry = near === null ? null : this.tree.named(`${noun} ${near}`);
    return entry === null ? { noun } : { entry, isSure: false };
  }
}
