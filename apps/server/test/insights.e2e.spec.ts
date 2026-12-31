import { createHash, randomUUIDv7 } from "node:crypto";
import { gzipSync } from "node:zlib";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import type { ReportedFriction } from "@repo/server-contract/frictions.contract";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";
import type { SharedSkillUse } from "@repo/server-contract/shared-skill-use";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AccountsFixtures, type Joined, join } from "./accounts-fixtures";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import {
  commentSave,
  commentThreadSave,
  numbered,
  taskSave,
  type UnnumberedMutation,
} from "./sync-fixtures";

async function startServer(): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  vi.resetModules();
  const { createApp } = await import("~/app.factory");
  const { StartupService } = await import("~/startup/startup.service");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  await app.get(StartupService).run();
  return { app, baseUrl: await app.getUrl() };
}

function frictionOf({
  sentence,
  taskId,
  reportedAt = new Date(),
}: {
  sentence: string;
  taskId: string;
  reportedAt?: Date;
}): ReportedFriction {
  return {
    id: randomUUIDv7(),
    reportedAt: reportedAt.toISOString(),
    sentence,
    taskId,
    sessionId: randomUUIDv7(),
    repo: {
      name: "billing",
      remote: "git@github.com:northwind/billing.git",
    },
    model: "claude-opus-4-1",
    claudeCodeVersion: "2.1.120",
  };
}

const JUST_NOW = new Date(Date.now() - 60_000).toISOString();

function justNow({ name, args }: UnnumberedMutation): UnnumberedMutation {
  return { name, args: { ...args, createdAt: JUST_NOW } };
}

async function sendConversation(
  client: ServerClient,
  taskId: string,
): Promise<void> {
  const bytes = Buffer.from('{"type":"user"}\n');
  await client.conversations.appendChunk({
    query: {
      copy: randomUUIDv7(),
      task: taskId,
      session: randomUUIDv7(),
      conversation: randomUUIDv7(),
      seq: 0,
      start: 0,
      hash: createHash("sha256").update(bytes).digest("hex"),
    },
    body: new File([gzipSync(bytes)], "chunk.gz", {
      type: "application/gzip",
    }),
  });
}

function step(
  flowStep: number,
  run: { flowRun: string; task: string },
): SharedSkillUse {
  return {
    id: randomUUIDv7(),
    at: new Date(Date.now() - 60_000 + flowStep * 1_000).toISOString(),
    skill: `step-${String(flowStep)}`,
    level: "project",
    caller: "flow",
    flow: "ship",
    flowLevel: "project",
    flowStep,
    flowSteps: 2,
    repo: "verdikt",
    session: run.flowRun,
    conversation: null,
    model: null,
    effort: null,
    ...run,
  };
}

function stepStart(
  started: number,
  run: { run: string; task: string },
): SharedFlowStepStart {
  return {
    id: randomUUIDv7(),
    at: new Date(Date.now() - 30_000 + started * 1_000).toISOString(),
    flow: "deploy",
    flowLevel: "project",
    step: started,
    steps: 2,
    repo: "verdikt",
    ...run,
  };
}

describe("the insights of the organisation", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let alex: Joined;
  const taskId = randomUUIDv7();
  const threadId = randomUUIDv7();

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri());
    ({ app, baseUrl } = await startServer());
    const fixtures = new AccountsFixtures(container.getConnectionUri());
    const { sessionToken } = await fixtures.signUpOwner(serverClient(baseUrl));
    owner = serverClient(baseUrl, sessionToken);
    alex = await join({ baseUrl, owner, email: "alex.martin@example.com" });
    await owner.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        taskSave(taskId),
        justNow(commentThreadSave(threadId, taskId)),
        justNow(commentSave(randomUUIDv7(), threadId)),
      ]),
    });
    await sendConversation(alex.client, taskId);
    await alex.client.frictions.report({
      frictions: [
        frictionOf({
          sentence: "`pnpm test:one` is not in the README.",
          taskId,
          reportedAt: new Date(Date.now() - 60_000),
        }),
        frictionOf({ sentence: "The lint is slow.", taskId: randomUUIDv7() }),
      ],
    });
    const stopped = { flowRun: randomUUIDv7(), task: randomUUIDv7() };
    const finished = { flowRun: randomUUIDv7(), task: randomUUIDv7() };
    await alex.client.skillUses.append({
      uses: [step(0, stopped), step(0, finished), step(1, finished)],
    });
  });

  afterAll(async () => {
    await app?.close();
    await container?.stop();
  });

  it("shows an owner the frictions, with their task, and the choices of the filters", async () => {
    await expect(
      owner.insights.frictions({ period: "7d", search: "README" }),
    ).resolves.toEqual({
      total: 1,
      rows: [
        {
          id: expect.any(String),
          sentence: "`pnpm test:one` is not in the README.",
          taskTitle: "Fix the login",
          repo: "billing",
          memberId: alex.memberId,
          memberName: expect.any(String),
          at: expect.any(String),
        },
      ],
    });
    await expect(
      owner.insights.frictions({ period: "30d" }),
    ).resolves.toMatchObject({
      total: 2,
      rows: [{ taskTitle: null }, { taskTitle: "Fix the login" }],
    });
    await expect(owner.insights.filters()).resolves.toMatchObject({
      members: expect.arrayContaining([
        { id: alex.memberId, name: expect.any(String) },
      ]),
      repos: ["billing", "verdikt"],
    });
  });

  it("shows an owner the conversations, by member and by repository", async () => {
    const copied = {
      conversations: 1,
      tasks: 1,
      bytes: expect.any(Number),
    };
    await expect(
      owner.insights.conversations({ period: "30d" }),
    ).resolves.toEqual({
      conversations: 1,
      tasks: 1,
      storedBytes: expect.any(Number),
      averageBytes: expect.any(Number),
      byMember: [
        { memberId: alex.memberId, name: expect.any(String), ...copied },
      ],
      byRepo: [{ repo: "verdikt", ...copied }],
    });
  });

  it("shows an owner the comments, by member and by document", async () => {
    await expect(owner.insights.comments({ period: "30d" })).resolves.toEqual({
      threads: 1,
      previousThreads: 0,
      comments: 1,
      open: 1,
      documents: 1,
      byMember: [
        {
          memberId: expect.any(String),
          name: expect.any(String),
          threads: 1,
          comments: 1,
        },
      ],
      byDocument: [
        {
          taskId,
          taskTitle: "Fix the login",
          path: "docs/plan.md",
          repo: "verdikt",
          threads: 1,
          open: 1,
          lastAt: JUST_NOW,
        },
      ],
    });
  });

  it("shows an owner the skills used, and the flow's starts that reached its last step", async () => {
    const used = { level: "repo", members: 1, byPerson: 0, byAgent: 0 };
    await expect(owner.insights.skills({ period: "30d" })).resolves.toEqual({
      skills: [
        { ...used, skill: "step-0", uses: 2, byFlow: 2 },
        { ...used, skill: "step-1", uses: 1, byFlow: 1 },
      ],
      flows: [
        { flow: "ship", steps: 2, starts: 2, members: 1, reachedLast: 1 },
      ],
    });
    await expect(
      owner.insights.skills({ period: "30d", level: "org", caller: "agent" }),
    ).resolves.toEqual({ skills: [], flows: [] });
  });

  it("shows an owner the period at a glance", async () => {
    const { perDay, ...overview } = await owner.insights.overview({
      period: "7d",
    });
    expect(overview).toEqual({
      tiles: {
        skillUses: { current: 3, previous: 0 },
        flowStarts: { current: 2, previous: 0 },
        frictions: { current: 2, previous: 0 },
        conversations: { current: 1, previous: 0 },
        comments: { current: 1, previous: 0 },
      },
      topSkills: [
        { skill: "step-0", level: "repo", uses: 2 },
        { skill: "step-1", level: "repo", uses: 1 },
      ],
      latestFrictions: [
        expect.objectContaining({ taskTitle: null }),
        expect.objectContaining({ taskTitle: "Fix the login" }),
      ],
      stored: {
        bytes: expect.any(Number),
        disk: { total: expect.any(Number), free: expect.any(Number) },
      },
    });
    expect(perDay).toHaveLength(7);
    expect(perDay.reduce((sum, { uses }) => sum + uses, 0)).toBe(3);
  });

  it("shows an owner what the server stores, one row a kind, as it measured it at startup", async () => {
    const policy = {
      keep: true,
      maxAgeDays: null,
      afterArchiveDays: null,
      maxBytes: null,
      whenFull: "delete",
      revision: 1,
    };
    const empty = {
      bytes: 0,
      count: 0,
      percent: null,
      runningOut: false,
      policy,
      canStop: true,
      pending: null,
    };
    const { total, curve, fixedKinds, ...stored } = await owner.storage.read({
      period: "30d",
    });
    expect(stored).toEqual({
      disk: { total: expect.any(Number), free: expect.any(Number) },
      perMonth: null,
      kinds: [
        {
          ...empty,
          kind: "conversations",
          percent: 0,
          heldBytes: 0,
          policy: { ...policy, maxBytes: 20_000_000_000 },
        },
        { ...empty, kind: "documents" },
        { ...empty, kind: "comments", canStop: false },
        { ...empty, kind: "frictions" },
        { ...empty, kind: "skill-uses" },
        { ...empty, kind: "load" },
        { ...empty, kind: "replaced-documents", canStop: false },
      ],
      limit: {
        maxBytes: null,
        percent: null,
        runningOut: false,
        revision: 0,
        pending: null,
      },
      heldUntil: null,
    });
    expect(fixedKinds?.map(({ kind }) => kind)).toEqual([
      "costs",
      "tasks",
      "automations",
      "members",
    ]);
    const measured = fixedKinds?.reduce((sum, { bytes }) => sum + bytes, 0);
    expect(total).toBe(measured);
    expect(curve).toEqual([{ day: expect.any(String), bytes: total }]);
  });

  it("tells an owner what is running out, and a member only that something is", async () => {
    const quiet = {
      runningOut: false,
      since: null,
      pending: [],
    };
    await expect(owner.storage.status()).resolves.toEqual({
      ...quiet,
      detail: [],
    });
    await expect(alex.client.storage.status()).resolves.toEqual({
      ...quiet,
      detail: null,
    });

    const { bytes } = await owner.storage.previewPolicy({
      kind: "conversations",
      keep: false,
      maxAgeDays: null,
      maxBytes: null,
    });
    await owner.storage.setPolicy({
      kind: "conversations",
      keep: true,
      maxAgeDays: null,
      maxBytes: bytes,
      confirmed: true,
      revision: 1,
    });
    await expect
      .poll(async () => (await alex.client.storage.status()).runningOut)
      .toBe(true);

    const { since } = await alex.client.storage.status();
    await expect(alex.client.storage.status()).resolves.toEqual({
      runningOut: true,
      since: expect.any(String),
      detail: null,
      pending: [],
    });
    await expect(owner.storage.status()).resolves.toEqual({
      runningOut: true,
      since,
      detail: [
        {
          subject: "conversations",
          bytes,
          limit: bytes,
          percent: 100,
          perMonth: null,
          fullInDays: null,
          since,
          whenFull: "delete",
        },
      ],
      pending: [],
    });
  });

  it("tells a member the rules the server deletes by, then no longer that one waits once it is undone", async () => {
    const conversations = async () => {
      const { kinds } = await alex.client.storage.policies();
      return kinds.find(({ kind }) => kind === "conversations");
    };
    await expect(conversations()).resolves.toMatchObject({
      policy: { revision: 2 },
      pending: { replaces: { maxBytes: 20_000_000_000 } },
    });
    await expect(alex.client.storage.policies()).resolves.toMatchObject({
      limit: { maxBytes: null, revision: 0, pending: null },
      heldUntil: null,
      now: expect.any(String),
    });

    await expect(
      owner.storage.undoPolicy({ kind: "conversations", revision: 1 }),
    ).rejects.toMatchObject({ code: "STORAGE.POLICY_CHANGED", status: 409 });
    await expect(
      owner.storage.undoPolicy({ kind: "conversations", revision: 2 }),
    ).resolves.toEqual({ revision: 3 });

    await expect(conversations()).resolves.toMatchObject({
      policy: { maxBytes: 20_000_000_000, revision: 3 },
      pending: null,
    });
    await expect(
      owner.storage.undoPolicy({ kind: "conversations" }),
    ).rejects.toMatchObject({ code: "STORAGE.NOTHING_PENDING", status: 409 });
  });

  it("sets a limit for the whole organization, a lower one waiting seven days", async () => {
    await expect(
      owner.storage.setLimit({ maxBytes: 1_000_000_000, revision: 0 }),
    ).resolves.toEqual({ revision: 1, effectiveAt: expect.any(String) });
    await expect(
      owner.storage.setLimit({ maxBytes: null, revision: 0 }),
    ).rejects.toMatchObject({ code: "STORAGE.POLICY_CHANGED", status: 409 });

    await expect(owner.storage.read({ period: "30d" })).resolves.toMatchObject({
      limit: { maxBytes: 1_000_000_000, pending: { replaces: null } },
    });

    await expect(
      owner.storage.setLimit({ maxBytes: null, revision: 1 }),
    ).resolves.toEqual({ revision: 2, effectiveAt: null });
  });

  it("shares what is stored out by member, repository and state of the task", async () => {
    const { byMember, byRepo, byTaskState } = await owner.storage.breakdown();

    const total = byMember.reduce((sum, { bytes }) => sum + bytes, 0);
    expect(total).toBeGreaterThan(0);
    for (const rows of [byRepo, byTaskState]) {
      expect(rows.reduce((sum, { bytes }) => sum + bytes, 0)).toBe(total);
    }
    expect(byMember.map(({ memberId }) => memberId)).toContain(alex.memberId);
  });

  it("gives the rules of what each app sends, and who follows them", async () => {
    const { rules, revision } = await alex.client.sending.rules();
    expect(revision).toBe(0);
    expect(rules).toContainEqual({ kind: "load", rule: "choice" });
    await expect(
      owner.sending.setRule({ kind: "load", rule: "required", revision }),
    ).rejects.toMatchObject({ code: "SENDING.RULE_REFUSED", status: 400 });
    await expect(
      owner.sending.setRule({ kind: "side", rule: "required", revision }),
    ).resolves.toEqual({ revision: 1 });
    await expect(
      owner.sending.setRule({ kind: "costs", rule: "never", revision }),
    ).rejects.toMatchObject({ code: "SENDING.RULE_CHANGED", status: 409 });

    await alex.client.sending.report({
      sends: [
        { kind: "documents", sends: true },
        { kind: "side", sends: false },
      ],
    });

    const { members } = await owner.sending.coverage();
    const covered = members.find(({ memberId }) => memberId === alex.memberId);
    expect(covered?.kinds).toEqual(
      expect.arrayContaining([
        { kind: "documents", coverage: "sends" },
        { kind: "side", coverage: "does-not" },
        { kind: "costs", coverage: "not-known" },
      ]),
    );
  });

  it("refuses a member what only an administrator sets or reads", async () => {
    const { storage, sending } = alex.client;
    for (const call of [
      () => storage.undoPolicy({ kind: "documents" }),
      () => storage.setLimit({ maxBytes: null, revision: 0 }),
      () => storage.breakdown(),
      () => sending.setRule({ kind: "costs", rule: "never", revision: 1 }),
      () => sending.coverage(),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: "AUTH.FORBIDDEN",
        status: 403,
      });
    }
  });

  it.each([
    ["overview"],
    ["frictions"],
    ["conversations"],
    ["comments"],
    ["skills"],
    ["load"],
  ] as const)(
    "answers a member with their own %s, whoever they ask for",
    async (read) => {
      const ownerId = (await owner.account.me()).member.id;
      const period = "30d";
      const own = await owner.insights[read]({
        period,
        member: alex.memberId,
      });
      const ofOwner = await owner.insights[read]({ period, member: ownerId });
      expect(ofOwner).not.toEqual(own);

      for (const member of [ownerId, null, alex.memberId]) {
        const answered = await alex.client.insights[read]({ period, member });
        expect(answered).toEqual(
          read === "overview" ? { ...own, stored: null } : own,
        );
      }
    },
  );

  it("gives a member no name of a colleague, and only their own repositories", async () => {
    await expect(alex.client.insights.filters()).resolves.toEqual({
      members: [],
      repos: ["billing"],
    });
    const { sharing } = await alex.client.insights.load({ period: "30d" });
    expect(sharing.map(({ memberId }) => memberId)).toEqual([alex.memberId]);
  });

  it("refuses a member what the server stores", async () => {
    const refusal = { code: "AUTH.FORBIDDEN", status: 403 };
    await expect(
      alex.client.storage.read({ period: "30d" }),
    ).rejects.toMatchObject(refusal);
    const nothingKept = {
      kind: "frictions",
      keep: false,
      maxAgeDays: null,
      maxBytes: null,
    } as const;
    await expect(
      alex.client.storage.previewPolicy(nothingKept),
    ).rejects.toMatchObject(refusal);
    await expect(
      alex.client.storage.setPolicy({
        ...nothingKept,
        confirmed: true,
        revision: 1,
      }),
    ).rejects.toMatchObject(refusal);
  });

  it("counts a run finished once the app said its last flow step started, though no skill ran in it", async () => {
    const finished = { run: randomUUIDv7(), task: randomUUIDv7() };
    const stopped = { run: randomUUIDv7(), task: randomUUIDv7() };

    await expect(
      alex.client.flowStepStarts.append({
        starts: [
          stepStart(0, finished),
          stepStart(1, finished),
          stepStart(0, stopped),
        ],
      }),
    ).resolves.toEqual({ stored: 3 });

    const { flows } = await owner.insights.skills({ period: "30d" });
    expect(flows).toContainEqual({
      flow: "deploy",
      steps: 2,
      starts: 2,
      members: 1,
      reachedLast: 1,
    });
  });
});
