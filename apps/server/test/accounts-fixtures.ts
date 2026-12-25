import { createHash, randomBytes, randomUUIDv7 } from "node:crypto";

import { SIGN_IN_PATH } from "@repo/server-contract/sign-in";
import { Client } from "pg";

import { type ServerClient, serverClient } from "./server-under-test";

export const PASSWORD = "correct horse battery staple";

export const OWNER_EMAIL = "marie.dubois@example.com";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SeededLink {
  kind: "invite" | "first-admin" | "reset";
  role: "owner" | "admin" | "member";
  email: string | null;
  createdBy: string | null;
  expiresAt: Date | null;
}

export class AccountsFixtures {
  public constructor(private readonly databaseUrl: string) {}

  public async query<Row extends object>(
    text: string,
    values: unknown[] = [],
  ): Promise<Row[]> {
    const client = new Client({ connectionString: this.databaseUrl });
    await client.connect();
    try {
      const result = await client.query<Row>(text, values);
      return result.rows;
    } finally {
      await client.end();
    }
  }

  public async lockSessions(): Promise<LockedSessions> {
    const client = new Client({ connectionString: this.databaseUrl });
    await client.connect();
    await client.query("begin");
    await client.query("lock table auth_session in access exclusive mode");
    return new LockedSessions(client);
  }

  public async lockMember(memberId: string): Promise<LockedMember> {
    const client = new Client({ connectionString: this.databaseUrl });
    await client.connect();
    await client.query("begin");
    await client.query("select id from auth_user where id = $1 for update", [
      memberId,
    ]);
    return new LockedMember(client);
  }

  public async seedLink(link: SeededLink): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    if (link.kind === "first-admin") {
      await this.query(
        "update link set revoked_at = now() where kind = 'first-admin' and consumed_at is null and revoked_at is null",
      );
    }
    await this.query(
      "insert into link (id, kind, token_hash, role, email, member_id, created_by, created_at, expires_at) values ($1, $2, $3, $4, $5, null, $6, $7, $8)",
      [
        randomUUIDv7(),
        link.kind,
        createHash("sha256").update(token).digest("hex"),
        link.role,
        link.email,
        link.createdBy,
        new Date(now),
        link.expiresAt ?? new Date(now + DAY_MS),
      ],
    );
    return token;
  }

  public async signUpOwner(client: ServerClient): Promise<{
    sessionToken: string;
    memberId: string;
  }> {
    const token = await this.seedLink({
      kind: "first-admin",
      role: "owner",
      email: null,
      createdBy: null,
      expiresAt: null,
    });
    const accepted = await client.links.accept({
      token,
      email: OWNER_EMAIL,
      password: PASSWORD,
      deviceName: "Marie's Mac",
      appVersion: "0.1.0",
    });
    return {
      sessionToken: accepted.sessionToken,
      memberId: accepted.member.id,
    };
  }
}

const LOCK_POLL_MS = 20;

const LOCK_WAIT_MS = 10_000;

export class LockedSessions {
  #open = true;

  public constructor(private readonly client: Client) {}

  public async waitForSessionInsert(): Promise<void> {
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (Date.now() < deadline) {
      await this.client.query("select pg_stat_clear_snapshot()");
      const { rows } = await this.client.query(
        "select pid from pg_stat_activity where pid <> pg_backend_pid() and wait_event_type = 'Lock' and query ilike '%insert into \"auth_session\"%'",
      );
      if (rows.length > 0) {
        return;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, LOCK_POLL_MS);
      });
    }
    throw new Error("no session insert waited on the lock");
  }

  public async commitReset(memberId: string): Promise<void> {
    await this.client.query(
      "update auth_account set password = null where user_id = $1",
      [memberId],
    );
    await this.client.query(
      "update auth_user set credential_version = credential_version + 1 where id = $1",
      [memberId],
    );
    await this.client.query("commit");
    this.#open = false;
  }

  public async release(): Promise<void> {
    if (this.#open) {
      await this.client.query("rollback");
      this.#open = false;
    }
    await this.client.end();
  }
}

export class LockedMember {
  public constructor(private readonly client: Client) {}

  public async waitForBlocked(count: number): Promise<void> {
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (Date.now() < deadline) {
      await this.client.query("select pg_stat_clear_snapshot()");
      const { rows } = await this.client.query(
        "select pid from pg_stat_activity where pid <> pg_backend_pid() and datname = current_database() and wait_event_type = 'Lock'",
      );
      if (rows.length >= count) {
        return;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, LOCK_POLL_MS);
      });
    }
    throw new Error(`fewer than ${count} queries waited on the member`);
  }

  public async release(): Promise<void> {
    await this.client.query("rollback");
    await this.client.end();
  }
}

export interface JoinParams {
  baseUrl: string;
  owner: ServerClient;
  email: string;
  deviceName?: string;
}

export interface Joined {
  client: ServerClient;
  memberId: string;
  sessionToken: string;
}

export async function join({
  baseUrl,
  owner,
  email,
  deviceName = "Mac",
}: JoinParams): Promise<Joined> {
  const link = await owner.links.createInvitation({ email });
  const accepted = await serverClient(baseUrl).links.accept({
    token: tokenOf(link.url),
    password: PASSWORD,
    deviceName,
    appVersion: "0.1.0",
  });
  return {
    client: serverClient(baseUrl, accepted.sessionToken),
    memberId: accepted.member.id,
    sessionToken: accepted.sessionToken,
  };
}

export async function signedInToken(params: SignInParams): Promise<string> {
  const response = await signIn(params);
  if (response.status !== 200) {
    throw new Error(`sign-in refused: ${response.status}`);
  }
  const body: unknown = await response.json();
  const token =
    typeof body === "object" && body !== null
      ? Reflect.get(body, "token")
      : null;
  if (typeof token !== "string") {
    throw new Error("sign-in answered no token");
  }
  return token;
}

export function tokenOf(url: string): string {
  const token = /\/(?:invite|reset)\/([A-Za-z0-9_-]{43})$/.exec(url)?.[1];
  if (token === undefined) {
    throw new Error(`${url} holds no link token`);
  }
  return token;
}

export interface SignInParams {
  baseUrl: string;
  email: string;
  password: string;
  headers?: Record<string, string>;
}

export function signIn({
  baseUrl,
  email,
  password,
  headers = {},
}: SignInParams): Promise<Response> {
  return fetch(`${baseUrl}${SIGN_IN_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ email, password }),
  });
}
