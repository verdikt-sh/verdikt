import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";

import { expect, type Page, test } from "@playwright/test";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";

import { dockerTestVariables } from "../../../scripts/test-env/isolated-env.mts";
import { attachServerEvidence } from "./failure-evidence.js";
import { openSpaceMenu } from "./server-screen.js";

const SERVER_MAIN = fileURLToPath(
  new URL("../../server/dist/main.js", import.meta.url),
);

export const ORGANIZATION = "Northwind";

const POSTGRES_IMAGE = "postgres:18-alpine";
const MIGRATION_LOCK_ID = "3853314791062309107";
const GIVE_UP_MS = 30_000;
const STOP_GRACE_MS = 10_000;
const CONTAINER_START_MS = 180_000;

const REQUEST_COMPLETED = "request completed";
const SENT_AS_A_FILE = 'inline; filename="document.txt"';

export type ServerRow = Record<string, unknown>;

export type ServerDump = Record<string, ServerRow[]>;

export type RealServerOptions = {
  env?: Record<string, string>;
  awaitReady?: boolean;
};

const EXTERNAL_POSTGRES = "VERDIKT_E2E_POSTGRES_URL";

type Postgres = {
  uri: string;
  stop: () => Promise<void>;
  run: (command: string[]) => Promise<void>;
};

export type ServerBackup = { database: string; blobs: string };

const postgres: { server: Promise<Postgres> | null } = { server: null };

let databases = 0;

function assertBuilt(): void {
  if (!existsSync(SERVER_MAIN)) {
    throw new Error(
      `${SERVER_MAIN} is missing: build the server first with \`pnpm --filter server build\`.`,
    );
  }
}

async function startContainer(): Promise<StartedPostgreSqlContainer> {
  Object.assign(process.env, dockerTestVariables(process.env));
  const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
  try {
    return await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  } catch (error) {
    throw new Error(
      `The e2e specs against a real server start Postgres through Testcontainers, so they need a running Docker daemon, or ${EXTERNAL_POSTGRES} set to the URL of a Postgres they may create databases on.`,
      { cause: error },
    );
  }
}

async function startPostgres(): Promise<Postgres> {
  const external = process.env[EXTERNAL_POSTGRES] ?? "";
  if (external !== "") {
    return {
      uri: external,
      stop: async () => {},
      run: async ([program = "", ...args]) => {
        const { hostname, port, password } = new URL(external);
        await promisify(execFile)(program, args, {
          env: {
            ...process.env,
            PGHOST: hostname,
            PGPORT: port,
            PGPASSWORD: decodeURIComponent(password),
          },
        });
      },
    };
  }
  const container = await startContainer();
  return {
    uri: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
    run: async (command) => {
      const { exitCode, output } = await container.exec(command);
      if (exitCode !== 0) {
        throw new Error(`${command.join(" ")} failed:\n${output}`);
      }
    },
  };
}

export function useRealPostgres(): void {
  test.beforeAll(async () => {
    test.setTimeout(CONTAINER_START_MS);
    assertBuilt();
    postgres.server = startPostgres();
    await postgres.server;
  });
  test.afterAll(async () => {
    const server = postgres.server;
    postgres.server = null;
    await (await server)?.stop();
  });
}

function postgresOf(): Promise<Postgres> {
  if (postgres.server === null) {
    throw new Error("call useRealPostgres() at the top of the spec file");
  }
  return postgres.server;
}

async function query<Row>(
  connectionString: string,
  text: string,
  values: unknown[] = [],
): Promise<Row[]> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return (await client.query(text, values)).rows as Row[];
  } finally {
    await client.end();
  }
}

async function freshDatabase(): Promise<string> {
  const { uri } = await postgresOf();
  databases += 1;
  const name = `verdikt_${String(process.pid)}_${String(databases)}`;
  await query(uri, `drop database if exists ${name} with (force)`);
  await query(uri, `create database ${name}`);
  const url = new URL(uri);
  url.pathname = `/${name}`;
  return url.toString();
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port =
        typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function appChannel(): string {
  return process.env.VERDIKT_E2E_EXECUTABLE === undefined ? "dev" : "test";
}

export class RealServer {
  public readonly origin: string;
  private child: ChildProcess | null = null;
  private exited: Promise<void> = Promise.resolve();
  private output = "";
  private backups = 0;
  private readonly home = mkdtempSync(join(tmpdir(), "verdikt-real-server-"));

  private readonly blobDir = join(this.home, "blobs");

  public constructor(
    private readonly port: number,
    private readonly databaseUrl: string,
  ) {
    this.origin = `http://localhost:${String(port)}`;
  }

  public async restart(options: RealServerOptions = {}): Promise<void> {
    await this.stop();
    await this.launch(options);
  }

  public async stop(): Promise<void> {
    const child = this.child;
    if (child === null) {
      return;
    }
    this.child = null;
    child.kill("SIGTERM");
    const stopped = await Promise.race([
      this.exited.then(() => true),
      sleep(STOP_GRACE_MS).then(() => false),
    ]);
    if (!stopped) {
      child.kill("SIGKILL");
      await this.exited;
    }
  }

  public async frozen(during: () => Promise<void>): Promise<void> {
    const { child } = this;
    child?.kill("SIGSTOP");
    try {
      await during();
    } finally {
      child?.kill("SIGCONT");
    }
  }

  public async backUp(): Promise<ServerBackup> {
    this.backups += 1;
    const name = `backup-${String(this.backups)}`;
    const { run } = await postgresOf();
    const database = `/tmp/${this.databaseName()}-${name}.dump`;
    await run([
      "pg_dump",
      `--username=${new URL(this.databaseUrl).username}`,
      "--format=custom",
      `--file=${database}`,
      this.databaseName(),
    ]);
    const blobs = join(this.home, name);
    if (existsSync(this.blobDir)) {
      cpSync(this.blobDir, blobs, { recursive: true });
    } else {
      mkdirSync(blobs, { recursive: true });
    }
    return { database, blobs };
  }

  public async restore({ database, blobs }: ServerBackup): Promise<void> {
    await this.stop();
    rmSync(this.blobDir, { recursive: true, force: true });
    cpSync(blobs, this.blobDir, { recursive: true });
    const { run } = await postgresOf();
    const as = `--username=${new URL(this.databaseUrl).username}`;
    const name = this.databaseName();
    await run(["dropdb", as, "--force", name]);
    await run(["createdb", as, name]);
    await run(["pg_restore", as, `--dbname=${name}`, database]);
    await this.launch({});
  }

  public async dispose(): Promise<void> {
    await this.stop();
    rmSync(this.home, { recursive: true, force: true });
  }

  public async firstAdminLink(): Promise<string> {
    const pattern = new RegExp(
      `${this.origin.replaceAll(".", "\\.")}/invite/[A-Za-z0-9_-]{43}`,
    );
    const startedAt = Date.now();
    while (Date.now() - startedAt < GIVE_UP_MS) {
      const found = pattern.exec(this.output);
      if (found !== null) {
        return found[0];
      }
      await sleep(50);
    }
    throw new Error(
      `the server never wrote its first admin link:\n${this.output}`,
    );
  }

  public async createOwner(account: {
    email: string;
    password: string;
  }): Promise<string> {
    return this.accept(await this.firstAdminLink(), account);
  }

  public async accept(
    link: string,
    account: { email: string; password: string },
  ): Promise<string> {
    const token = link.slice(link.lastIndexOf("/") + 1);
    const response = await fetch(`${this.origin}/api/v1/links/accept`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        email: account.email,
        password: account.password,
        deviceName: "e2e harness",
        appVersion: "0.1.0",
      }),
    });
    const body: unknown = await response.json();
    const session: unknown =
      typeof body === "object" && body !== null
        ? Reflect.get(body, "sessionToken")
        : null;
    if (!response.ok || typeof session !== "string") {
      throw new Error(
        `the link was refused: ${String(response.status)} ${JSON.stringify(body)}`,
      );
    }
    return session;
  }

  public async signIn(account: {
    email: string;
    password: string;
  }): Promise<string> {
    const response = await fetch(`${this.origin}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(account),
    });
    const body: unknown = await response.json();
    const token: unknown =
      typeof body === "object" && body !== null
        ? Reflect.get(body, "token")
        : null;
    if (!response.ok || typeof token !== "string") {
      throw new Error(`the sign-in was refused: ${String(response.status)}`);
    }
    return token;
  }

  public async createInvitation(sessionToken: string): Promise<string> {
    const response = await fetch(`${this.origin}/api/v1/links/invitation`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({}),
    });
    const body: unknown = await response.json();
    const url: unknown =
      typeof body === "object" && body !== null
        ? Reflect.get(body, "url")
        : null;
    if (!response.ok || typeof url !== "string") {
      throw new Error(
        `the invitation was refused: ${String(response.status)} ${JSON.stringify(body)}`,
      );
    }
    return url;
  }

  public async appLinkOf(page: string): Promise<string> {
    const html = await (await fetch(page)).text();
    const found = /<a class="open" href="([^"]+)"/u.exec(html);
    if (found?.[1] === undefined) {
      throw new Error(`the link page opens no app link:\n${html}`);
    }
    return found[1].replaceAll("&amp;", "&");
  }

  public async holdMigrationLock(): Promise<() => Promise<void>> {
    const client = new Client({ connectionString: this.databaseUrl });
    await client.connect();
    await client.query(`select pg_advisory_lock(${MIGRATION_LOCK_ID})`);
    return async () => {
      await client.query(`select pg_advisory_unlock(${MIGRATION_LOCK_ID})`);
      await client.end();
    };
  }

  public holdDocuments(): Promise<() => Promise<void>> {
    return this.holdTable("document");
  }

  public holdConversationChunks(): Promise<() => Promise<void>> {
    return this.holdTable("conversation_chunk");
  }

  public async pruneConversations(): Promise<void> {
    await query(
      this.databaseUrl,
      "update conversation_copy set pruned_chunks = chunks",
    );
  }

  public async keepDocuments(settings: {
    keptKinds: string[];
    maxBytes: number;
  }): Promise<void> {
    await query(
      this.databaseUrl,
      "insert into server_setting (name, value, created_at) values ('document-settings', $1, now()) on conflict (name) do update set value = excluded.value",
      [JSON.stringify({ v: 1, value: settings })],
    );
  }

  public async sessionsOf(email: string): Promise<number> {
    const [row] = await query<{ count: string }>(
      this.databaseUrl,
      "select count(*) as count from auth_session s join auth_user u on u.id = s.user_id where u.email = $1",
      [email],
    );
    return Number(row?.count ?? 0);
  }

  public async endSessionsOf(email: string): Promise<void> {
    await query(
      this.databaseUrl,
      "delete from auth_session where user_id in (select id from auth_user where email = $1)",
      [email],
    );
  }

  public async sessionTokensOf(email: string): Promise<string[]> {
    const rows = await query<{ token: string }>(
      this.databaseUrl,
      "select s.token as token from auth_session s join auth_user u on u.id = s.user_id where u.email = $1",
      [email],
    );
    return rows.map(({ token }) => token);
  }

  public async pushAs(
    sessionToken: string,
    clientId: string,
    mutations: readonly { id: number; name: string; args: object }[],
  ): Promise<void> {
    const response = await fetch(`${this.origin}/api/v1/sync/push`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ clientId, mutations }),
    });
    const body: unknown = await response.json();
    const results: unknown =
      typeof body === "object" && body !== null
        ? Reflect.get(body, "results")
        : null;
    const applied =
      Array.isArray(results) &&
      results.every(
        (result: unknown) =>
          Reflect.get(Object(result), "status") === "applied",
      );
    if (!response.ok || !applied) {
      throw new Error(
        `the push was refused: ${String(response.status)} ${JSON.stringify(body)}`,
      );
    }
  }

  public async uploadAs(sessionToken: string, text: string): Promise<string> {
    const hash = createHash("sha256").update(text).digest("hex");
    const response = await fetch(
      `${this.origin}/api/v1/documents/blobs?hash=${hash}`,
      {
        method: "POST",
        headers: {
          "content-type": "text/plain;charset=utf-8",
          "content-disposition": SENT_AS_A_FILE,
          authorization: `Bearer ${sessionToken}`,
        },
        body: text,
      },
    );
    if (!response.ok) {
      throw new Error(
        `the upload was refused: ${String(response.status)} ${await response.text()}`,
      );
    }
    return hash;
  }

  public async setRuleAs(
    sessionToken: string,
    { path, rule }: { path: "sending/rules" | "storage/policy"; rule: object },
  ): Promise<void> {
    const response = await fetch(`${this.origin}/api/v1/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(rule),
    });
    if (!response.ok) {
      throw new Error(
        `the rule was refused: ${String(response.status)} ${await response.text()}`,
      );
    }
  }

  public logs(): string {
    return this.output;
  }

  public async dump(): Promise<ServerDump> {
    const tables = await query<{ name: string }>(
      this.databaseUrl,
      "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
    );
    const dump: ServerDump = {};
    for (const { name } of tables) {
      dump[name] = await query<ServerRow>(
        this.databaseUrl,
        `select * from "${name}"`,
      );
    }
    return dump;
  }

  public blobs(): string[] {
    if (!existsSync(this.blobDir)) {
      return [];
    }
    return readdirSync(this.blobDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith(".tmp"))
      .map((entry) =>
        join(entry.parentPath, entry.name).slice(this.blobDir.length + 1),
      )
      .toSorted();
  }

  public blobContent(key: string): string {
    return readFileSync(join(this.blobDir, key), "utf8");
  }

  public conversationCopies(): Promise<ServerRow[]> {
    return query<ServerRow>(
      this.databaseUrl,
      "select * from conversation_copy order by created_at, id",
    );
  }

  public copyContent(copyId: string): Buffer {
    const chunks = this.blobs()
      .map((key) => key.split("/"))
      .filter(([space, , copy]) => space === "conversations" && copy === copyId)
      .map((parts) => ({
        key: parts.join("/"),
        seq: Number.parseInt(parts.at(-1) ?? "", 10),
      }))
      .toSorted((a, b) => a.seq - b.seq);
    return Buffer.concat(
      chunks.map(({ key }) =>
        gunzipSync(readFileSync(join(this.blobDir, key))),
      ),
    );
  }

  public async pullAs(sessionToken: string): Promise<string> {
    const response = await fetch(`${this.origin}/api/v1/sync/pull`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ after: 0, limit: 1000 }),
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(
        `the pull was refused: ${String(response.status)} ${body}`,
      );
    }
    return body;
  }

  public mark(): number {
    return this.output.length;
  }

  public requestsSince(mark: number, path?: string): number {
    return this.output
      .slice(mark)
      .split("\n")
      .filter(
        (line) =>
          line.includes(REQUEST_COMPLETED) &&
          (path === undefined || line.includes(`"${path}"`)),
      ).length;
  }

  public async launch({
    env = {},
    awaitReady = true,
  }: RealServerOptions): Promise<void> {
    const child = spawn(process.execPath, [SERVER_MAIN], {
      env: {
        PATH: process.env.PATH ?? "",
        HOME: this.home,
        NODE_ENV: "test",
        LOG_LEVEL: "info",
        PORT: String(this.port),
        DATABASE_URL: this.databaseUrl,
        VERDIKT_PUBLIC_URL: this.origin,
        VERDIKT_ORGANIZATION_NAME: ORGANIZATION,
        VERDIKT_APP_CHANNEL: appChannel(),
        VERDIKT_BLOB_DIR: this.blobDir,
        VERDIKT_DISK_ALERT: "off",
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    child.stdout.on("data", (chunk: Buffer) => {
      this.output += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      this.output += chunk.toString();
    });
    this.exited = new Promise((resolve) => {
      child.once("exit", () => resolve());
    });
    await this.answers(awaitReady ? "/ready" : "/health", child);
  }

  private databaseName(): string {
    return new URL(this.databaseUrl).pathname.slice(1);
  }

  private async holdTable(
    table: "conversation_chunk" | "document",
  ): Promise<() => Promise<void>> {
    const client = new Client({ connectionString: this.databaseUrl });
    await client.connect();
    await client.query("begin");
    await client.query(`lock table ${table} in access exclusive mode`);
    return async () => {
      await client.query("commit");
      await client.end();
    };
  }

  private async answers(path: string, child: ChildProcess): Promise<void> {
    const startedAt = Date.now();
    while (Date.now() - startedAt < GIVE_UP_MS && child.exitCode === null) {
      const answered = await fetch(`${this.origin}${path}`).then(
        (response) => response.status === 200,
        () => false,
      );
      if (answered) {
        return;
      }
      await sleep(25);
    }
    throw new Error(`the server never answered ${path}:\n${this.output}`);
  }
}

async function startRealServer(
  options: RealServerOptions = {},
): Promise<RealServer> {
  assertBuilt();
  const server = new RealServer(await freePort(), await freshDatabase());
  try {
    await server.launch(options);
  } catch (error) {
    await server.dispose();
    throw error;
  }
  return server;
}

export async function withRealServer(
  use: (server: RealServer) => Promise<void>,
  options: RealServerOptions = {},
): Promise<void> {
  const server = await startRealServer(options);
  try {
    await use(server);
  } catch (error) {
    await attachServerEvidence(server.logs());
    throw error;
  } finally {
    await server.dispose();
  }
}

export async function connectTo(
  page: Page,
  server: RealServer,
  account: { email: string; password: string },
): Promise<void> {
  await page.getByLabel("Server").fill(server.origin);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page
    .getByRole("form", { name: "Connect with an existing account" })
    .getByRole("button", { name: /^(Connect|Try again)\b/u })
    .click();
}

export async function joinAnotherOrganization(
  page: Page,
  server: RealServer,
  {
    account,
    shown,
  }: { account: { email: string; password: string }; shown: string },
): Promise<void> {
  const menu = await openSpaceMenu(page, shown);
  await menu
    .getByRole("menuitem", { name: "Join another organization" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Join another organization",
  );
  await connectTo(page, server, account);
}
