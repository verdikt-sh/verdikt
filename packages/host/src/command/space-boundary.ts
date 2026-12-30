import type { Actor } from "@repo/host/command/actor";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { UNMARKED_LISTS } from "@repo/host/command/unmarked-lists";

type Space = string | null;

export interface CommandSpaces {
  shown(): Promise<Space>;
  spacesOfOrgs(orgIds: readonly string[]): Promise<ReadonlyMap<string, Space>>;
  spacesOf(taskIds: readonly string[]): Promise<ReadonlyMap<string, Space>>;
  tasksOfSessions(
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;
  tasksOfRuns(runIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export interface EnteringCall {
  readonly path: string;
  readonly input: unknown;
  readonly asksForAudience: boolean;
}

export interface LeaveOptions {
  readonly path: string;
  readonly refuseWhole?: boolean;
}

type Marker =
  | { readonly kind: "org"; readonly orgId: string | null }
  | { readonly kind: "task"; readonly taskId: string }
  | { readonly kind: "none" };

type Pruned =
  | { readonly kind: "kept"; readonly value: unknown }
  | { readonly kind: "refused" };

const NO_MARKER: Marker = { kind: "none" };
const REFUSED: Pruned = { kind: "refused" };

const TEAM_READS_OF_A_SPACE = new Set([
  "team.board",
  "team.watchBoard",
  "team.task",
  "team.watchTask",
]);

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isStream(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    Symbol.asyncIterator in value &&
    !Array.isArray(value)
  );
}

function namesAnOrg(
  value: Record<string, unknown>,
): value is Record<string, unknown> & { readonly orgId: string | null } {
  return (
    Object.hasOwn(value, "orgId") &&
    (typeof value.orgId === "string" || value.orgId === null)
  );
}

function markerOf(value: unknown): Marker {
  if (!isPlain(value)) {
    return NO_MARKER;
  }
  if (namesAnOrg(value)) {
    return { kind: "org", orgId: value.orgId };
  }
  if (typeof value.taskId === "string") {
    return { kind: "task", taskId: value.taskId };
  }
  return isPlain(value.task) ? markerOf(value.task) : NO_MARKER;
}

function marksIn(
  value: unknown,
  found: { orgIds: Set<string>; taskIds: Set<string> },
): void {
  const marker = markerOf(value);
  if (marker.kind === "org" && marker.orgId !== null) {
    found.orgIds.add(marker.orgId);
  } else if (marker.kind === "task") {
    found.taskIds.add(marker.taskId);
  }
  const inner = Array.isArray(value)
    ? value
    : isPlain(value)
      ? Object.values(value)
      : [];
  for (const item of inner) {
    marksIn(item, found);
  }
}

interface NamedInInput {
  readonly orgIds: (string | null)[];
  readonly taskIds: string[];
  readonly sessionIds: string[];
  readonly runIds: string[];
  shown: boolean;
}

function strings(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  return Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];
}

function namedIn(input: unknown, named: NamedInInput): NamedInInput {
  if (Array.isArray(input)) {
    for (const item of input) {
      namedIn(item, named);
    }
    return named;
  }
  if (!isPlain(input)) {
    return named;
  }
  if (namesAnOrg(input)) {
    named.orgIds.push(input.orgId);
  } else if (input.kind === "mine") {
    named.orgIds.push(null);
  }
  named.taskIds.push(...strings(input.taskId), ...strings(input.taskIds));
  named.sessionIds.push(...strings(input.sessionId));
  named.runIds.push(...strings(input.runId));
  for (const inner of Object.values(input)) {
    namedIn(inner, named);
  }
  return named;
}

function secretSpaceIn(input: unknown, named: NamedInInput): void {
  const from: unknown = isPlain(input) ? input.from : undefined;
  if (!isPlain(from)) {
    return;
  }
  if (typeof from.space === "string" || from.space === null) {
    named.orgIds.push(from.space);
  }
  if (Object.hasOwn(from, "taskId") && from.taskId === null) {
    named.shown = true;
  }
}

function inOwnSpace(input: unknown, own: Space): unknown {
  const given = isPlain(input) ? input : {};
  return given.space === undefined || given.space === "shown"
    ? { ...given, space: { orgId: own } }
    : input;
}

function tasksOf(
  ids: readonly string[],
  read: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>>,
): Promise<ReadonlyMap<string, string>> {
  return ids.length === 0
    ? Promise.resolve(new Map<string, string>())
    : read([...new Set(ids)]);
}

function spaceIn(orgs: ReadonlyMap<string, Space>, orgId: Space): Space {
  return orgId === null ? null : (orgs.get(orgId) ?? null);
}

function otherSpace(): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.OTHER_SPACE",
    message:
      "This belongs to another space: an agent reaches only the space of its own task, its organization or Personal.",
  });
}

function unknownSpace(): CommandRefusal {
  return new CommandRefusal({
    code: "COMMAND.UNKNOWN_SPACE",
    message:
      "The task of this session is gone, so Verdikt cannot tell which space it may reach.",
  });
}

export class SpaceBoundary {
  private ownSpace: Promise<Space> | null = null;
  private readonly knownTasks = new Map<string, Space>();
  private readonly lookedTasks = new Set<string>();
  private readonly knownOrgs = new Map<string, Space>();

  private readonly taskId: string | null;

  public constructor(
    private readonly actor: Actor,
    private readonly spaces: CommandSpaces,
  ) {
    this.taskId = actor.kind === "person" ? null : actor.taskId;
  }

  public again(): SpaceBoundary {
    return new SpaceBoundary(this.actor, this.spaces);
  }

  public async enter({
    path,
    input,
    asksForAudience,
  }: EnteringCall): Promise<unknown> {
    if (this.taskId === null) {
      return input;
    }
    const own = await this.own();
    const called = TEAM_READS_OF_A_SPACE.has(path)
      ? inOwnSpace(input, own)
      : input;
    const named = namedIn(called, {
      orgIds: [],
      taskIds: [],
      sessionIds: [],
      runIds: [],
      shown: path.startsWith("team.") && !TEAM_READS_OF_A_SPACE.has(path),
    });
    if (path.startsWith("flowSecret.")) {
      secretSpaceIn(called, named);
    }
    if (named.shown && (await this.spaces.shown()) !== own) {
      throw otherSpace();
    }
    const asked = named.orgIds.filter(
      (orgId) => !(asksForAudience && orgId !== null),
    );
    const orgs = await this.spacesOfOrgs(asked);
    if (asked.some((orgId) => spaceIn(orgs, orgId) !== own)) {
      throw otherSpace();
    }
    const [ofSessions, ofRuns] = await Promise.all([
      tasksOf(named.sessionIds, (ids) => this.spaces.tasksOfSessions(ids)),
      tasksOf(named.runIds, (ids) => this.spaces.tasksOfRuns(ids)),
    ]);
    const taskIds = [
      ...named.taskIds,
      ...ofSessions.values(),
      ...ofRuns.values(),
    ];
    const known = await this.spacesOfTasks(taskIds);
    if (
      taskIds.some((taskId) => known.has(taskId) && known.get(taskId) !== own)
    ) {
      throw otherSpace();
    }
    return called;
  }

  public async leave(
    output: unknown,
    { path, refuseWhole = true }: LeaveOptions,
  ): Promise<unknown> {
    if (this.taskId === null) {
      return output;
    }
    if (isStream(output)) {
      return this.streamed(path, output);
    }
    const pruned = await this.pruned(path, output);
    if (pruned.kind === "kept") {
      return pruned.value;
    }
    if (refuseWhole) {
      throw otherSpace();
    }
    return output;
  }

  private async *streamed(
    path: string,
    pieces: AsyncIterable<unknown>,
  ): AsyncGenerator {
    for await (const piece of pieces) {
      const pruned = await this.pruned(path, piece);
      if (pruned.kind === "kept") {
        yield pruned.value;
      }
    }
  }

  private async pruned(path: string, value: unknown): Promise<Pruned> {
    const own = await this.own();
    const found = { orgIds: new Set<string>(), taskIds: new Set<string>() };
    marksIn(value, found);
    const [orgs, tasks] = await Promise.all([
      this.spacesOfOrgs([...found.orgIds]),
      this.spacesOfTasks([...found.taskIds]),
    ]);
    const unmarkedKept = UNMARKED_LISTS.has(path);
    const inOwn = (marker: Marker): boolean => {
      if (marker.kind === "org") {
        return spaceIn(orgs, marker.orgId) === own;
      }
      if (marker.kind === "task") {
        return !tasks.has(marker.taskId) || tasks.get(marker.taskId) === own;
      }
      return true;
    };
    const keptItem = (item: unknown, placed: boolean): boolean => {
      const marker = markerOf(item);
      if (marker.kind !== "none") {
        return inOwn(marker);
      }
      return placed || unmarkedKept || !isPlain(item);
    };
    const prune = (item: unknown, placed: boolean): unknown => {
      const inside = placed || markerOf(item).kind !== "none";
      if (Array.isArray(item)) {
        return item
          .filter((one) => keptItem(one, placed))
          .map((one) => prune(one, placed));
      }
      if (isPlain(item)) {
        return Object.fromEntries(
          Object.entries(item).map(([name, one]) => [name, prune(one, inside)]),
        );
      }
      return item;
    };
    return inOwn(markerOf(value))
      ? { kind: "kept", value: prune(value, false) }
      : REFUSED;
  }

  private own(): Promise<Space> {
    const { taskId } = this;
    if (taskId === null) {
      return Promise.resolve(null);
    }
    this.ownSpace ??= this.spacesOfTasks([taskId]).then((known) => {
      const space = known.get(taskId);
      if (space === undefined) {
        throw unknownSpace();
      }
      return space;
    });
    return this.ownSpace;
  }

  private async spacesOfOrgs(
    orgIds: readonly Space[],
  ): Promise<ReadonlyMap<string, Space>> {
    const unseen = [
      ...new Set(orgIds.filter((orgId) => orgId !== null)),
    ].filter((orgId) => !this.knownOrgs.has(orgId));
    if (unseen.length > 0) {
      const found = await this.spaces.spacesOfOrgs(unseen);
      for (const orgId of unseen) {
        this.knownOrgs.set(orgId, found.get(orgId) ?? null);
      }
    }
    return this.knownOrgs;
  }

  private async spacesOfTasks(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, Space>> {
    const unseen = [...new Set(taskIds)].filter(
      (id) => !this.lookedTasks.has(id),
    );
    if (unseen.length > 0) {
      const found = await this.spaces.spacesOf(unseen);
      for (const taskId of unseen) {
        this.lookedTasks.add(taskId);
        const space = found.get(taskId);
        if (space !== undefined) {
          this.knownTasks.set(taskId, space);
        }
      }
    }
    return this.knownTasks;
  }
}
