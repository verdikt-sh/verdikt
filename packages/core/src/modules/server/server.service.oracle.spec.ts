import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import {
  type Device,
  type DirectoryMember,
  SERVER_API_PORT,
  type ServerAnswer,
  type SessionKey,
  type SignInInput,
  type SignInRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import type {
  ServerCompatibility,
  ServerIdentity,
} from "@repo/core/modules/server/domain/server/server.types";
import {
  type ServerConnection,
  ServerService,
} from "@repo/core/modules/server/server.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  type ActionOf,
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  soloServerModules,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import * as fc from "fast-check";

type Mood = "up" | "down" | "busy";
type Versions = "together" | "app too old" | "server too old";
type Late = "ok" | "unauthorized" | "unreachable" | "busy";

type Step =
  | { kind: "connect"; org: number; password: "right" | "wrong" }
  | { kind: "check"; org: number }
  | { kind: "call"; org: number }
  | { kind: "disconnect"; org: number }
  | { kind: "serverGoes"; org: number; mood: Mood }
  | { kind: "serverMoves"; org: number; versions: Versions }
  | { kind: "revoke"; org: number }
  | { kind: "rename"; org: number };

type Action =
  | Step
  | { kind: "relaunch" }
  | { kind: "callDuring"; org: number; during: Step; late: Late };

type History = Action[];

const LAWS: Law[] = [
  {
    id: "connects-only-when-the-server-lets-in",
    statement:
      "Connect opens a session if and only if the server answers, the versions go together and it accepts the password; it says which of these failed, and a failed Connect changes nothing",
    authority:
      'server.service.spec.ts "says the server is unreachable when it does not answer", "says the app is too old for the server, and does not sign in", "says the server refused a wrong password", "says there were too many attempts when the server is busy"',
  },
  {
    id: "a-call-says-why-it-failed",
    statement:
      "a call or a check ends the session only when the server no longer authorises it; an incompatibility refuses the call before the server, a silent server reads unreachable, a busy one too many attempts",
    authority:
      'server.service.spec.ts "refuses every call without calling the server", "says the session ended, and goes back to solo, when a call is no longer authorized"; server GLOSSARY "Check", "Sharing pause"',
  },
  {
    id: "shows-each-organisation-as-last-learned",
    statement:
      "each connected organisation shows its own session, the link of the last answer of this launch and the verdict of the last readable compatibility answer, whatever happens to the other organisation",
    authority:
      'server GLOSSARY "Link", "Incompatibility", "Connection"; ADR-0183: one session per organisation',
  },
  {
    id: "survives-a-relaunch",
    statement:
      "a relaunch finds every session and verdict as they were, with the link unchecked, and no session that ended",
    authority:
      'server GLOSSARY "Session": "The host keeps it [...] until it ends"; server.service.spec.ts "is reachable right after Connect, and unchecked after a relaunch", "holds after a relaunch whose first check gets no answer"',
  },
  {
    id: "signs-out-each-token-it-drops",
    statement:
      "the token of a session the user disconnects or replaces is signed out of its server, and no other token is",
    authority:
      'server.service.spec.ts "signs the session it replaces out of the server", "forgets the session in memory and in the keychain, says so, then signs the token out"',
  },
  {
    id: "announces-every-change",
    statement:
      "each organisation whose connection changed is announced, connected or not as it now is",
    authority:
      'server.service.spec.ts "forgets the session in memory and in the keychain, says so"; ADR-0172: the event runs the sync engine and the sync status again',
  },
  {
    id: "shows-the-organisation-last-connected-while-it-is",
    statement:
      "the current organisation is the last one connected while it is connected, Personal otherwise",
    authority:
      'server GLOSSARY "Current organisation": "the organisation the user chose while it is connected, Personal otherwise", "connecting to an organisation makes it the current one"',
  },
  {
    id: "a-late-answer-touches-only-its-session",
    statement:
      "the answer of a call that comes back after its session ended or was replaced changes nothing of the connection that stands now",
    authority:
      'server.service.spec.ts "an answer that comes back after the session changed"',
  },
];

const LIMITS =
  "The keychain always answers, the clock never moves, and a server is in one mood for the whole of an action. What a call gives back when it is answered after its session ended is not settled, so only its effect on the connections is observed. A new database after a relaunch forgets the current organisation, so it is not observed until the next Connect.";

const ORGS = [
  "0193f5a0-7c1e-7a00-8000-000000000001",
  "0193f5a0-7c1e-7a00-8000-000000000002",
] as const;

const orgPick = fc.nat(ORGS.length - 1);

function stepOf(org: fc.Arbitrary<number>): fc.Arbitrary<Step> {
  return fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("connect" as const),
        org,
        password: fc.constantFrom("right", "right", "right", "wrong"),
      }),
    },
    {
      weight: 3,
      arbitrary: fc.record({ kind: fc.constant("check" as const), org }),
    },
    {
      weight: 2,
      arbitrary: fc.record({ kind: fc.constant("call" as const), org }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant("disconnect" as const), org }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("serverGoes" as const),
        org,
        mood: fc.constantFrom<Mood>("up", "up", "down", "busy"),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("serverMoves" as const),
        org,
        versions: fc.constantFrom<Versions>(
          "together",
          "together",
          "app too old",
          "server too old",
        ),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant("revoke" as const), org }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant("rename" as const), org }),
    },
  );
}

const during: fc.Arbitrary<Action> = orgPick.chain((org) =>
  fc.record({
    kind: fc.constant("callDuring" as const),
    org: fc.constant(org),
    during: stepOf(fc.oneof(fc.constant(org), orgPick)),
    late: fc.constantFrom<Late>("ok", "unauthorized", "unreachable", "busy"),
  }),
);

const histories: fc.Arbitrary<History> = fc
  .array(
    fc.oneof(
      { weight: 7, arbitrary: stepOf(orgPick) },
      {
        weight: 1,
        arbitrary: fc.record({ kind: fc.constant("relaunch" as const) }),
      },
      { weight: 3, arbitrary: during },
    ),
    { maxLength: 14 },
  )
  .map((actions) => [
    { kind: "connect", org: 0, password: "right" },
    ...actions,
  ]);

const OLD: Record<Versions, "app" | "server" | null> = {
  together: null,
  "app too old": "app",
  "server too old": "server",
};

const SILENCE: Record<Exclude<Mood, "up">, string> = {
  down: "unreachable",
  busy: "too many attempts",
};

interface Session {
  token: string;
  organisation: string;
  link: "unchecked" | "reachable" | "unreachable";
  outdated: "app" | "server" | null;
  checked: boolean;
}

interface ModelServer {
  mood: Mood;
  versions: Versions;
  names: number;
  live: Set<string>;
}

interface World {
  servers: ModelServer[];
  sessions: (Session | null)[];
  order: number[];
  tokens: number;
  current: number | null | "unknown";
  signedOut: string[];
  states: string[];
}

function nameOf(org: number, names: number): string {
  return `Organisation ${String(org)}.${String(names)}`;
}

function tokenOf(count: number): string {
  return `token-${String(count)}`;
}

function newWorld(): World {
  return {
    servers: ORGS.map(() => ({
      mood: "up",
      versions: "together",
      names: 0,
      live: new Set(),
    })),
    sessions: ORGS.map(() => null),
    order: [],
    tokens: 0,
    current: null,
    signedOut: [],
    states: [],
  };
}

function serverOf(world: World, org: number): ModelServer {
  const server = world.servers[org];
  if (server === undefined) throw new Error("no such server");
  return server;
}

function sessionOf(world: World, org: number): Session | null {
  return world.sessions[org] ?? null;
}

function drop(world: World, org: number): void {
  world.sessions[org] = null;
  world.order = world.order.filter((kept) => kept !== org);
}

function signOut(world: World, { org, token }: { org: number; token: string }) {
  world.signedOut.push(token);
  const server = serverOf(world, org);
  if (server.mood === "up") server.live.delete(token);
}

function connectIn(world: World, action: ActionOf<Step, "connect">): string {
  const { org } = action;
  const server = serverOf(world, org);
  if (server.mood !== "up") return SILENCE[server.mood];
  if (server.versions !== "together") return server.versions;
  if (action.password === "wrong") return "sign-in refused";
  world.tokens += 1;
  const token = tokenOf(world.tokens);
  server.live.add(token);
  const replaced = sessionOf(world, org);
  if (replaced === null) world.order.push(org);
  else {
    world.states.push("replaced a session");
    signOut(world, { org, token: replaced.token });
  }
  world.sessions[org] = {
    token,
    organisation: nameOf(org, server.names),
    link: "reachable",
    outdated: null,
    checked: true,
  };
  world.current = org;
  if (world.order.length === 2) world.states.push("two organisations");
  return "ok";
}

function checkIn(world: World, org: number): string {
  const session = sessionOf(world, org);
  if (session === null) return "ok";
  const server = serverOf(world, org);
  session.checked = true;
  if (server.mood === "down") {
    session.link = "unreachable";
    if (session.outdated !== null) {
      world.states.push("verdict held without an answer");
    }
    return "ok";
  }
  if (session.link === "unreachable") world.states.push("back in reach");
  session.link = "reachable";
  if (server.mood === "busy") return "ok";
  if (session.outdated !== null && server.versions === "together") {
    world.states.push("verdict lifted");
  }
  session.outdated = OLD[server.versions];
  if (session.outdated !== null) {
    world.states.push(server.versions);
    return "ok";
  }
  if (!server.live.has(session.token)) {
    drop(world, org);
    world.states.push("ended by a check");
    return "session ended";
  }
  session.organisation = nameOf(org, server.names);
  return "ok";
}

function sendIn(world: World, org: number): string | null {
  if (sessionOf(world, org)?.checked === false) checkIn(world, org);
  const session = sessionOf(world, org);
  if (session === null) return "session ended";
  return session.outdated === null ? null : `${session.outdated} too old`;
}

function answerIn(
  world: World,
  { org, answer }: { org: number; answer: Late },
): string {
  const session = sessionOf(world, org);
  if (session === null) return "session ended";
  if (answer === "unauthorized") {
    drop(world, org);
    world.states.push("ended by a call");
    return "session ended";
  }
  session.link = answer === "unreachable" ? "unreachable" : "reachable";
  if (answer === "unreachable") return SILENCE.down;
  return answer === "busy" ? SILENCE.busy : "ok";
}

function answerNow(world: World, org: number): Late {
  const { mood, live } = serverOf(world, org);
  if (mood === "down") return "unreachable";
  if (mood === "busy") return "busy";
  return live.has(sessionOf(world, org)?.token ?? "") ? "ok" : "unauthorized";
}

const STEPS: Handlers<Step, World, string> = {
  connect: connectIn,
  check: (world, { org }) => checkIn(world, org),
  call: (world, { org }) =>
    sendIn(world, org) ??
    answerIn(world, { org, answer: answerNow(world, org) }),
  disconnect: (world, { org }) => {
    const session = sessionOf(world, org);
    if (session !== null) {
      drop(world, org);
      signOut(world, { org, token: session.token });
      world.states.push("disconnected");
    }
    return "ok";
  },
  serverGoes: (world, { org, mood }) => {
    serverOf(world, org).mood = mood;
    return "ok";
  },
  serverMoves: (world, { org, versions }) => {
    serverOf(world, org).versions = versions;
    return "ok";
  },
  revoke: (world, { org }) => {
    serverOf(world, org).live.clear();
    return "ok";
  },
  rename: (world, { org }) => {
    serverOf(world, org).names += 1;
    return "ok";
  },
};

const LATE_OUTCOMES: Record<Exclude<Late, "ok">, string> = {
  unauthorized: "session ended",
  unreachable: "unreachable",
  busy: "too many attempts",
};

function lateOutcome(late: Late): string {
  return late === "ok" ? "not settled" : LATE_OUTCOMES[late];
}

interface Told {
  step: string | null;
  outcome: string;
  after: boolean;
}

function callDuringIn(
  world: World,
  { org, during: step, late }: ActionOf<Action, "callDuring">,
): Told {
  const refused = sendIn(world, org);
  const asked = sessionOf(world, org)?.token ?? null;
  const told = dispatch(STEPS, { subject: world, action: step });
  if (refused !== null) return { step: told, outcome: refused, after: false };
  const after = sessionOf(world, org)?.token !== asked;
  if (after) {
    world.states.push(`late answer: ${late}`);
    return { step: told, outcome: lateOutcome(late), after };
  }
  return { step: told, outcome: answerIn(world, { org, answer: late }), after };
}

function shownIn(world: World): object[] {
  return world.order.map((org) => {
    const session = sessionOf(world, org);
    return {
      orgId: ORGS[org],
      organisation: session?.organisation,
      token: session?.token,
      link: session?.link,
      outdated: session?.outdated,
    };
  });
}

function currentIn({ current, sessions }: World): string | null {
  if (current === "unknown") return "not observed";
  return current === null || (sessions[current] ?? null) === null
    ? null
    : (ORGS[current] ?? null);
}

function simulate(history: History): {
  observations: Observation[];
  states: string[];
} {
  const world = newWorld();
  const observations: Observation[] = [];
  const observe = (checkpoint: string, value: unknown): void => {
    observations.push({ checkpoint, value });
  };
  for (const action of history) {
    if (action.kind === "relaunch") {
      for (const session of world.sessions) {
        if (session !== null) {
          session.link = "unchecked";
          session.checked = false;
          world.states.push("relaunched while connected");
        }
      }
      world.current = "unknown";
      observe("relaunch", shownIn(world));
      continue;
    }
    world.signedOut = [];
    if (action.kind === "callDuring") {
      const { step, outcome, after } = callDuringIn(world, action);
      observe("during", step);
      observe(after ? "late" : "call", outcome);
      observe(after ? "state-after-late" : "state", shownIn(world));
    } else {
      observe(action.kind, dispatch(STEPS, { subject: world, action }));
      observe("state", shownIn(world));
    }
    observe("signed-out", world.signedOut);
    observe("unannounced", []);
    observe("current", currentIn(world));
  }
  return { observations, states: world.states };
}

const UNREACHABLE = { ok: false, failure: "unreachable" } as const;
const UNAUTHORIZED = { ok: false, failure: "unauthorized" } as const;
const BUSY = {
  ok: false,
  failure: "refused",
  reason: "busy",
  retryAfterMs: null,
} as const;

const LATE_ANSWERS: Record<Late, ServerAnswer<Device[]>> = {
  ok: { ok: true, value: [] },
  unauthorized: UNAUTHORIZED,
  unreachable: UNREACHABLE,
  busy: BUSY,
};

const PASSWORD = "correct-horse";

function addressOf(org: number): string {
  return `https://server-${String(org)}.example.com`;
}

interface Hold {
  reached: PromiseWithResolvers<void>;
  answer: PromiseWithResolvers<ServerAnswer<Device[]>>;
}

class ScriptedServers extends FakeServerApiAdapter {
  public readonly servers = newWorld().servers;
  public signedOut: string[] = [];
  private tokens = 0;
  private held: Hold | null = null;

  public constructor() {
    super(null);
  }

  public hold(): Hold {
    this.held = {
      reached: Promise.withResolvers(),
      answer: Promise.withResolvers(),
    };
    return this.held;
  }

  public letGo(): void {
    this.held = null;
  }

  public override async compatibility(
    origin: string,
  ): Promise<ServerAnswer<ServerCompatibility>> {
    const { server } = this.at(origin);
    return this.answer(server, {
      release: server.versions === "server too old" ? "0.0.9" : "0.4.0",
      protocol: server.versions === "server too old" ? 0 : 1,
      appFloor: {
        protocol: server.versions === "app too old" ? 2 : 1,
        release: "0.4.0",
      },
      features: [],
    });
  }

  public override async signIn(
    origin: string,
    input: SignInInput,
  ): Promise<ServerAnswer<{ token: string }, SignInRefusal>> {
    const { server } = this.at(origin);
    if (server.mood === "up" && input.password !== PASSWORD) {
      return { ok: false, failure: "refused", reason: "credentials" };
    }
    this.tokens += 1;
    const token = tokenOf(this.tokens);
    server.live.add(token);
    return this.answer(server, { token });
  }

  public override async me(
    session: SessionKey,
  ): Promise<ServerAnswer<ServerIdentity>> {
    const { org, server } = this.at(session.origin);
    return this.authorised(session, {
      organisation: nameOf(org, server.names),
      organisationId: ORGS[org] ?? null,
      pluginRepository: null,
      memberId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
      email: "alex@example.com",
      role: "member",
      documents: null,
    });
  }

  public override async signOut(
    session: SessionKey,
  ): Promise<ServerAnswer<null>> {
    this.signedOut.push(session.token);
    const { server } = this.at(session.origin);
    if (server.mood === "up") server.live.delete(session.token);
    return this.answer(server, null);
  }

  public override async listDevices(
    session: SessionKey,
  ): Promise<ServerAnswer<Device[]>> {
    const held = this.held;
    this.held = null;
    if (held === null) return this.authorised(session, []);
    held.reached.resolve();
    return held.answer.promise;
  }

  public override async listMemberDirectory(
    session: SessionKey,
  ): Promise<ServerAnswer<DirectoryMember[]>> {
    return this.authorised(session, []);
  }

  private at(origin: string): { org: number; server: ModelServer } {
    const org = ORGS.findIndex((_, index) => addressOf(index) === origin);
    const server = this.servers[org];
    if (server === undefined) throw new Error(`no server at ${origin}`);
    return { org, server };
  }

  private answer<Value>(
    { mood }: ModelServer,
    value: Value,
  ): ServerAnswer<Value> {
    if (mood === "down") return UNREACHABLE;
    return mood === "busy" ? BUSY : { ok: true, value };
  }

  private authorised<Value>(
    session: SessionKey,
    value: Value,
  ): ServerAnswer<Value> {
    const { server } = this.at(session.origin);
    return server.mood === "up" && !server.live.has(session.token)
      ? UNAUTHORIZED
      : this.answer(server, value);
  }
}

const OUTCOMES: Record<string, string> = {
  ServerUnreachableException: "unreachable",
  ServerTooManyAttemptsException: "too many attempts",
  ServerAppTooOldException: "app too old",
  ServerTooOldException: "server too old",
  ServerSignInRefusedException: "sign-in refused",
  ServerSessionEndedException: "session ended",
};

async function outcomeOf(running: Promise<unknown>): Promise<string> {
  try {
    await running;
    return "ok";
  } catch (error) {
    if (!(error instanceof ExceptionBase)) throw error;
    return OUTCOMES[error.constructor.name] ?? error.constructor.name;
  }
}

function shown(connections: readonly ServerConnection[]): object[] {
  return connections.map(({ orgId, session, link, incompatibility }) => ({
    orgId,
    organisation: session.organisation,
    token: session.token,
    link,
    outdated: incompatibility?.outdated ?? null,
  }));
}

type Change = (service: ServerService) => ServerService;

class Launch {
  public readonly api = new ScriptedServers();
  private directory: string | null = null;
  private readonly heard = new Map<string, boolean>();
  private running: { module: TestingModule; service: ServerService } | null =
    null;

  public constructor(private readonly change: Change) {}

  public get service(): ServerService {
    if (this.running === null) throw new Error("the app is not running");
    return this.running.service;
  }

  public async start(): Promise<void> {
    await this.stop();
    this.directory ??= await mkdtemp(join(tmpdir(), "verdikt-connections-"));
    const { module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      env: {
        VERDIKT_HOST_ADAPTERS: "native",
        VERDIKT_APP_VERSION: "0.1.0",
        VERDIKT_DB_PATH: join(this.directory, "app.db"),
      },
      imports: [CqrsModule.forRoot(), ...soloServerModules()],
      overrides: [
        { provide: SERVER_API_PORT, useValue: this.api },
        ...withoutComputerName(),
      ],
    });
    await module.init();
    module.get(EventBus).subscribe((event) => {
      if (event instanceof ServerStateChangedEvent) {
        this.heard.set(event.orgId, event.connected);
      }
    });
    this.running = { module, service: this.change(module.get(ServerService)) };
  }

  public async stop(): Promise<void> {
    await this.running?.module.close();
    this.running = null;
  }

  public async end(): Promise<void> {
    await this.stop();
    if (this.directory !== null) {
      await rm(this.directory, { recursive: true, force: true });
    }
  }

  public listen(): void {
    this.heard.clear();
    this.api.signedOut = [];
  }

  public unannounced(
    before: readonly ServerConnection[],
    after: readonly ServerConnection[],
  ): string[] {
    return ORGS.filter((orgId) => {
      const was = before.find((one) => one.orgId === orgId) ?? null;
      const is = after.find((one) => one.orgId === orgId) ?? null;
      return (
        JSON.stringify(was) !== JSON.stringify(is) &&
        this.heard.get(orgId) !== (is !== null)
      );
    });
  }
}

function orgIdOf(org: number): string {
  return ORGS[org] ?? "";
}

function serverAt({ api }: Launch, org: number): ModelServer {
  const server = api.servers[org];
  if (server === undefined) throw new Error("no such server");
  return server;
}

const DRIVEN: Handlers<Step, Launch, Promise<string>> = {
  connect: ({ service }, { org, password }) =>
    outcomeOf(
      service.connect({
        server: addressOf(org),
        email: "alex@example.com",
        password: password === "right" ? PASSWORD : "wrong",
      }),
    ),
  check: ({ service }, { org }) => outcomeOf(service.check(orgIdOf(org))),
  call: ({ service }, { org }) => outcomeOf(service.listDevices(orgIdOf(org))),
  disconnect: ({ service }, { org }) =>
    outcomeOf(service.disconnect(orgIdOf(org))),
  serverGoes: async (launch, { org, mood }) => {
    serverAt(launch, org).mood = mood;
    return Promise.resolve("ok");
  },
  serverMoves: async (launch, { org, versions }) => {
    serverAt(launch, org).versions = versions;
    return Promise.resolve("ok");
  },
  revoke: async (launch, { org }) => {
    serverAt(launch, org).live.clear();
    return Promise.resolve("ok");
  },
  rename: async (launch, { org }) => {
    serverAt(launch, org).names += 1;
    return Promise.resolve("ok");
  },
};

async function tokenAt(launch: Launch, org: number): Promise<string | null> {
  const connection = await launch.service.connection(orgIdOf(org));
  return connection?.session.token ?? null;
}

async function callDuring(
  launch: Launch,
  { org, during: step, late }: ActionOf<Action, "callDuring">,
): Promise<{ step: string; outcome: string; after: boolean }> {
  const held = launch.api.hold();
  const calling = outcomeOf(launch.service.listDevices(orgIdOf(org)));
  const refused = await Promise.race([
    calling,
    held.reached.promise.then(() => null),
  ]);
  launch.api.letGo();
  const asked = await tokenAt(launch, org);
  const told = await dispatch(DRIVEN, { subject: launch, action: step });
  if (refused !== null) return { step: told, outcome: refused, after: false };
  const after = (await tokenAt(launch, org)) !== asked;
  held.answer.resolve(LATE_ANSWERS[late]);
  const outcome = await calling;
  return {
    step: told,
    outcome: after && late === "ok" ? "not settled" : outcome,
    after,
  };
}

function driverWith(change: Change): Driver<History> {
  return async (history, observe) => {
    const launch = new Launch(change);
    let relaunched = false;
    await launch.start();
    try {
      for (const action of history) {
        if (action.kind === "relaunch") {
          await launch.start();
          relaunched = true;
          observe("relaunch", shown(await launch.service.connections()));
          continue;
        }
        const before = structuredClone(await launch.service.connections());
        launch.listen();
        let after = false;
        if (action.kind === "callDuring") {
          const told = await callDuring(launch, action);
          ({ after } = told);
          observe("during", told.step);
          observe(after ? "late" : "call", told.outcome);
          if (action.during.kind === "connect" && told.step === "ok") {
            relaunched = false;
          }
        } else {
          const told = await dispatch(DRIVEN, { subject: launch, action });
          observe(action.kind, told);
          if (action.kind === "connect" && told === "ok") relaunched = false;
        }
        const now = await launch.service.connections();
        observe(after ? "state-after-late" : "state", shown(now));
        observe("signed-out", launch.api.signedOut);
        observe("unannounced", launch.unannounced(before, now));
        observe(
          "current",
          relaunched
            ? "not observed"
            : await launch.service.shownOrganisation(),
        );
      }
    } finally {
      await launch.end();
    }
  };
}

function keepsTheSessionTheServerRefuses(
  service: ServerService,
): ServerService {
  const check = service.check.bind(service);
  service.check = async (orgId) => {
    const kept = await service.connection(orgId);
    try {
      await check(orgId);
    } catch (error) {
      if (kept === null) throw error;
    }
  };
  return service;
}

function disconnectsEveryOrganisation(service: ServerService): ServerService {
  const disconnect = service.disconnect.bind(service);
  service.disconnect = async () => {
    for (const { orgId } of await service.connections()) {
      await disconnect(orgId);
    }
  };
  return service;
}

const RIGHT = { password: "right" } as const;

const ORACLE: Oracle<History> = {
  name: "connections to the servers",
  owns: [
    "packages/core/src/modules/server/server.service.ts",
    "packages/core/src/modules/server/services/server-calls/server-calls.service.ts",
    "packages/core/src/modules/server/services/server-connections/server-connections.service.ts",
    "packages/core/src/modules/server/services/session-secret/session-secret.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    connect: "connects-only-when-the-server-lets-in",
    "server*": "a-call-says-why-it-failed",
    check: "a-call-says-why-it-failed",
    call: "a-call-says-why-it-failed",
    during: "a-call-says-why-it-failed",
    disconnect: "shows-each-organisation-as-last-learned",
    revoke: "a-call-says-why-it-failed",
    rename: "a-call-says-why-it-failed",
    state: "shows-each-organisation-as-last-learned",
    relaunch: "survives-a-relaunch",
    "signed-out": "signs-out-each-token-it-drops",
    unannounced: "announces-every-change",
    current: "shows-the-organisation-last-connected-while-it-is",
    late: "a-late-answer-touches-only-its-session",
    "state-after-late": "a-late-answer-touches-only-its-session",
  },
  histories,
  constructed: {
    "two organisations, one revoked, then a relaunch": [
      { kind: "connect", org: 0, ...RIGHT },
      { kind: "connect", org: 1, ...RIGHT },
      { kind: "revoke", org: 0 },
      { kind: "check", org: 0 },
      { kind: "relaunch" },
      { kind: "call", org: 1 },
    ],
    "a verdict that holds while the server is down, then lifts": [
      { kind: "connect", org: 0, ...RIGHT },
      { kind: "serverMoves", org: 0, versions: "app too old" },
      { kind: "check", org: 0 },
      { kind: "serverGoes", org: 0, mood: "down" },
      { kind: "check", org: 0 },
      { kind: "relaunch" },
      { kind: "call", org: 0 },
      { kind: "serverMoves", org: 0, versions: "together" },
      { kind: "serverGoes", org: 0, mood: "up" },
      { kind: "check", org: 0 },
    ],
    "each answer that comes back after a reconnection": (
      ["ok", "unauthorized", "unreachable", "busy"] as const
    ).reduce<History>(
      (actions, late) => [
        ...actions,
        {
          kind: "callDuring",
          org: 0,
          during: { kind: "connect", org: 0, ...RIGHT },
          late,
        },
      ],
      [{ kind: "connect", org: 0, ...RIGHT }],
    ),
    "a disconnect in the middle of a call, with another organisation": [
      { kind: "connect", org: 0, ...RIGHT },
      { kind: "connect", org: 1, ...RIGHT },
      {
        kind: "callDuring",
        org: 0,
        during: { kind: "disconnect", org: 0 },
        late: "unauthorized",
      },
      { kind: "disconnect", org: 0 },
    ],
    "a server too old, then a session ended by a call": [
      { kind: "connect", org: 0, ...RIGHT },
      { kind: "serverMoves", org: 0, versions: "server too old" },
      { kind: "check", org: 0 },
      { kind: "serverMoves", org: 0, versions: "together" },
      { kind: "check", org: 0 },
      { kind: "revoke", org: 0 },
      { kind: "call", org: 0 },
    ],
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((service) => service),
  reach: {
    states: [
      "two organisations",
      "replaced a session",
      "disconnected",
      "ended by a check",
      "ended by a call",
      "back in reach",
      "app too old",
      "server too old",
      "verdict held without an answer",
      "verdict lifted",
      "relaunched while connected",
      "late answer: ok",
      "late answer: unauthorized",
      "late answer: unreachable",
      "late answer: busy",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a check that hides the end of the session",
      laws: ["a-call-says-why-it-failed"],
      driver: driverWith(keepsTheSessionTheServerRefuses),
    },
    {
      name: "a disconnect that ends every session",
      laws: [
        "shows-each-organisation-as-last-learned",
        "a-late-answer-touches-only-its-session",
      ],
      driver: driverWith(disconnectsEveryOrganisation),
    },
  ],
};

oracleSuite(ORACLE, { runs: 12 });

const UP_TO_DATE: History = [{ kind: "connect", org: 0, ...RIGHT }];

exhaustiveSuite<History, History, Action>(ORACLE, {
  starts: {
    "one organisation": UP_TO_DATE,
    "two organisations, the second current": [
      ...UP_TO_DATE,
      { kind: "connect", org: 1, ...RIGHT },
    ],
  },
  actions: {
    connect: { kind: "connect", org: 0, ...RIGHT },
    "connect with a wrong password": {
      kind: "connect",
      org: 0,
      password: "wrong",
    },
    check: { kind: "check", org: 0 },
    call: { kind: "call", org: 0 },
    disconnect: { kind: "disconnect", org: 0 },
    "disconnect the other": { kind: "disconnect", org: 1 },
    "the server goes down": { kind: "serverGoes", org: 0, mood: "down" },
    "the server is busy": { kind: "serverGoes", org: 0, mood: "busy" },
    "the server is up": { kind: "serverGoes", org: 0, mood: "up" },
    "the server asks for a newer app": {
      kind: "serverMoves",
      org: 0,
      versions: "app too old",
    },
    "the server goes with the app": {
      kind: "serverMoves",
      org: 0,
      versions: "together",
    },
    "the server ends the session": { kind: "revoke", org: 0 },
    "the organisation is renamed": { kind: "rename", org: 0 },
    relaunch: { kind: "relaunch" },
    "connect again during a call": {
      kind: "callDuring",
      org: 0,
      during: { kind: "connect", org: 0, ...RIGHT },
      late: "unauthorized",
    },
    "disconnect during a call": {
      kind: "callDuring",
      org: 0,
      during: { kind: "disconnect", org: 0 },
      late: "ok",
    },
    "check during a call": {
      kind: "callDuring",
      org: 0,
      during: { kind: "check", org: 0 },
      late: "unreachable",
    },
  },
  history: ({ start, actions }) => [...start, ...actions],
  admissible: null,
  state: null,
});
