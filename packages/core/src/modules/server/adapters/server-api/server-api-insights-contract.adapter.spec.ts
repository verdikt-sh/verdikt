import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  type FakeServerScriptInput,
  memberIdOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  InsightsComments,
  InsightsConversations,
  InsightsFilters,
  InsightsFrictionsFilters,
  InsightsLoad,
  InsightsOverview,
  InsightsSkills,
  InsightsSkillsFilters,
  ServerApiPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  InsightsStorage,
  StoragePolicyLimits,
} from "@repo/core/modules/server/domain/server/server-storage.types";
import {
  closeReachedServers,
  SERVER_API_IMPLEMENTATIONS,
} from "@repo/core/test-utils/server-api-implementations";
import { INSIGHTS_MINE_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const PASSWORD = "correct-horse";

const DAY_MS = 86_400_000;

const YESTERDAY = new Date(Date.now() - DAY_MS).toISOString();

const LAST_MONTH = new Date(Date.now() - 20 * DAY_MS).toISOString();

const RECENT = {
  id: "0190a3c2-7b1e-7c00-8000-0000000000f1",
  sentence: "`pnpm test:one` is not in the README.",
  taskTitle: "Fix the login",
  repo: "billing",
  memberId: "member-alex",
  memberName: "Alex Martin",
  at: YESTERDAY,
};

const OLDER = {
  id: "0190a3c2-7b1e-7c00-8000-0000000000f2",
  sentence: "The lint is slow.",
  taskTitle: null,
  repo: "api",
  memberId: "member-gone",
  memberName: null,
  at: LAST_MONTH,
};

const CONVERSATIONS: InsightsConversations = {
  conversations: 4,
  tasks: 2,
  storedBytes: 4_000,
  averageBytes: 1_000,
  byMember: [
    {
      memberId: "member-alex",
      name: "Alex Martin",
      conversations: 3,
      tasks: 1,
      bytes: 3_000,
    },
    {
      memberId: "member-gone",
      name: null,
      conversations: 1,
      tasks: 1,
      bytes: 1_000,
    },
  ],
  byRepo: [
    { repo: "billing", conversations: 3, tasks: 1, bytes: 3_000 },
    { repo: null, conversations: 1, tasks: 1, bytes: 1_000 },
  ],
};

const COMMENTS: InsightsComments = {
  threads: 2,
  previousThreads: 3,
  comments: 5,
  open: 1,
  documents: 1,
  byMember: [
    { memberId: "member-alex", name: "Alex Martin", threads: 2, comments: 5 },
  ],
  byDocument: [
    {
      taskId: "task-1",
      taskTitle: "Fix the login",
      path: "docs/plan.md",
      repo: "billing",
      threads: 2,
      open: 1,
      lastAt: YESTERDAY,
    },
  ],
};

const SKILLS: InsightsSkills = {
  skills: [
    {
      skill: "acme:review",
      level: "org",
      uses: 3,
      members: 2,
      byPerson: 1,
      byFlow: 2,
      byAgent: 0,
    },
    {
      skill: "deploy",
      level: "repo",
      uses: 1,
      members: 1,
      byPerson: 0,
      byFlow: 0,
      byAgent: 1,
    },
  ],
  flows: [
    { flow: "ship", steps: 3, starts: 2, members: 1, reachedLast: 1 },
    { flow: "fix", steps: null, starts: 1, members: 1, reachedLast: 0 },
  ],
};

const OVERVIEW: InsightsOverview = {
  tiles: {
    skillUses: { current: 4, previous: 2 },
    flowStarts: { current: 2, previous: 0 },
    frictions: { current: 1, previous: 1 },
    conversations: { current: 4, previous: 5 },
    comments: { current: 5, previous: 6 },
  },
  perDay: [
    { day: "2026-12-09", uses: 4 },
    { day: "2026-12-10", uses: 0 },
  ],
  topSkills: [{ skill: "acme:review", level: "org", uses: 3 }],
  latestFrictions: [RECENT],
  stored: { bytes: 4_200, disk: { total: 20_000, free: 15_000 } },
};

const LOAD: InsightsLoad = {
  sharing: [
    {
      memberId: "member-1",
      name: "Ada",
      state: "shares",
      lastHour: "2026-12-10T08:00:00.000Z",
    },
    { memberId: "member-2", name: null, state: "unknown", lastHour: null },
  ],
  tasks: [
    {
      taskId: "task-1",
      title: "Fix the login",
      repo: "billing",
      cpuMedian: 12.5,
      cpuPeak: 180,
      memoryPeak: 2_000_000,
    },
  ],
  repos: [
    { repo: "billing", cpuMedian: 12.5, cpuPeak: 180, memoryPeak: 2_000_000 },
  ],
  byVersion: [
    {
      version: "0.5.0",
      hours: 3,
      cpuMedian: 12.5,
      cpuPeak: 180,
      memoryPeak: 2_000_000,
    },
  ],
  byCommit: [
    {
      commit: "abc1234 feat/login",
      hours: 2,
      cpuMedian: 12.5,
      cpuPeak: 180,
      memoryPeak: 2_000_000,
      lastSeenAt: "2026-12-10T08:00:00.000Z",
    },
  ],
};

const STORAGE: InsightsStorage = {
  total: 4_200,
  disk: { total: 20_000, free: 15_000 },
  perMonth: 1_300,
  curve: [
    { day: "2026-12-09", bytes: 4_000 },
    { day: "2026-12-10", bytes: 4_200 },
  ],
  kinds: [
    {
      kind: "conversations",
      bytes: 4_200,
      count: 4,
      percent: 21,
      runningOut: false,
      policy: {
        keep: true,
        maxAgeDays: 90,
        afterArchiveDays: null,
        maxBytes: 20_000,
        whenFull: "delete" as const,
        revision: 2,
      },
      heldBytes: null,
      canStop: true,
      pending: null,
    },
  ],
  fixedKinds: [],
  limit: null,
  heldUntil: null,
};

const SCRIPT: FakeServerScriptInput = {
  answers: "ok",
  organisation: "Northwind",
  release: "0.1.0",
  protocol: 1,
  appFloor: { protocol: 1, release: "0.1.0" },
  features: ["insights"],
  accounts: [
    { email: "ada@northwind.dev", password: PASSWORD, role: "admin" },
    { email: "alex@northwind.dev", password: PASSWORD, role: "member" },
  ],
  members: [
    {
      id: "member-alex",
      name: "Alex Martin",
      email: "alex@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
  insights: {
    frictions: [RECENT, OLDER],
    conversations: CONVERSATIONS,
    comments: COMMENTS,
    skills: SKILLS,
    overview: OVERVIEW,
    load: LOAD,
    storage: STORAGE,
  },
};

const EVERYTHING: InsightsFilters = {
  period: "30d",
  repo: null,
  member: null,
};

const ALL: InsightsFrictionsFilters = {
  period: "30d",
  repo: null,
  member: null,
  search: "",
};

const EVERY_SKILL: InsightsSkillsFilters = {
  ...EVERYTHING,
  level: null,
  caller: null,
};

const LIMITS: StoragePolicyLimits = {
  kind: "conversations",
  keep: true,
  maxAgeDays: 30,
  afterArchiveDays: null,
  maxBytes: null,
  whenFull: "delete" as const,
};

const FORBIDDEN = { ok: false, failure: "refused", reason: "forbidden" };

describe.each(SERVER_API_IMPLEMENTATIONS)(
  "$name keeps the insights half of the server API port's contract",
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

    it("gives an admin the members and the repositories to filter by", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.insights.filters(admin)).toEqual({
        ok: true,
        value: {
          members: [{ id: "member-alex", name: "Alex Martin" }],
          repos: ["api", "billing"],
        },
      });
    });

    it("gives an admin every friction of the period", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.insights.frictions(admin, ALL)).toEqual({
        ok: true,
        value: { total: 2, rows: [RECENT, OLDER] },
      });
    });

    it.each([
      { filter: { period: "7d" } },
      { filter: { repo: "billing" } },
      { filter: { member: "member-alex" } },
      { filter: { search: "readme" } },
    ] satisfies { filter: Partial<InsightsFrictionsFilters> }[])(
      "keeps only the frictions that match $filter",
      async ({ filter }) => {
        const admin = await signIn("ada@northwind.dev");

        expect(
          await api.insights.frictions(admin, { ...ALL, ...filter }),
        ).toEqual({ ok: true, value: { total: 1, rows: [RECENT] } });
      },
    );

    it("gives an admin the figures of the conversations and of the comments", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.insights.conversations(admin, EVERYTHING)).toEqual({
        ok: true,
        value: CONVERSATIONS,
      });
      expect(await api.insights.comments(admin, EVERYTHING)).toEqual({
        ok: true,
        value: COMMENTS,
      });
    });

    it.each([
      { filter: { repo: "unknown" } },
      { filter: { member: "unknown" } },
    ] satisfies { filter: Partial<InsightsFilters> }[])(
      "has no figure for $filter",
      async ({ filter }) => {
        const admin = await signIn("ada@northwind.dev");
        const filters = { ...EVERYTHING, ...filter };

        expect(await api.insights.conversations(admin, filters)).toMatchObject({
          ok: true,
          value: { conversations: 0, byMember: [], byRepo: [] },
        });
        expect(await api.insights.comments(admin, filters)).toMatchObject({
          ok: true,
          value: { threads: 0, byMember: [], byDocument: [] },
        });
      },
    );

    it("gives an admin the skills, the flows and the overview", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.insights.skills(admin, EVERY_SKILL)).toEqual({
        ok: true,
        value: SKILLS,
      });
      expect(await api.insights.overview(admin, EVERYTHING)).toEqual({
        ok: true,
        value: OVERVIEW,
      });
    });

    it("gives an admin who shares its load, and the load of the filters", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.insights.load(admin, EVERYTHING)).toEqual({
        ok: true,
        value: LOAD,
      });
      expect(
        await api.insights.load(admin, { ...EVERYTHING, repo: "nowhere" }),
      ).toMatchObject({ ok: true, value: { tasks: [], byCommit: [] } });
    });

    it("gives an admin what the server stores", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(await api.storage.read(admin, { period: "90d" })).toEqual({
        ok: true,
        value: STORAGE,
      });
    });

    it("tells what a limit would delete, and deletes only once it is confirmed", async () => {
      await script({
        insights: {
          ...SCRIPT.insights,
          leaving: { bytes: 1_200, count: 3 },
        },
      });
      const admin = await signIn("ada@northwind.dev");
      const change = { ...LIMITS, revision: 2 };

      expect(await api.storage.previewPolicy(admin, LIMITS)).toEqual({
        ok: true,
        value: {
          bytes: 1_200,
          count: 3,
          revision: 2,
          heldBytes: null,
          effectiveAt: null,
        },
      });
      expect(
        await api.storage.setPolicy(admin, {
          ...change,
          confirmed: false,
        }),
      ).toEqual({
        ok: false,
        failure: "refused",
        reason: "confirmation-needed",
      });
      expect(
        await api.storage.setPolicy(admin, {
          ...change,
          confirmed: true,
        }),
      ).toEqual({ ok: true, value: { revision: 3, effectiveAt: null } });
      expect(await api.storage.read(admin, { period: "90d" })).toMatchObject({
        value: {
          kinds: [{ policy: { maxAgeDays: 30, maxBytes: null, revision: 3 } }],
        },
      });
    });

    it("refuses a limit set from what is no longer the limit", async () => {
      const admin = await signIn("ada@northwind.dev");

      expect(
        await api.storage.setPolicy(admin, {
          ...LIMITS,
          confirmed: true,
          revision: 1,
        }),
      ).toEqual({ ok: false, failure: "refused", reason: "policy-changed" });
    });

    it.each([
      { filter: { level: "org" }, skill: "acme:review" },
      { filter: { caller: "agent" }, skill: "deploy" },
    ] satisfies { filter: Partial<InsightsSkillsFilters>; skill: string }[])(
      "keeps only the skills that match $filter",
      async ({ filter, skill }) => {
        const admin = await signIn("ada@northwind.dev");

        expect(
          await api.insights.skills(admin, { ...EVERY_SKILL, ...filter }),
        ).toMatchObject({ ok: true, value: { skills: [{ skill }] } });
      },
    );

    it("gives an overview without anything on a server that has nothing yet", async () => {
      const admin = await signIn("ada@northwind.dev");
      await script({ insights: {} });

      expect(await api.insights.overview(admin, EVERYTHING)).toMatchObject({
        ok: true,
        value: {
          tiles: { skillUses: { current: 0 } },
          topSkills: [],
          stored: null,
        },
      });
      expect(await api.insights.load(admin, EVERYTHING)).toEqual({
        ok: true,
        value: {
          sharing: [],
          tasks: [],
          repos: [],
          byVersion: [],
          byCommit: [],
        },
      });
      expect(await api.storage.read(admin, EVERYTHING)).toEqual({
        ok: true,
        value: {
          total: 0,
          disk: null,
          perMonth: null,
          curve: [],
          kinds: [],
          fixedKinds: [],
          limit: null,
          heldUntil: null,
        },
      });
    });

    describe("what runs out of storage", () => {
      const FULL = {
        subject: "conversations",
        bytes: 96,
        limit: 100,
        percent: 96,
        perMonth: 12,
        fullInDays: 4,
        since: "2026-12-02T09:00:00.000Z",
        whenFull: "delete" as const,
      };
      const DISK = {
        ...FULL,
        subject: "disk",
        perMonth: null,
        fullInDays: null,
        since: "2026-12-01T09:00:00.000Z",
        whenFull: "stop" as const,
      };

      it("gives an admin every open alert, and the pull its number", async () => {
        const admin = await signIn("ada@northwind.dev");
        await script({ insights: { alerts: [DISK, FULL], storageNumber: 7 } });

        expect(await api.storage.status(admin)).toEqual({
          ok: true,
          value: {
            runningOut: true,
            since: FULL.since,
            detail: [DISK, FULL],
            pending: [],
          },
        });
        expect(
          await api.pullChanges(admin, { after: 0, limit: 10 }),
        ).toMatchObject({ ok: true, value: { storage: 7 } });
      });

      it("tells a member that it runs out, without any figure", async () => {
        const member = await signIn("alex@northwind.dev");
        await script({ insights: { alerts: [FULL] } });

        expect(await api.storage.status(member)).toEqual({
          ok: true,
          value: {
            runningOut: true,
            since: FULL.since,
            detail: null,
            pending: [],
          },
        });
      });

      it("tells when nothing runs out", async () => {
        const member = await signIn("alex@northwind.dev");

        expect(await api.storage.status(member)).toEqual({
          ok: true,
          value: { runningOut: false, since: null, detail: null, pending: [] },
        });
      });

      it("refuses a session it does not know", async () => {
        expect(await api.storage.status({ origin, token: "unknown" })).toEqual({
          ok: false,
          failure: "unauthorized",
        });
      });
    });

    it("gives a member their own part, whoever they ask for, and refuses them the storage", async () => {
      const own = memberIdOf("alex@northwind.dev");
      await script({
        features: ["insights", INSIGHTS_MINE_FEATURE],
        insights: {
          ...SCRIPT.insights,
          frictions: [RECENT, { ...OLDER, memberId: own }],
        },
      });
      const member = await signIn("alex@northwind.dev");

      expect(await api.insights.filters(member)).toMatchObject({
        value: { members: [] },
      });
      expect(
        await api.insights.frictions(member, { ...ALL, member: "member-alex" }),
      ).toEqual({
        ok: true,
        value: { total: 1, rows: [{ ...OLDER, memberId: own }] },
      });
      expect(
        await api.insights.conversations(member, EVERYTHING),
      ).toMatchObject({ value: { conversations: 0 } });
      expect(await api.insights.comments(member, EVERYTHING)).toMatchObject({
        value: { comments: 0 },
      });
      expect(await api.insights.load(member, EVERYTHING)).toMatchObject({
        value: { sharing: [] },
      });
      expect(await api.insights.overview(member, EVERYTHING)).toMatchObject({
        value: { stored: null },
      });
      expect(await api.storage.read(member, EVERYTHING)).toEqual(FORBIDDEN);
    });

    it("refuses a member while the server gives them no part of their own", async () => {
      const member = await signIn("alex@northwind.dev");

      expect(await api.insights.filters(member)).toEqual(FORBIDDEN);
      expect(await api.insights.frictions(member, ALL)).toEqual(FORBIDDEN);
      expect(await api.insights.conversations(member, EVERYTHING)).toEqual(
        FORBIDDEN,
      );
      expect(await api.insights.comments(member, EVERYTHING)).toEqual(
        FORBIDDEN,
      );
      expect(await api.insights.skills(member, EVERY_SKILL)).toEqual(FORBIDDEN);
      expect(await api.insights.overview(member, EVERYTHING)).toEqual(
        FORBIDDEN,
      );
      expect(await api.insights.load(member, EVERYTHING)).toEqual(FORBIDDEN);
      expect(await api.storage.read(member, EVERYTHING)).toEqual(FORBIDDEN);
      expect(await api.storage.previewPolicy(member, LIMITS)).toEqual(
        FORBIDDEN,
      );
      expect(
        await api.storage.setPolicy(member, {
          ...LIMITS,
          confirmed: true,
          revision: 2,
        }),
      ).toEqual(FORBIDDEN);
    });

    it("refuses a session it does not know", async () => {
      expect(
        await api.insights.frictions({ origin, token: "unknown" }, ALL),
      ).toEqual({ ok: false, failure: "unauthorized" });
    });

    it("answers nothing while the server is out of reach", async () => {
      const admin = await signIn("ada@northwind.dev");
      await script({ answers: "unreachable" });

      expect(await api.insights.filters(admin)).toEqual({
        ok: false,
        failure: "unreachable",
      });
    });
  },
);
