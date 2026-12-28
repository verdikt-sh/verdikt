import type {
  CallAnswer,
  CommandOutput,
  CommandPlan,
  CommandRunner,
  NameScopeOptions,
  ObjectKind,
  PlannedCall,
  ProcedurePath,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { mistyped, notBuilt } from "@repo/host/command/command-refusal";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { placeholdersOf } from "@repo/host/command/command-usage";
import {
  type CommandLine,
  type GivenOption,
  type GivenWord,
} from "@repo/host/command/command-words";
import { waitFor } from "@repo/host/command/started-work";
import type { CommandName } from "@repo/sdk/commands";

export interface CardDone {
  readonly answers: readonly CallAnswer[];
  readonly calls: readonly PlannedCall[];
  readonly line: CommandLine;
  readonly at: RunnerPlace;
  readonly waits: boolean;
}

export interface CardFieldsOptions {
  readonly defaults?: Readonly<Record<string, unknown>>;
  readonly before?: (
    planned: Pick<CardDone, "calls" | "line" | "at">,
  ) => Promise<void>;
  readonly after?: (done: CardDone) => Promise<CommandOutput | null>;
  readonly waits?: true;
}

interface CallBuild {
  readonly line: CommandLine;
  readonly at: RunnerPlace;
  readonly fields: CardFieldsOptions;
  readonly item: string | null;
  readonly used: Set<string>;
}

interface Resolved {
  readonly value: unknown;
  readonly title: string | null;
}

interface ScopeKept {
  taskId: string | null;
  runId: string | null;
  orgId: string | null;
}

interface FieldPlace {
  readonly build: CallBuild;
  readonly scope: ScopeKept;
}

const KINDS: ReadonlyMap<string, ObjectKind> = new Map([
  ["taskId", "task"],
  ["sessionId", "session"],
  ["repoId", "repo"],
  ["orgId", "organization"],
  ["runId", "run"],
  ["seq", "step"],
  ["memberId", "member"],
  ["deviceId", "device"],
  ["questionId", "question"],
  ["flowId", "flow"],
]);

const SAME_FIELD: ReadonlyMap<string, readonly string[]> = new Map([
  ["path", ["document", "file"]],
  ["id", ["flow"]],
  ["name", ["name", "document", "export"]],
  ["body", ["text"]],
  ["dir", ["variant"]],
  ["itemId", ["app"]],
  ["linkId", ["link"]],
  ["startRef", ["branch"]],
  ["ref", ["branch"]],
  ["permissionMode", ["permission"]],
  ["fastMode", ["fast"]],
  ["key", ["output"]],
  ["keys", ["key"]],
  ["stepId", ["step"]],
]);

const SCOPES_FIRST = ["taskId", "orgId", "runId"];

const NOT_NAMED_BY_ID: ReadonlyMap<string, ObjectKind> = new Map([
  ["document", "document"],
  ["flow", "flow"],
]);

function isProcedurePath(path: string): path is ProcedurePath {
  return COMMAND_TREE.cardAt(path) !== null && !/^(host|electron)/u.test(path);
}

function acceptedBy(schema: unknown, value: unknown): boolean {
  const standard: unknown = Reflect.get(Object(schema), "~standard");
  const validate: unknown = Reflect.get(Object(standard), "validate");
  if (typeof validate !== "function") {
    return true;
  }
  const checked: unknown = Reflect.apply(validate, standard, [value]);
  return Reflect.get(Object(checked), "issues") === undefined;
}

function readingsOf(value: unknown): unknown[] {
  if (typeof value !== "string") {
    return [value];
  }
  const flags = new Map<string, unknown>([
    ["on", true],
    ["off", false],
    ["true", true],
    ["false", false],
    ["none", null],
  ]);
  return [
    value,
    ...(flags.has(value) ? [flags.get(value)] : []),
    ...(value.trim() !== "" && Number.isFinite(Number(value))
      ? [Number(value)]
      : []),
  ];
}

function coerced(schema: unknown, value: unknown): unknown {
  return (
    readingsOf(value).find((reading) => acceptedBy(schema, reading)) ?? value
  );
}

function isGiven(value: GivenOption | GivenWord | undefined): boolean {
  return (
    value !== undefined &&
    value !== null &&
    value !== false &&
    !(Array.isArray(value) && value.length === 0)
  );
}

export function repoOf(
  cwd: string,
  repos: readonly { id: string; root: string; name: string }[],
): { id: string; name: string } | null {
  return (
    repos
      .filter(({ root }) => cwd === root || cwd.startsWith(`${root}/`))
      .toSorted((left, right) => right.root.length - left.root.length)[0] ??
    null
  );
}

export function runIdIn(input: unknown): string | null {
  const runId: unknown = Reflect.get(Object(input), "runId");
  return typeof runId === "string" ? runId : null;
}

function detailOf(
  { words, options }: CommandLine,
  subject: string | null,
): string | null {
  const told = Object.entries({ ...words, ...options }).flatMap(
    ([name, value]) =>
      name === subject || !isGiven(value)
        ? []
        : [
            value === true
              ? name
              : `${name}: ${Array.isArray(value) ? value.join(", ") : String(value)}`,
          ],
  );
  return told.length === 0 ? null : told.join(", ");
}

export class CardRunner<
  Name extends CommandName,
> implements CommandRunner<Name> {
  public constructor(
    private readonly name: Name,
    private readonly fields: CardFieldsOptions = {},
  ) {}

  public async plan({ line, at }: RunnerInput<Name>): Promise<CommandPlan> {
    const { entry, words, ownObject } = line;
    const path = `${entry.table}.${entry.key}`;
    if (!isProcedurePath(path)) {
      throw notBuilt(`"${this.name}"`);
    }
    this.refuseUnbuilt(line);
    const many = placeholdersOf(entry.card.command).find((place) => place.many);
    const given = many === undefined ? null : (words[many.name] ?? null);
    const together =
      many !== undefined && at.shapeOf(path).has(`${many.name}s`);
    const items: readonly (string | null)[] =
      together ||
      given === null ||
      typeof given === "string" ||
      ownObject !== null
        ? [null]
        : given;
    const calls: PlannedCall[] = [];
    const used = new Set<string>();
    for (const item of items) {
      calls.push(
        await this.callOf(path, { line, at, item, used, fields: this.fields }),
      );
    }
    this.refuseUnused(line, used);
    const { before, after } = this.fields;
    await before?.({ calls, line, at });
    const runId = runIdIn(calls[0]?.input);
    return {
      kind: "do",
      calls,
      ...(runId === null
        ? {}
        : { lookAgain: waitFor(runId), started: () => ({ runId }) }),
      ...(after === undefined
        ? {}
        : {
            after: (answers, { waits }) =>
              after({ answers, calls, line, at, waits }),
          }),
    };
  }

  private refuseUnbuilt({ shared, entry }: CommandLine): void {
    if (shared.wait && this.fields.waits !== true) {
      throw notBuilt(`--wait of "${entry.name}"`);
    }
    if (shared.watch) {
      throw notBuilt(`--watch of "${entry.name}"`);
    }
  }

  private refuseUnused(
    { entry, options }: CommandLine,
    used: ReadonlySet<string>,
  ): void {
    const left = Object.entries(options).find(
      ([name, value]) => isGiven(value) && !used.has(name),
    );
    if (left !== undefined) {
      throw notBuilt(`--${left[0]} of "${entry.name}"`);
    }
  }

  private async callOf(
    path: ProcedurePath,
    build: CallBuild,
  ): Promise<PlannedCall> {
    const shape = build.at.shapeOf(path);
    const input: Record<string, unknown> = {};
    const scope: ScopeKept = { taskId: null, runId: null, orgId: null };
    const titles = new Map<string, Resolved>();
    const names = [
      ...SCOPES_FIRST.filter((name) => shape.has(name)),
      ...[...shape.keys()].filter((name) => !SCOPES_FIRST.includes(name)),
    ];
    for (const name of names) {
      const resolved = await this.fieldOf(name, { build, scope });
      if (resolved === null) {
        continue;
      }
      titles.set(name, resolved);
      input[name] = coerced(shape.get(name), resolved.value);
      if (name in scope) {
        Reflect.set(scope, name, resolved.value);
      }
    }
    return {
      path,
      input: shape.size === 0 ? this.wordsAsInput(build) : input,
      about: this.aboutOf(build, titles),
    };
  }

  private wordsAsInput({ line, used }: CallBuild): unknown {
    const given = Object.entries({ ...line.words, ...line.options });
    for (const [name] of given) {
      used.add(name);
    }
    return given.length === 0 ? undefined : Object.fromEntries(given);
  }

  private aboutOf(
    { line, item }: CallBuild,
    titles: ReadonlyMap<string, Resolved>,
  ): PlannedCall["about"] {
    const [first] = placeholdersOf(line.entry.card.command);
    const detail = detailOf(line, first?.name ?? null);
    if (first === undefined) {
      const about = titles.get("taskId") ?? titles.get("sessionId");
      return { title: about?.title ?? null, detail };
    }
    const found = [...titles].find(
      ([name, { title }]) =>
        title !== null &&
        (KINDS.get(name) ?? NOT_NAMED_BY_ID.get(first.name)) === first.name,
    )?.[1];
    const word = item ?? line.words[first.name] ?? null;
    if (found === undefined) {
      return { title: typeof word === "string" ? word : null, detail };
    }
    return {
      title: found.title,
      id: typeof found.value === "string" ? found.value : null,
      detail,
    };
  }

  private async fieldOf(
    name: string,
    { build, scope }: FieldPlace,
  ): Promise<Resolved | null> {
    const { line, at, fields } = build;
    const fixed = line.entry.card.fixed?.[name];
    if (fixed !== undefined) {
      return { value: fixed, title: null };
    }
    const kind = KINDS.get(name);
    if (kind !== undefined) {
      return this.objectOf(kind, { build, scope });
    }
    for (const source of [name, ...(SAME_FIELD.get(name) ?? [])]) {
      const given = this.givenAs(source, build);
      if (given === null) {
        continue;
      }
      const named = NOT_NAMED_BY_ID.get(source);
      if (named === undefined || typeof given !== "string") {
        return { value: given, title: null };
      }
      const found = await at.names.find(named, { word: given, scope });
      return {
        value: name === "name" ? found.title : found.id,
        title: found.title,
      };
    }
    const byDefault = fields.defaults?.[name];
    if (byDefault !== undefined) {
      return { value: byDefault, title: null };
    }
    return name === "id" ? { value: at.mint(), title: null } : null;
  }

  private givenAs(
    source: string,
    { line, item, used }: CallBuild,
  ): GivenOption | GivenWord {
    const many = placeholdersOf(line.entry.card.command).find(
      (place) => place.name === source && place.many,
    );
    if (many !== undefined && item !== null) {
      return item;
    }
    if (source in line.options) {
      used.add(source);
    }
    const given = line.words[source] ?? line.options[source] ?? null;
    return isGiven(given) ? given : null;
  }

  private async objectOf(
    kind: ObjectKind,
    { build, scope }: FieldPlace,
  ): Promise<Resolved | null> {
    const { line, at } = build;
    const given = this.givenAs(kind, build);
    const word =
      typeof given === "string" && given !== "" && line.ownObject !== kind
        ? given
        : null;
    const found = await this.namedOf(kind, { word, line, at, scope });
    return found && { value: found.id, title: found.title };
  }

  private async namedOf(
    kind: ObjectKind,
    {
      word,
      line: { shared },
      at,
      scope,
    }: {
      word: string | null;
      line: CommandLine;
      at: RunnerPlace;
      scope: NameScopeOptions;
    },
  ): Promise<{ id: string; title: string } | null> {
    if (kind === "task" || kind === "session") {
      const named = word ?? shared[kind];
      return named === null ? at.names.own(kind) : at.names.find(kind, named);
    }
    if (kind === "organization") {
      return at.names.organization(word ?? shared.organization);
    }
    if (kind === "run") {
      const task = shared.task;
      const taskId =
        task === null ? null : (await at.names.find("task", task)).id;
      return at.names.run(word ?? shared.run, taskId);
    }
    if (word !== null) {
      return at.names.find(kind, { word, scope });
    }
    if (kind === "repo") {
      const { repos } = await at.host.repo.list();
      const here = repoOf(at.cwd, repos);
      if (here === null) {
        throw mistyped(
          "Say which repo with --repo, or run it inside a repo.",
          "verdikt repo list",
        );
      }
      return { id: here.id, title: here.name };
    }
    return null;
  }
}

export function fromCard<Name extends CommandName>(
  name: Name,
  fields: CardFieldsOptions = {},
): CommandRunner<Name> {
  return new CardRunner(name, fields);
}
