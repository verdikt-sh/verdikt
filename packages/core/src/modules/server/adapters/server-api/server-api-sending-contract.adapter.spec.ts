import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import {
  SEND_KINDS,
  SEND_RULE_DEFAULTS,
} from "@repo/server-contract/send-rule";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PASSWORD = "correct-horse";

const ALEX = memberIdOf("alex@northwind.dev");

const FORBIDDEN = { ok: false, failure: "refused", reason: "forbidden" };

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: [SEND_RULES_FEATURE],
  accounts: [
    { email: "ada@northwind.dev", password: PASSWORD, role: "admin" },
    { email: "alex@northwind.dev", password: PASSWORD, role: "member" },
  ],
  members: [
    {
      id: ALEX,
      name: "Alex Martin",
      email: "alex@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
};

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the sending half of the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let file: string;
    let api: ServerApiPort;
    let origin: string;

    async function signIn(email: string): Promise<SessionKey> {
      const signedIn = await api.signIn(origin, {
        email,
        password: PASSWORD,
        deviceName: "MacBook Pro",
        appVersion: "0.1.0",
      });
      if (!signedIn.ok) throw new Error("the sign-in was refused");
      return { origin, token: signedIn.value.token };
    }

    async function script(changes: Partial<FakeServerScriptInput>) {
      await writeFile(file, JSON.stringify({ ...SCRIPT, ...changes }));
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      file = join(directory, "test-server.json");
      await script({});
      const reached = await reach(file);
      api = reached.api();
      origin = reached.origin;
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    it("gives a member the rule of every kind, the ones today's servers follow while nothing is set", async () => {
      const member = await signIn("alex@northwind.dev");

      expect(await api.sending.rules(member)).toEqual({
        ok: true,
        value: {
          rules: SEND_KINDS.map((kind) => ({
            kind,
            rule: SEND_RULE_DEFAULTS[kind],
          })),
          full: [],
          revision: 0,
        },
      });
    });

    it("tells which kinds the server takes no more of", async () => {
      await script({ sending: { full: ["conversations"], revision: 3 } });
      const member = await signIn("alex@northwind.dev");

      expect(await api.sending.rules(member)).toMatchObject({
        value: { full: ["conversations"], revision: 3 },
      });
    });

    it("lets an admin set a rule from the rules that were read", async () => {
      const admin = await signIn("ada@northwind.dev");
      const change = { kind: "side", rule: "required" } as const;

      expect(
        await api.sending.setRule(admin, { ...change, revision: 0 }),
      ).toEqual({ ok: true, value: { revision: 1 } });
      expect(
        await api.sending.setRule(admin, { ...change, revision: 0 }),
      ).toEqual({ ok: false, failure: "refused", reason: "rule-changed" });
      const read = await api.sending.rules(admin);
      expect(read.ok ? read.value.rules : []).toContainEqual(change);
    });

    it("never requires the load of a computer", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(
        await api.sending.setRule(admin, {
          kind: "load",
          rule: "required",
          revision: 0,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "rule-refused" });
    });

    it("tells an admin what each member said they send", async () => {
      const admin = await signIn("ada@northwind.dev");
      const member = await signIn("alex@northwind.dev");

      expect(await api.sending.coverage(admin)).toEqual({
        ok: true,
        value: [
          {
            memberId: ALEX,
            name: "Alex Martin",
            kinds: SEND_KINDS.map((kind) => ({
              kind,
              coverage: "not-known",
            })),
          },
        ],
      });
      expect(
        await api.sending.report(member, [
          { kind: "conversations", sends: true },
          { kind: "load", sends: false },
        ]),
      ).toEqual({ ok: true, value: null });
      const after = await api.sending.coverage(admin);
      const kinds = after.ok ? after.value[0]?.kinds : [];
      expect(kinds).toContainEqual({
        kind: "conversations",
        coverage: "sends",
      });
      expect(kinds).toContainEqual({ kind: "load", coverage: "does-not" });
      expect(kinds).toContainEqual({ kind: "costs", coverage: "not-known" });
    });

    it("refuses a member what only an admin does", async () => {
      const member = await signIn("alex@northwind.dev");

      expect(
        await api.sending.setRule(member, {
          kind: "side",
          rule: "never",
          revision: 0,
        }),
      ).toEqual(FORBIDDEN);
      expect(await api.sending.coverage(member)).toEqual(FORBIDDEN);
    });

    it("refuses a session it does not know", async () => {
      expect(await api.sending.rules({ origin, token: "unknown" })).toEqual({
        ok: false,
        failure: "unauthorized",
      });
    });
  },
);
