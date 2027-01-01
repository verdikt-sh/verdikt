import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  FAKE_ORGANISATION_ID,
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  ServerApiPort,
  SessionKey,
  SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "member" },
  ],
  devices: [
    {
      id: "mac-mini",
      name: "Mac mini (office)",
      appVersion: "0.1.0",
      signedInAt: "2026-10-14T09:00:00.000Z",
      lastActiveAt: "2026-11-11T09:00:00.000Z",
    },
  ],
  session: "valid",
  links: [
    {
      token: "invitation-token-00000000000000000000000000",
      kind: "invitation",
      state: "valid",
      invitedBy: "Léa Moreau",
      email: null,
    },
    {
      token: "first-admin-token-0000000000000000000000000",
      kind: "first-admin",
      state: "valid",
      invitedBy: null,
      email: null,
    },
    {
      token: "reset-token-0000000000000000000000000000000",
      kind: "reset",
      state: "valid",
      invitedBy: "Léa Moreau",
      email: "alex@northwind.dev",
    },
    {
      token: "expired-token-00000000000000000000000000000",
      kind: "invitation",
      state: "expired",
      invitedBy: "Léa Moreau",
      email: null,
    },
  ],
};

const INVITATION = "invitation-token-00000000000000000000000000";

const ISSUES = {
  invitation: "issued-invitation-0000000000000000000000000",
  reset: "issued-reset-000000000000000000000000000000",
};

const MEMBERS = [
  {
    id: "marie",
    name: "Marie Dubois",
    email: "marie@northwind.dev",
    role: "owner",
    deviceCount: 2,
  },
  {
    id: "alex",
    name: "Alex Martin",
    email: "alex@northwind.dev",
    role: "admin",
    deviceCount: 2,
  },
  {
    id: "thomas",
    name: "Thomas Petit",
    email: "thomas@northwind.dev",
    role: "member",
    deviceCount: 2,
  },
] as const;

const AS_ADMIN: Partial<FakeServerScriptInput> = {
  accounts: [
    { email: "alex@northwind.dev", password: "correct-horse", role: "admin" },
  ],
  members: [...MEMBERS],
  issues: ISSUES,
};

function tokenIn(url: string): string {
  return url.split("/").at(-1) ?? "";
}

const UNKNOWN_LINK = "unknown-token-00000000000000000000000000000";

const ACCEPT = {
  token: INVITATION,
  email: "sam@northwind.dev",
  password: "staple-battery-horse",
  deviceName: "MacBook Air",
  appVersion: "0.1.0",
  name: null,
};

const SIGN_IN = {
  email: "alex@northwind.dev",
  password: "correct-horse",
  deviceName: "MacBook Pro",
  appVersion: "0.1.0",
};

const CLIENT_ID = "0190a3c2-7b1e-7c00-8000-0000000000c1";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-0000000000d1";

const THREAD_ID = "0190a3c2-7b1e-7c00-8000-0000000000d2";

const SAVED_AT = "2026-11-20T09:00:00.000Z";

function taskSave(id: number, taskId: string): SyncMutation {
  return {
    id,
    name: "task.save",
    args: { id: taskId, title: "Fix the login", updatedAt: SAVED_AT },
  };
}

function threadSave(
  id: number,
  { threadId, taskId }: { threadId: string; taskId: string },
): SyncMutation {
  return {
    id,
    name: "commentThread.save",
    args: { id: threadId, taskId, updatedAt: SAVED_AT },
  };
}

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the server API port's contract",
  ({ reach }) => {
    let directory: string;
    let file: string;
    let ORIGIN: string;
    let at: (scriptFile: string | null) => Promise<() => ServerApiPort>;

    async function signedIn(api: ServerApiPort): Promise<string> {
      const answer = await api.signIn(ORIGIN, SIGN_IN);
      if (!answer.ok) throw new Error("the sign-in was refused");
      return answer.value.token;
    }

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), "verdikt-fake-server-"));
      file = join(directory, "test-server.json");
      const reached = await reach(file);
      ORIGIN = reached.origin;
      at = async (scriptFile) => {
        if (scriptFile === file) return reached.api;
        const other = await reach(scriptFile);
        ORIGIN = other.origin;
        return other.api;
      };
    });

    afterEach(async () => {
      await closeReachedServers();
      await rm(directory, { recursive: true, force: true });
    });

    async function script(
      changes: Partial<FakeServerScriptInput> = {},
    ): Promise<void> {
      await writeFile(file, JSON.stringify({ ...SCRIPT, ...changes }));
    }

    async function pushedBy(
      mutations: SyncMutation[],
    ): Promise<{ api: ServerApiPort; session: SessionKey }> {
      await script();
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      await api.pushMutations(session, { clientId: CLIENT_ID, mutations });
      return { api, session };
    }

    it("answers its compatibility", async () => {
      await script();

      await expect((await at(file))().compatibility(ORIGIN)).resolves.toEqual({
        ok: true,
        value: {
          release: "0.1.0",
          protocol: 1,
          appFloor: { protocol: 1, release: "0.1.0" },
          features: [],
        },
      });
    });

    it("signs in an account, then knows who holds the session", async () => {
      await script();
      const api = (await at(file))();
      const token = await signedIn(api);

      await expect(api.me({ origin: ORIGIN, token })).resolves.toEqual({
        ok: true,
        value: {
          organisation: "Northwind",
          organisationId: FAKE_ORGANISATION_ID,
          memberId: memberIdOf("alex@northwind.dev"),
          email: "alex@northwind.dev",
          role: "member",
          documents: DEFAULT_DOCUMENT_SETTINGS,
        },
      });
    });

    it("says it has no organisation id when the server does not send one", async () => {
      await script({ organisationId: null });
      const api = (await at(file))();
      const token = await signedIn(api);

      await expect(api.me({ origin: ORIGIN, token })).resolves.toMatchObject({
        ok: true,
        value: {
          organisationId: null,
          memberId: memberIdOf("alex@northwind.dev"),
        },
      });
    });

    it("knows a session it opened before a restart", async () => {
      await script();
      const token = await signedIn((await at(file))());

      const me = await (
        await at(file)
      )().me({
        origin: ORIGIN,
        token,
      });

      expect(me.ok).toBe(true);
    });

    it("refuses a wrong password", async () => {
      await script();

      await expect(
        (await at(file))().signIn(ORIGIN, {
          ...SIGN_IN,
          password: "wrong",
        }),
      ).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "credentials",
      });
    });

    it("refuses a malformed email apart from a wrong password", async () => {
      await script();

      await expect(
        (await at(file))().signIn(ORIGIN, {
          ...SIGN_IN,
          email: "alex",
        }),
      ).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "email-invalid",
      });
    });

    it("answers that a revoked session is no longer authorized", async () => {
      await script();
      const api = (await at(file))();
      const token = await signedIn(api);
      await script({ session: "revoked" });

      await expect(api.me({ origin: ORIGIN, token })).resolves.toEqual({
        ok: false,
        failure: "unauthorized",
      });
    });

    it("signs a session out", async () => {
      await script();
      const api = (await at(file))();
      const token = await signedIn(api);

      await expect(api.signOut({ origin: ORIGIN, token })).resolves.toEqual({
        ok: true,
        value: null,
      });
    });

    it("lists the account's devices, this one first and marked as current", async () => {
      await script();
      const api = (await at(file))();
      const token = await signedIn(api);

      const answer = await api.listDevices({ origin: ORIGIN, token });

      expect(answer).toMatchObject({
        ok: true,
        value: [
          { name: "MacBook Pro", appVersion: "0.1.0", current: true },
          {
            id: "mac-mini",
            name: "Mac mini (office)",
            appVersion: "0.1.0",
            signedInAt: "2026-10-14T09:00:00.000Z",
            lastActiveAt: "2026-11-11T09:00:00.000Z",
            current: false,
          },
        ],
      });
    });

    it("knows this device after a restart", async () => {
      await script();
      const token = await signedIn((await at(file))());

      const answer = await (
        await at(file)
      )().listDevices({
        origin: ORIGIN,
        token,
      });

      expect(answer).toMatchObject({
        ok: true,
        value: [{ name: "MacBook Pro", current: true }, { id: "mac-mini" }],
      });
    });

    it("signs another device out, which it no longer lists", async () => {
      await script();
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };

      await expect(api.signOutDevice(session, "mac-mini")).resolves.toEqual({
        ok: true,
        value: null,
      });

      const answer = await api.listDevices(session);
      expect(answer.ok && answer.value.map(({ current }) => current)).toEqual([
        true,
      ]);
    });

    it("says a device already signed out is gone", async () => {
      await script();
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      await api.signOutDevice(session, "mac-mini");

      await expect(api.signOutDevice(session, "mac-mini")).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "device-gone",
      });
    });

    it("answers that a revoked session may not list or sign out devices", async () => {
      await script();
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      await script({ session: "revoked" });

      const unauthorized = { ok: false, failure: "unauthorized" };
      await expect(api.listDevices(session)).resolves.toEqual(unauthorized);
      await expect(api.signOutDevice(session, "mac-mini")).resolves.toEqual(
        unauthorized,
      );
    });

    it("inspects a valid invitation", async () => {
      await script();

      await expect(
        (await at(file))().inspectAccessLink(ORIGIN, INVITATION),
      ).resolves.toEqual({
        ok: true,
        value: {
          kind: "invitation",
          state: "valid",
          organisation: "Northwind",
          invitedBy: "Léa Moreau",
          email: null,
          sendRules: null,
        },
      });
    });

    it("says what the organization requires, before anybody joins", async () => {
      await script({
        features: [SEND_RULES_FEATURE],
        sending: { rules: { side: "never" } },
      });

      await expect(
        (await at(file))().inspectAccessLink(ORIGIN, INVITATION),
      ).resolves.toMatchObject({
        value: {
          sendRules: [
            { kind: "documents", rule: "required" },
            { kind: "costs", rule: "required" },
            { kind: "conversations", rule: "required" },
            { kind: "side", rule: "never" },
            { kind: "usage", rule: "required" },
            { kind: "frictions", rule: "required" },
            { kind: "load", rule: "choice" },
          ],
        },
      });
    });

    it("says it does not know an access link", async () => {
      await script();
      const api = (await at(file))();
      const unknown = { ok: false, failure: "refused", reason: "link-unknown" };

      await expect(
        api.inspectAccessLink(ORIGIN, UNKNOWN_LINK),
      ).resolves.toEqual(unknown);
      await expect(
        api.acceptAccessLink(ORIGIN, { ...ACCEPT, token: UNKNOWN_LINK }),
      ).resolves.toEqual(unknown);
    });

    it("accepts an invitation with the email typed, then knows who holds the session", async () => {
      await script();
      const api = (await at(file))();

      const accepted = await api.acceptAccessLink(ORIGIN, ACCEPT);
      if (!accepted.ok) throw new Error("the invitation was refused");

      await expect(
        api.me({ origin: ORIGIN, token: accepted.value.token }),
      ).resolves.toEqual({
        ok: true,
        value: {
          organisation: "Northwind",
          organisationId: FAKE_ORGANISATION_ID,
          memberId: memberIdOf("sam@northwind.dev"),
          email: "sam@northwind.dev",
          role: "member",
          documents: DEFAULT_DOCUMENT_SETTINGS,
        },
      });
    });

    it("says an access link already accepted is used, and no longer tells who it was for", async () => {
      await script();
      const api = (await at(file))();
      await api.acceptAccessLink(ORIGIN, ACCEPT);

      await expect(api.acceptAccessLink(ORIGIN, ACCEPT)).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "link-used",
      });
      await expect(
        api.inspectAccessLink(ORIGIN, INVITATION),
      ).resolves.toMatchObject({
        ok: true,
        value: { state: "used", invitedBy: null, email: null },
      });
    });

    it("refuses an expired access link", async () => {
      await script();

      await expect(
        (await at(file))().acceptAccessLink(ORIGIN, {
          ...ACCEPT,
          token: "expired-token-00000000000000000000000000000",
        }),
      ).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "link-expired",
      });
    });

    it.each([
      { refused: "without an email", email: null, reason: "email-required" },
      {
        refused: "with the email of a member",
        email: "alex@northwind.dev",
        reason: "email-taken",
      },
    ])(
      "refuses an invitation $refused, and the link still works",
      async ({ email, reason }) => {
        await script();
        const api = (await at(file))();

        await expect(
          api.acceptAccessLink(ORIGIN, { ...ACCEPT, email }),
        ).resolves.toEqual({ ok: false, failure: "refused", reason });
        await expect(
          api.acceptAccessLink(ORIGIN, ACCEPT),
        ).resolves.toMatchObject({
          ok: true,
        });
      },
    );

    it("makes the first admin the owner", async () => {
      await script();
      const api = (await at(file))();

      const accepted = await api.acceptAccessLink(ORIGIN, {
        ...ACCEPT,
        token: "first-admin-token-0000000000000000000000000",
      });
      if (!accepted.ok) throw new Error("the first admin was refused");

      await expect(
        api.me({ origin: ORIGIN, token: accepted.value.token }),
      ).resolves.toMatchObject({ ok: true, value: { role: "owner" } });
    });

    it("replaces a member's password through a reset link", async () => {
      await script();
      const api = (await at(file))();

      await expect(
        api.acceptAccessLink(ORIGIN, {
          ...ACCEPT,
          token: "reset-token-0000000000000000000000000000000",
          email: null,
        }),
      ).resolves.toMatchObject({ ok: true });

      await expect(api.signIn(ORIGIN, SIGN_IN)).resolves.toMatchObject({
        ok: false,
        reason: "credentials",
      });
      await expect(
        api.signIn(ORIGIN, { ...SIGN_IN, password: ACCEPT.password }),
      ).resolves.toMatchObject({ ok: true });
    });

    it("does not know a reset link for a member who is gone", async () => {
      await script({ accounts: [] });

      await expect(
        (await at(file))().acceptAccessLink(ORIGIN, {
          ...ACCEPT,
          token: "reset-token-0000000000000000000000000000000",
          email: null,
        }),
      ).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "link-unknown",
      });
    });

    it("reads its script again at each call", async () => {
      await script();
      const api = (await at(file))();
      await expect(api.compatibility(ORIGIN)).resolves.toMatchObject({
        ok: true,
      });

      await script({ answers: "unreachable" });

      await expect(api.compatibility(ORIGIN)).resolves.toEqual({
        ok: false,
        failure: "unreachable",
      });
    });

    it.each([
      ["without a script", null],
      ["when its script file is missing", "missing.json"],
    ])("answers nothing %s", async (_name, name) => {
      const api = (await at(name === null ? null : join(directory, name)))();
      const unreachable = { ok: false, failure: "unreachable" };
      const session = { origin: ORIGIN, token: "t" };

      await expect(api.compatibility(ORIGIN)).resolves.toEqual(unreachable);
      await expect(api.signIn(ORIGIN, SIGN_IN)).resolves.toEqual(unreachable);
      await expect(api.me({ origin: ORIGIN, token: "t" })).resolves.toEqual(
        unreachable,
      );
      await expect(
        api.signOut({ origin: ORIGIN, token: "t" }),
      ).resolves.toEqual(unreachable);
      await expect(
        api.listDevices({ origin: ORIGIN, token: "t" }),
      ).resolves.toEqual(unreachable);
      await expect(
        api.signOutDevice({ origin: ORIGIN, token: "t" }, "mac-mini"),
      ).resolves.toEqual(unreachable);
      await expect(api.inspectAccessLink(ORIGIN, INVITATION)).resolves.toEqual(
        unreachable,
      );
      await expect(api.acceptAccessLink(ORIGIN, ACCEPT)).resolves.toEqual(
        unreachable,
      );
      await expect(api.listMembers(session)).resolves.toEqual(unreachable);
      await expect(api.listMemberDirectory(session)).resolves.toEqual(
        unreachable,
      );
      await expect(api.removeMember(session, "thomas")).resolves.toEqual(
        unreachable,
      );
      await expect(api.resetMemberPassword(session, "thomas")).resolves.toEqual(
        unreachable,
      );
      await expect(api.createInvitationLink(session)).resolves.toEqual(
        unreachable,
      );
      await expect(api.createResetLink(session, "thomas")).resolves.toEqual(
        unreachable,
      );
      await expect(api.revokeAccessLink(session, "link")).resolves.toEqual(
        unreachable,
      );
    });

    it("refuses every call as busy while it limits its rate", async () => {
      await script();
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      await script({ answers: "busy" });
      const busy = {
        ok: false,
        failure: "refused",
        reason: "busy",
        retryAfterMs: 2_000,
      };

      await expect(api.compatibility(ORIGIN)).resolves.toEqual(busy);
      await expect(api.signIn(ORIGIN, SIGN_IN)).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "busy",
        retryAfterMs: null,
      });
      await expect(api.me(session)).resolves.toEqual(busy);
      await expect(api.listDevices(session)).resolves.toEqual(busy);
      await expect(api.signOutDevice(session, "mac-mini")).resolves.toEqual(
        busy,
      );
      await expect(api.signOut(session)).resolves.toEqual(busy);
      await expect(api.inspectAccessLink(ORIGIN, INVITATION)).resolves.toEqual(
        busy,
      );
      await expect(api.acceptAccessLink(ORIGIN, ACCEPT)).resolves.toEqual(busy);
      await expect(api.listMembers(session)).resolves.toEqual(busy);
      await expect(api.listMemberDirectory(session)).resolves.toEqual(busy);
      await expect(api.removeMember(session, "thomas")).resolves.toEqual(busy);
      await expect(api.resetMemberPassword(session, "thomas")).resolves.toEqual(
        busy,
      );
      await expect(api.createInvitationLink(session)).resolves.toEqual(busy);
      await expect(api.createResetLink(session, "thomas")).resolves.toEqual(
        busy,
      );
      await expect(api.revokeAccessLink(session, "link")).resolves.toEqual(
        busy,
      );
    });

    it("lists the members in the server's order, with their devices", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };

      await expect(api.listMembers(session)).resolves.toEqual({
        ok: true,
        value: MEMBERS,
      });
    });

    it("refuses a member who may not manage the organisation", async () => {
      await script({ members: [...MEMBERS], issues: ISSUES });
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      const forbidden = { ok: false, failure: "refused", reason: "forbidden" };

      await expect(api.listMembers(session)).resolves.toEqual(forbidden);
      await expect(api.createInvitationLink(session)).resolves.toEqual(
        forbidden,
      );
      await expect(api.removeMember(session, "thomas")).resolves.toEqual(
        forbidden,
      );
    });

    it("refuses to act on oneself or on the owner", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      const forbidden = { ok: false, failure: "refused", reason: "forbidden" };

      await expect(api.removeMember(session, "alex")).resolves.toEqual(
        forbidden,
      );
      await expect(api.removeMember(session, "marie")).resolves.toEqual(
        forbidden,
      );
      await expect(api.resetMemberPassword(session, "marie")).resolves.toEqual(
        forbidden,
      );
      await expect(api.createResetLink(session, "marie")).resolves.toEqual(
        forbidden,
      );
    });

    it("removes a member, says how many devices it signed out, then says they are gone", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };
      const gone = { ok: false, failure: "refused", reason: "member-gone" };

      await expect(api.removeMember(session, "thomas")).resolves.toEqual({
        ok: true,
        value: { devicesSignedOut: 2 },
      });

      const answer = await api.listMembers(session);
      expect(answer.ok && answer.value.map(({ id }) => id)).toEqual([
        "marie",
        "alex",
      ]);
      await expect(api.removeMember(session, "thomas")).resolves.toEqual(gone);
      await expect(api.resetMemberPassword(session, "thomas")).resolves.toEqual(
        gone,
      );
      await expect(api.createResetLink(session, "thomas")).resolves.toEqual(
        gone,
      );
    });

    it("resets a member's password, which signs their devices out", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };

      await expect(api.resetMemberPassword(session, "thomas")).resolves.toEqual(
        { ok: true, value: { devicesSignedOut: 2 } },
      );

      await expect(api.listMembers(session)).resolves.toMatchObject({
        ok: true,
        value: [{}, {}, { id: "thomas", deviceCount: 0 }],
      });
    });

    it("issues an invitation link that opens on the server, until it is revoked", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };

      const issued = await api.createInvitationLink(session);
      if (!issued.ok) throw new Error("the invitation was refused");

      expect(issued.value.url).toBe(`${ORIGIN}/invite/${ISSUES.invitation}`);
      await expect(
        api.inspectAccessLink(ORIGIN, tokenIn(issued.value.url)),
      ).resolves.toMatchObject({
        ok: true,
        value: { kind: "invitation", state: "valid", invitedBy: "Alex Martin" },
      });
      await expect(
        api.revokeAccessLink(session, issued.value.id),
      ).resolves.toEqual({ ok: true, value: null });
      await expect(
        api.inspectAccessLink(ORIGIN, tokenIn(issued.value.url)),
      ).resolves.toMatchObject({ ok: true, value: { state: "expired" } });
    });

    it("issues a reset link for a member, for their email", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };

      const issued = await api.createResetLink(session, "thomas");
      if (!issued.ok) throw new Error("the reset link was refused");

      expect(issued.value.url).toBe(`${ORIGIN}/reset/${ISSUES.reset}`);
      await expect(
        api.inspectAccessLink(ORIGIN, tokenIn(issued.value.url)),
      ).resolves.toMatchObject({
        ok: true,
        value: { kind: "reset", state: "valid", email: "thomas@northwind.dev" },
      });
    });

    it("says it does not know a link it never issued", async () => {
      await script(AS_ADMIN);
      const api = (await at(file))();
      const session = { origin: ORIGIN, token: await signedIn(api) };

      await expect(api.revokeAccessLink(session, "unknown")).resolves.toEqual({
        ok: false,
        failure: "refused",
        reason: "link-unknown",
      });
    });

    describe("pushMutations", () => {
      it("applies each mutation in order and says the last one it applied", async () => {
        await script();
        const api = (await at(file))();
        const session = { origin: ORIGIN, token: await signedIn(api) };

        await expect(
          api.pushMutations(session, {
            clientId: CLIENT_ID,
            mutations: [
              taskSave(1, TASK_ID),
              threadSave(2, { threadId: THREAD_ID, taskId: TASK_ID }),
            ],
          }),
        ).resolves.toEqual({
          ok: true,
          value: {
            kind: "pushed",
            lastMutationId: 2,
            reached: expect.any(Number),
            results: [
              { id: 1, outcome: "applied", code: null },
              { id: 2, outcome: "applied", code: null },
            ],
          },
        });
      });

      it("answers already applied to a batch it already took, and refuses again what it refused", async () => {
        const batch = [
          taskSave(1, TASK_ID),
          threadSave(2, {
            threadId: THREAD_ID,
            taskId: "0190a3c2-7b1e-7c00-8000-00000000dead",
          }),
        ];
        const { api, session } = await pushedBy(batch);

        await expect(
          api.pushMutations(session, { clientId: CLIENT_ID, mutations: batch }),
        ).resolves.toEqual({
          ok: true,
          value: {
            kind: "pushed",
            lastMutationId: 2,
            reached: expect.any(Number),
            results: [
              { id: 1, outcome: "already-applied", code: null },
              { id: 2, outcome: "refused", code: "SYNC.PARENT_NOT_FOUND" },
            ],
          },
        });
      });

      it("says out of order, with the last mutation it applied, when the numbers leave a gap", async () => {
        const { api, session } = await pushedBy([taskSave(1, TASK_ID)]);

        await expect(
          api.pushMutations(session, {
            clientId: CLIENT_ID,
            mutations: [taskSave(3, TASK_ID)],
          }),
        ).resolves.toEqual({
          ok: true,
          value: { kind: "out-of-order", lastMutationId: 1 },
        });
      });

      it("says unauthorized for a session it does not know", async () => {
        await script();

        await expect(
          (await at(file))().pushMutations(
            { origin: ORIGIN, token: "unknown" },
            { clientId: CLIENT_ID, mutations: [taskSave(1, TASK_ID)] },
          ),
        ).resolves.toEqual({ ok: false, failure: "unauthorized" });
      });

      it.each([
        [
          "busy",
          {
            ok: false,
            failure: "refused",
            reason: "busy",
            retryAfterMs: 2_000,
          },
        ],
        ["unreachable", { ok: false, failure: "unreachable" }],
      ] as const)("says %s while the server is", async (answers, failure) => {
        await script();
        const api = (await at(file))();
        const session = { origin: ORIGIN, token: await signedIn(api) };
        await script({ answers });

        await expect(
          api.pushMutations(session, {
            clientId: CLIENT_ID,
            mutations: [taskSave(1, TASK_ID)],
          }),
        ).resolves.toEqual(failure);
      });
    });

    describe("pullChanges and watchPokes", () => {
      const thread = threadSave(2, { threadId: THREAD_ID, taskId: TASK_ID });

      it("pages the changes after a cursor, with their owner, then has nothing more", async () => {
        const { api, session } = await pushedBy([taskSave(1, TASK_ID), thread]);
        const owner = memberIdOf("alex@northwind.dev");

        const first = await api.pullChanges(session, {
          after: 0,
          limit: 1,
        });
        const rest = await api.pullChanges(session, {
          after: 1,
          limit: 10,
        });
        const none = await api.pullChanges(session, {
          after: 2,
          limit: 10,
        });

        expect(first).toEqual({
          ok: true,
          value: {
            changes: [
              {
                seq: 1,
                table: "task",
                row: { ...taskSave(1, TASK_ID).args, owner, labels: [] },
              },
            ],
            cursor: 1,
            reached: 2,
            more: true,
            directory: 0,
            storage: null,
            history: null,
          },
        });
        expect(rest).toMatchObject({
          ok: true,
          value: {
            changes: [{ seq: 2, table: "comment_thread" }],
            cursor: 2,
            more: false,
            directory: 0,
            storage: null,
            history: null,
          },
        });
        expect(none).toEqual({
          ok: true,
          value: {
            changes: [],
            cursor: 2,
            reached: 2,
            more: false,
            directory: 0,
            storage: null,
            history: null,
          },
        });
      });

      it("tells an app that says what it saw where the server stands, and whether it follows", async () => {
        const { api, session } = await pushedBy([taskSave(1, TASK_ID), thread]);
        const pullSeeing = async (
          epoch: { id: string; seq: number } | null,
          clientId = CLIENT_ID,
        ) => {
          const answer = await api.pullChanges(session, {
            after: 2,
            limit: 10,
            seen: { clientId, epoch },
          });
          return answer.ok ? answer.value.history : null;
        };

        const first = await pullSeeing(null);

        expect(first).toEqual({
          epoch: { id: expect.any(String), seq: 2 },
          follows: true,
          lastMutationId: 2,
        });
        const epoch = first?.epoch ?? { id: "", seq: 0 };
        await expect(pullSeeing(epoch)).resolves.toEqual(first);
        await expect(pullSeeing({ ...epoch, seq: 3 })).resolves.toMatchObject({
          follows: false,
        });
        await expect(
          pullSeeing({ ...epoch, id: THREAD_ID }),
        ).resolves.toMatchObject({ follows: false });
        await expect(pullSeeing(epoch, THREAD_ID)).resolves.toMatchObject({
          lastMutationId: 0,
        });
      });

      it("pokes the sequence reached on connection and at each change, until closed", async () => {
        const { api, session } = await pushedBy([taskSave(1, TASK_ID)]);
        const seqs: number[] = [];
        const watch = api.watchPokes(session, {
          poke: (seq) => seqs.push(seq),
          closed: () => undefined,
        });
        await expect.poll(() => seqs).toEqual([1]);

        await api.pushMutations(session, {
          clientId: CLIENT_ID,
          mutations: [thread],
        });
        await expect.poll(() => seqs).toEqual([1, 2]);
        watch.close();
        await api.pushMutations(session, {
          clientId: CLIENT_ID,
          mutations: [taskSave(3, TASK_ID)],
        });

        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(seqs).toEqual([1, 2]);
      });

      it("says signed-out to a session it does not know", async () => {
        await script();
        const closings: string[] = [];
        (await at(file))().watchPokes(
          { origin: ORIGIN, token: "unknown" },
          { poke: () => undefined, closed: (why) => closings.push(why) },
        );

        await expect.poll(() => closings).toEqual(["signed-out"]);
      });
    });

    it("answers nothing while its script is not readable", async () => {
      await writeFile(file, "{ half");

      await expect((await at(file))().compatibility(ORIGIN)).resolves.toEqual({
        ok: false,
        failure: "unreachable",
      });
    });
  },
);
