import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import { AutomationOutboxService } from "@repo/core/modules/automation/services/automation-outbox/automation-outbox.service";
import { ScheduleFollowService } from "@repo/core/modules/automation/services/schedule-follow/schedule-follow.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  REPORT,
  runAutomation,
  TOOL_START,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { disconnectBedRepo } from "@repo/core/test-utils/flow-testing";
import { seeServerFeatures } from "@repo/core/test-utils/server-testing";
import {
  AUTOMATION_TRIGGERS_FEATURE,
  AUTOMATIONS_FEATURE,
} from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MEMBER = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-000000000002",
};
const AUTOMATION_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const WEBSITE = "/code/website";
const REMOTE = "github.com/acme/website";
const SECRET = "s3cret-value";
const NEW_SERVER = [AUTOMATIONS_FEATURE, AUTOMATION_TRIGGERS_FEATURE];
const NEVER_DUE = "0 0 30 2 *";

function at(text: string): Date {
  return new Date(text);
}

function row(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: AUTOMATION_ID,
    owner: MEMBER.owner,
    visibility: "private",
    createdAt: "2027-01-01T06:00:00.000Z",
    updatedAt: "2027-01-01T06:00:00.000Z",
    deletedAt: null,
    name: "Client report",
    flowLevel: "project",
    flowName: "report",
    repoName: "website",
    repoRemote: REMOTE,
    launchText: null,
    inputs: { client: "acme" },
    secretInputs: ["token"],
    cron: "0 8 * * *",
    enabled: true,
    deviceId: "another-installation",
    takeOvers: 0,
    ...changes,
  };
}

function holdFreshStart(bed: AutomationBed): {
  repos: Promise<void>;
  resume: () => void;
} {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  vi.spyOn(bed.module.get(RepoService), "freshStart").mockImplementation(
    async () => {
      reached.resolve();
      await released.promise;
    },
  );
  return { repos: reached.promise, resume: released.resolve };
}

describe("AutomationCopyService", () => {
  let bed: AutomationBed;
  let automations: AutomationRepositoryPort;
  let occurrences: OccurrenceRepositoryPort;
  let outbox: AutomationOutboxService;

  beforeEach(async () => {
    bed = await bootAutomations();
    bed.clock.moveTo("UTC");
    bed.clock.set(at("2027-01-04T06:00Z"));
    automations = bed.module.get<symbol, AutomationRepositoryPort>(
      AUTOMATION_REPOSITORY,
    );
    occurrences = bed.module.get<symbol, OccurrenceRepositoryPort>(
      OCCURRENCE_REPOSITORY,
    );
    outbox = bed.module.get(AutomationOutboxService);
    offers(NEW_SERVER);
    await bed.module.get(PreferenceService).attachOrganisation(MEMBER);
    await outbox.open(MEMBER.orgId);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
  });

  function offers(features: string[]): void {
    seeServerFeatures(bed.module, { orgId: MEMBER.orgId, features });
  }

  function receive(changes: Record<string, unknown> = {}): Promise<void> {
    return bed.automations.receive({
      orgId: MEMBER.orgId,
      rows: [row(changes)],
    });
  }

  async function addWebsite(): Promise<string> {
    const { id } = await bed.addRepo({
      root: WEBSITE,
      originUrl: "git@github.com:acme/website.git",
    });
    bed.flowDisk.put(`${WEBSITE}/.verdikt/flows`, [
      { name: "report", text: REPORT },
    ]);
    bed.flowDisk.putScripts(WEBSITE, { "scripts/fetch.sh": "echo fetch\n" });
    return id;
  }

  async function found(
    id = AUTOMATION_ID,
  ): Promise<AutomationDetailResponseDto> {
    const automation = await bed.automations.get(id);
    if (automation === null) {
      throw new Error("the automation is not here");
    }
    return automation;
  }

  async function sent(): Promise<Record<string, unknown>[]> {
    const entries = await outbox.outboxPage(MEMBER, 10);
    await outbox.acknowledge(
      MEMBER,
      entries.map(({ args, revision }) => ({ id: args.id, revision })),
    );
    return entries.map(({ args }) => args);
  }

  async function myRow(): Promise<Record<string, unknown>> {
    const { id } = await createAutomation(bed, {
      orgId: MEMBER.orgId,
      inputs: { client: "acme", token: SECRET },
    });
    const [args] = await sent();
    if (args?.id !== id) {
      throw new Error("the automation was not queued");
    }
    return { ...args, owner: MEMBER.owner };
  }

  function receiveRow(changed: Record<string, unknown>): Promise<void> {
    return bed.automations.receive({ orgId: MEMBER.orgId, rows: [changed] });
  }

  async function followSchedule(id: string): Promise<void> {
    const { errors } = await bed.automations.update({
      id,
      name: "Client report",
      flow: { level: "project", name: "report" },
      repoId: bed.repoId,
      launchText: null,
      inputs: { client: "acme" },
      agent: null,
      starts: { kind: "schedule", cron: "0 9 * * *" },
    });
    expect(errors).toBeNull();
  }

  async function stateOf(id: string): Promise<unknown> {
    return (await occurrences.findAll())
      .filter(({ automationId }) => automationId === id)
      .map(({ state, reason }) => ({ state, reason }));
  }

  describe("what an installation sends", () => {
    it("sends an automation of the organisation under the installation that runs it, a secret answer by its name alone", async () => {
      const args = await myRow();
      const { owner: deviceId } = await bed.module
        .get(PreferenceService)
        .localIdentity(bed.clock.now());

      expect(args).toEqual({
        id: args.id,
        owner: MEMBER.owner,
        createdAt: "2027-01-04T06:00:00.000Z",
        updatedAt: "2027-01-04T06:00:00.000Z",
        deletedAt: null,
        name: "Client report",
        flowLevel: "project",
        flowName: "report",
        repoName: "platform",
        repoRemote: null,
        launchText: null,
        inputs: { client: "acme" },
        secretInputs: ["token"],
        agent: null,
        cron: "0 8 * * *",
        trigger: null,
        enabled: true,
        deviceId,
        takeOvers: 0,
      });
      expect(JSON.stringify(args)).not.toContain(SECRET);
    });

    it("sends nothing of a Personal automation", async () => {
      await createAutomation(bed);

      await expect(sent()).resolves.toEqual([]);
    });

    it("sends nothing when only what stays here changes: a pause, or the times already checked", async () => {
      const { id } = await myRow();
      bed.putFlow("report", "steps: nothing\n");
      await runAutomation(bed, String(id));
      expect((await found(String(id))).pause?.reason).toBe("flow-broken");

      await expect(sent()).resolves.toEqual([]);
    });

    it("holds what changes while the server is too old, says nothing waits, and sends it once the server is updated", async () => {
      offers([]);
      const { id } = await createAutomation(bed, { orgId: MEMBER.orgId });

      await expect(sent()).resolves.toEqual([]);
      await expect(outbox.waiting(MEMBER)).resolves.toBe(0);
      await expect(
        outbox.uploadPage({ ...MEMBER, since: null, after: null, limit: 10 }),
      ).resolves.toEqual([]);

      offers([AUTOMATIONS_FEATURE]);
      await expect(outbox.waiting(MEMBER)).resolves.toBe(1);
      await expect(sent()).resolves.toMatchObject([{ id }]);
    });

    it("sends what starts one when a tool does, and nothing this device reads or notes about it", async () => {
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        starts: TOOL_START,
      });

      await expect(sent()).resolves.toMatchObject([
        { id, cron: NEVER_DUE, trigger: TOOL_START },
      ]);
      await followSchedule(id);
      await expect(sent()).resolves.toMatchObject([
        { id, cron: "0 9 * * *", trigger: null },
      ]);
    });

    it("holds one a tool starts while the server keeps no trigger, says nothing waits, and sends it once the server is updated", async () => {
      offers([AUTOMATIONS_FEATURE]);
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        starts: TOOL_START,
      });
      const scheduled = await createAutomation(bed, { orgId: MEMBER.orgId });

      await expect(outbox.waiting(MEMBER)).resolves.toBe(1);
      await expect(sent()).resolves.toMatchObject([{ id: scheduled.id }]);
      await expect(outbox.waiting(MEMBER)).resolves.toBe(0);
      await expect(automations.isWaiting(id)).resolves.toBe(true);

      offers(NEW_SERVER);
      await expect(outbox.waiting(MEMBER)).resolves.toBe(1);
      await expect(sent()).resolves.toMatchObject([
        { id, trigger: TOOL_START },
      ]);
    });

    it("sends one held for its trigger as soon as it follows a schedule, whatever the server", async () => {
      offers([AUTOMATIONS_FEATURE]);
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        starts: TOOL_START,
      });
      await followSchedule(id);

      await expect(sent()).resolves.toMatchObject([
        { id, cron: "0 9 * * *", trigger: null },
      ]);
    });

    it("queues one a tool starts again for a server that went back in time, even to a release that keeps no trigger", async () => {
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        starts: TOOL_START,
      });
      await sent();

      offers([AUTOMATIONS_FEATURE]);
      const again = await outbox.uploadPage({
        ...MEMBER,
        since: new Date(0),
        again: true,
        after: null,
        limit: 10,
      });
      await outbox.requeue(
        MEMBER,
        again.map((args) => args.id),
      );
      await expect(sent()).resolves.toEqual([]);

      offers(NEW_SERVER);
      await expect(sent()).resolves.toMatchObject([
        { id, trigger: TOOL_START },
      ]);
    });

    it("sends the removal of one a tool started to a server that keeps no trigger, since none is left to lose", async () => {
      offers([AUTOMATIONS_FEATURE]);
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        starts: TOOL_START,
      });
      await bed.automations.remove(id);

      await expect(sent()).resolves.toMatchObject([
        { id, deletedAt: expect.any(String) },
      ]);
    });

    it("queues what is written once the session ended, for a server that was too old too", async () => {
      offers([]);
      await outbox.close(MEMBER.orgId);
      const { id } = await createAutomation(bed, { orgId: MEMBER.orgId });
      await outbox.open(MEMBER.orgId);

      offers([AUTOMATIONS_FEATURE]);
      await expect(sent()).resolves.toMatchObject([{ id }]);
    });

    it("queues what the member has when the organisation is first attached, and nothing at the next sign-in", async () => {
      await automations.forgetWaiting(MEMBER.orgId);
      const { id } = await createAutomation(bed, { orgId: MEMBER.orgId });
      const removed = await createAutomation(bed, { orgId: MEMBER.orgId });
      await bed.automations.remove(removed.id);
      await expect(sent()).resolves.toEqual([]);

      await outbox.open(MEMBER.orgId);
      await expect(sent()).resolves.toMatchObject([{ id }]);

      await outbox.close(MEMBER.orgId);
      await outbox.open(MEMBER.orgId);
      await expect(sent()).resolves.toEqual([]);
    });

    it("hands out every automation of the member by pages for a resend, those changed at one instant by id", async () => {
      const first = await createAutomation(bed, { orgId: MEMBER.orgId });
      bed.clock.advance(1000);
      const tied = [
        await createAutomation(bed, { orgId: MEMBER.orgId }),
        await createAutomation(bed, { orgId: MEMBER.orgId }),
      ];
      await createAutomation(bed, { orgId: null });
      const all = { ...MEMBER, since: new Date(0), again: true, limit: 2 };

      const page = await outbox.uploadPage({ ...all, after: null });
      const last = page.at(-1);
      if (last === undefined) throw new Error("the first page is empty");
      const next = await outbox.uploadPage({
        ...all,
        after: { updatedAt: new Date(last.updatedAt), id: last.id },
      });

      expect([page.length, next.length]).toEqual([2, 1]);
      expect([...page, ...next].map(({ id }) => id)).toEqual([
        first.id,
        ...tied.map(({ id }) => id).toSorted(),
      ]);
      await expect(
        outbox.uploadPage({ ...all, owner: "another member", after: null }),
      ).resolves.toEqual([]);
    });

    it("queues again a row it no longer holds, and leaves one it holds at its revision", async () => {
      const first = await createAutomation(bed, { orgId: MEMBER.orgId });
      await sent();
      const second = await createAutomation(bed, { orgId: MEMBER.orgId });
      await bed.automations.turn({ id: second.id, enabled: false });
      const held = await outbox.outboxPage(MEMBER, 10);

      await outbox.requeue({ ...MEMBER, orgId: "another" }, [first.id]);
      await expect(outbox.outboxPage(MEMBER, 10)).resolves.toEqual(held);
      await outbox.requeue(MEMBER, [first.id, second.id]);

      const entries = await outbox.outboxPage(MEMBER, 10);
      expect(entries.map(({ args }) => args.id).toSorted()).toEqual(
        [first.id, second.id].toSorted(),
      );
      expect(entries).toContainEqual(held[0]);
    });
  });

  describe("an automation another installation runs", () => {
    it("comes back off, with its repo found by its remote and its secrets to type again", async () => {
      const repoId = await addWebsite();

      await receive();

      expect(await bed.automations.list(MEMBER.orgId)).toMatchObject([
        {
          id: AUTOMATION_ID,
          repo: { id: repoId, name: "website", remote: REMOTE },
          enabled: false,
          runsHere: false,
          repoMissing: false,
          missingSecrets: ["token"],
          nextRunAt: null,
          pause: null,
          lastRun: null,
        },
      ]);
      await expect(sent()).resolves.toEqual([]);
    });

    it("says which repo it needs, never takes one that only shares its name, and finds it once added", async () => {
      await bed.addRepo({
        root: "/other/website",
        originUrl: "https://github.com/other/website.git",
      });
      await receive();
      expect(await found()).toMatchObject({
        repo: { id: null, name: "website", remote: REMOTE },
        repoMissing: true,
      });

      await expect(
        bed.automations.turn({ id: AUTOMATION_ID, enabled: true }),
      ).rejects.toMatchObject({ code: "AUTOMATION.REPO_NOT_CONNECTED" });
      expect(await found()).toMatchObject({ runsHere: false, enabled: false });

      const repoId = await addWebsite();
      await vi.waitFor(async () => {
        expect(await found()).toMatchObject({
          repo: { id: repoId },
          repoMissing: false,
        });
      });
      await expect(sent()).resolves.toEqual([]);
    });

    it("finds another clone of its repo once the one it had is disconnected", async () => {
      const first = await addWebsite();
      await receive();
      await disconnectBedRepo({ commands: bed.commands, repoId: first });
      expect((await found()).repoMissing).toBe(true);

      const second = await bed.addRepo({
        root: "/work/website",
        originUrl: "https://github.com/acme/website",
      });

      await vi.waitFor(async () => {
        expect((await found()).repo.id).toBe(second.id);
      });
    });

    it("runs nothing by its schedule, until it is taken over, and then nothing of the past", async () => {
      await addWebsite();
      await bed.automations.recovered();
      await receive({ secretInputs: [] });
      bed.clock.set(at("2027-01-04T12:00Z"));
      await bed.module.get(ScheduleFollowService).look();
      await expect(stateOf(AUTOMATION_ID)).resolves.toEqual([]);

      await bed.automations.turn({ id: AUTOMATION_ID, enabled: true });
      await bed.module.get(ScheduleFollowService).look();

      expect(await found()).toMatchObject({
        runsHere: true,
        enabled: true,
        nextRunAt: at("2027-01-05T08:00Z"),
      });
      await expect(stateOf(AUTOMATION_ID)).resolves.toEqual([]);
      const { owner: deviceId } = await bed.module
        .get(PreferenceService)
        .localIdentity(bed.clock.now());
      await expect(sent()).resolves.toMatchObject([
        { id: AUTOMATION_ID, enabled: true, deviceId, takeOvers: 1 },
      ]);
    });

    it("waits for its secrets once taken over, and asks for them by name", async () => {
      await addWebsite();
      await receive();

      await bed.automations.turn({ id: AUTOMATION_ID, enabled: true });

      await vi.waitFor(async () => {
        expect((await found()).pause).toMatchObject({
          reason: "input-missing",
          inputs: [{ name: "token", kind: "missing" }],
        });
      });
    });

    it("stays where it runs when it is changed here, with the names of the secrets that are kept there", async () => {
      const repoId = await addWebsite();
      await receive();

      const { errors } = await bed.automations.update({
        id: AUTOMATION_ID,
        name: "Weekly report",
        flow: { level: "project", name: "report" },
        repoId,
        launchText: null,
        inputs: { client: "acme" },
        agent: null,
        starts: { kind: "schedule", cron: "0 8 * * 1" },
      });

      expect(errors).toBeNull();
      await expect(sent()).resolves.toMatchObject([
        {
          name: "Weekly report",
          cron: "0 8 * * 1",
          secretInputs: ["token"],
          deviceId: "another-installation",
        },
      ]);
    });

    it("runs once by hand without being taken over", async () => {
      await addWebsite();
      await receive({ secretInputs: [] });

      await runAutomation(bed, AUTOMATION_ID);

      await expect(stateOf(AUTOMATION_ID)).resolves.toMatchObject([
        { state: "held", reason: "scripts" },
      ]);
      expect((await found()).runsHere).toBe(false);
    });
  });

  describe("an automation this installation runs", () => {
    it("turns off here once another installation took it over: a run that waits is set aside, and nothing more is due", async () => {
      await bed.automations.recovered();
      const mine = await myRow();
      const id = String(mine.id);
      await runAutomation(bed, id);
      await expect(stateOf(id)).resolves.toMatchObject([{ state: "held" }]);

      await receiveRow({
        ...mine,
        deviceId: "another-installation",
        updatedAt: "2027-01-04T06:30:00.000Z",
      });
      bed.clock.set(at("2027-01-04T12:00Z"));
      await bed.module.get(ScheduleFollowService).look();

      expect(await found(id)).toMatchObject({
        runsHere: false,
        enabled: false,
        secretInputs: [{ name: "token", kept: true }],
      });
      await expect(stateOf(id)).resolves.toEqual([
        { state: "skipped", reason: "by-you" },
      ]);
    });

    it("takes back the notification of a held run once another installation took the automation over", async () => {
      await bed.automations.recovered();
      const mine = await myRow();
      const id = `held-run:${String(mine.id)}`;
      await runAutomation(bed, String(mine.id));
      await vi.waitFor(() => {
        expect(bed.notifier.notified).toMatchObject([{ id }]);
      });
      const before = bed.notifier.cleared.length;

      await receiveRow({
        ...mine,
        deviceId: "another-installation",
        updatedAt: "2027-01-04T06:30:00.000Z",
      });

      expect(bed.notifier.cleared.slice(before)).toContainEqual({
        kind: "notification",
        id,
      });
    });

    it("takes back every notification of an automation removed elsewhere", async () => {
      await bed.automations.recovered();
      const mine = await myRow();
      const id = String(mine.id);
      const before = bed.notifier.cleared.length;

      await receiveRow({
        ...mine,
        deletedAt: "2027-01-04T06:30:00.000Z",
        updatedAt: "2027-01-04T06:30:00.000Z",
      });

      expect(bed.notifier.cleared.slice(before)).toEqual([
        { kind: "automation", automationId: id },
      ]);
    });

    it("drops the scheduled run that was still starting when another installation took it over", async () => {
      await trustScripts(bed);
      await bed.automations.recovered();
      const mine = await myRow();
      const id = String(mine.id);
      const { repos, resume } = holdFreshStart(bed);
      bed.clock.set(at("2027-01-04T08:00Z"));
      await bed.module.get(ScheduleFollowService).look();
      await repos;

      await receiveRow({
        ...mine,
        deviceId: "another-installation",
        updatedAt: "2027-01-04T08:00:00.000Z",
      });
      resume();

      await vi.waitFor(async () => {
        await expect(stateOf(id)).resolves.toEqual([
          { state: "skipped", reason: "by-you" },
        ]);
      });
    });

    it("takes a change made elsewhere, keeps its repo and its secrets, and says nothing back", async () => {
      const mine = await myRow();
      const id = String(mine.id);

      await receiveRow({
        ...mine,
        name: "Weekly report",
        updatedAt: "2027-01-04T06:30:00.000Z",
      });

      expect(await found(id)).toMatchObject({
        name: "Weekly report",
        runsHere: true,
        enabled: true,
        repo: { id: bed.repoId },
        missingSecrets: [],
      });
      await expect(sent()).resolves.toEqual([]);
    });

    it("takes the launch text it was given elsewhere, and sends the one it is given here", async () => {
      await receive({ launchText: "last week" });
      expect((await found()).launchText).toBe("last week");

      const automation = await automations.getById(AUTOMATION_ID);
      if (automation === null) throw new Error("the automation is not here");
      const { name, flow, repo, inputs, agent, starts } = automation;
      automation.change(
        { name, flow, repo, inputs, agent, starts, launchText: "this week" },
        bed.clock.now(),
      );
      await automations.save(automation);

      await expect(sent()).resolves.toMatchObject([
        { id: AUTOMATION_ID, launchText: "this week" },
      ]);
    });

    it("sends the agent it is given, keeps it when a row names none, and reads the one of a newer app", async () => {
      const agent = {
        id: "codex",
        model: "gpt-5",
        effort: "high",
        permissionMode: "ask",
        fastMode: false,
      } as const;
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        agent,
      });
      const [mine] = await sent();
      expect(mine).toMatchObject({ id, agent });
      const older = { ...mine, owner: MEMBER.owner, agent: undefined };

      await receiveRow({ ...older, name: "Weekly report" });
      expect(await found(id)).toMatchObject({ name: "Weekly report", agent });

      await receiveRow({
        ...older,
        agent: { ...agent, id: "later", effort: "extreme", more: true },
      });
      expect((await found(id)).agent).toEqual({ ...agent, id: "later" });
    });

    it("keeps an answer that became secret elsewhere, out of the row", async () => {
      const mine = await myRow();
      const id = String(mine.id);

      await receiveRow({
        ...mine,
        inputs: {},
        secretInputs: ["client", "token"],
      });

      expect((await found(id)).missingSecrets).toEqual([]);
      await expect(
        bed.module.get(FlowSecretService).keptInputs(id),
      ).resolves.toEqual({
        state: "kept",
        values: { client: "acme", token: SECRET },
      });
    });

    it("forgets the secrets of a flow it no longer starts", async () => {
      const mine = await myRow();
      const id = String(mine.id);

      await receiveRow({ ...mine, flowName: "other" });

      expect((await found(id)).missingSecrets).toEqual(["token"]);
      await expect(
        bed.module.get(FlowSecretService).keptInputs(id),
      ).resolves.toEqual({ state: "kept", values: {} });
    });

    it("keeps its own change while it waits to be sent, whatever the server says", async () => {
      const mine = await myRow();
      const id = String(mine.id);
      await bed.automations.turn({ id, enabled: false });

      await receiveRow({ ...mine, name: "Theirs" });

      expect(await found(id)).toMatchObject({
        name: "Client report",
        enabled: false,
      });
      await expect(sent()).resolves.toMatchObject([{ enabled: false }]);
    });

    it("keeps the tool that starts it when a server that keeps no trigger names none, and follows the schedule of one that says there is none", async () => {
      const { id } = await createAutomation(bed, {
        orgId: MEMBER.orgId,
        starts: TOOL_START,
      });
      const [args] = await sent();
      const older = {
        ...args,
        owner: MEMBER.owner,
        cron: "0 9 * * *",
        trigger: undefined,
      };

      await receiveRow({ ...older, name: "Renamed elsewhere" });
      expect(await found(id)).toMatchObject({
        name: "Renamed elsewhere",
        starts: TOOL_START,
      });

      await receiveRow({ ...older, trigger: null });
      expect(await found(id)).toMatchObject({
        starts: { kind: "schedule", cron: "0 9 * * *" },
        nextRunAt: at("2027-01-04T09:00Z"),
      });
      await expect(sent()).resolves.toEqual([]);
    });

    it("is started by the tool it was given elsewhere, whatever its cron says", async () => {
      const mine = await myRow();

      await receiveRow({ ...mine, trigger: TOOL_START });

      expect(await found(String(mine.id))).toMatchObject({
        starts: TOOL_START,
        nextRunAt: null,
      });
    });

    it("keeps the tool it was just given while that waits, whatever the server says", async () => {
      const mine = await myRow();
      const id = String(mine.id);
      offers([AUTOMATIONS_FEATURE]);
      await bed.automations.update({
        id,
        name: "Client report",
        flow: { level: "project", name: "report" },
        repoId: bed.repoId,
        launchText: null,
        inputs: { client: "acme" },
        agent: null,
        starts: TOOL_START,
      });

      await receiveRow({ ...mine, name: "Renamed elsewhere" });

      expect(await found(id)).toMatchObject({
        name: "Client report",
        starts: TOOL_START,
      });
    });

    it("tells nothing when the server gives back what it was sent", async () => {
      const mine = await myRow();
      const saved = vi.spyOn(automations, "saveReceived");

      await receiveRow(mine);

      expect(saved).not.toHaveBeenCalled();
    });

    it("goes once it was removed elsewhere, with its secrets, and comes back when another change kept it", async () => {
      const mine = await myRow();
      const id = String(mine.id);

      await receiveRow({ ...mine, deletedAt: "2027-01-04T06:30:00.000Z" });
      await expect(bed.automations.list(MEMBER.orgId)).resolves.toEqual([]);
      await expect(
        bed.module.get(FlowSecretService).keptInputs(id),
      ).resolves.toEqual({ state: "kept", values: {} });

      await receiveRow({ ...mine, name: "Kept" });
      expect(await found(id)).toMatchObject({ name: "Kept", runsHere: true });
    });
  });

  describe("one started by what only a later app knows", () => {
    const LATER_KIND = { kind: "webhook", path: "/ready" };

    it.each([
      ["a kind it does not know", LATER_KIND],
      ["a tool with a rule it does not know", { ...TOOL_START, only: "bugs" }],
      ["a tool it cannot read", { kind: "tool", tool: "ready-tickets" }],
    ])(
      "comes here with the others and starts nothing, for %s",
      async (_case, trigger) => {
        await bed.automations.recovered();
        const mine = await myRow();
        const id = String(mine.id);

        await bed.automations.receive({
          orgId: MEMBER.orgId,
          rows: [{ ...mine, trigger }, row()],
        });
        bed.clock.set(at("2027-01-05T12:00Z"));
        await bed.module.get(ScheduleFollowService).look();

        expect(await bed.automations.list(MEMBER.orgId)).toHaveLength(2);
        expect(await found(id)).toMatchObject({
          starts: { kind: "schedule", cron: NEVER_DUE },
          nextRunAt: null,
        });
        await expect(stateOf(id)).resolves.toEqual([]);
      },
    );

    it("is taken over without saying a word of what starts it, so that the server keeps it", async () => {
      await addWebsite();
      await receive({ cron: NEVER_DUE, trigger: LATER_KIND });

      await bed.automations.turn({ id: AUTOMATION_ID, enabled: true });

      const [args] = await sent();
      expect(args).toMatchObject({ id: AUTOMATION_ID, takeOvers: 1 });
      expect(args).not.toHaveProperty("trigger");
    });

    it("is started by its tool once this app knows it and reads the row again, from then on", async () => {
      const mine = await myRow();
      const id = String(mine.id);
      await receiveRow({ ...mine, cron: NEVER_DUE, trigger: undefined });
      expect((await found(id)).starts).toEqual({
        kind: "schedule",
        cron: NEVER_DUE,
      });

      bed.clock.set(at("2027-01-06T06:00Z"));
      await receiveRow({ ...mine, cron: NEVER_DUE, trigger: TOOL_START });

      expect(await found(id)).toMatchObject({ starts: TOOL_START });
      expect((await automations.getById(id))?.checkedUntil).toEqual(
        at("2027-01-06T06:00Z"),
      );
    });

    it("loses it only to the schedule the user gives it here", async () => {
      await addWebsite();
      await receive({ cron: NEVER_DUE, trigger: LATER_KIND });

      await followSchedule(AUTOMATION_ID);

      await expect(sent()).resolves.toMatchObject([
        { id: AUTOMATION_ID, cron: "0 9 * * *", trigger: null },
      ]);
    });
  });

  it("brings what starts an automation another installation runs, and says who runs it once taken over", async () => {
    await addWebsite();
    await receive({
      cron: NEVER_DUE,
      trigger: TOOL_START,
      secretInputs: [],
      takeOvers: 3,
    });
    expect(await found()).toMatchObject({
      starts: TOOL_START,
      runsHere: false,
      enabled: false,
    });

    await bed.automations.turn({ id: AUTOMATION_ID, enabled: true });

    const { owner: deviceId } = await bed.module
      .get(PreferenceService)
      .localIdentity(bed.clock.now());
    await expect(sent()).resolves.toMatchObject([
      { trigger: TOOL_START, enabled: true, deviceId, takeOvers: 4 },
    ]);
  });

  it("skips a row it cannot read and one removed before it ever came here, and takes the others", async () => {
    await bed.automations.receive({
      orgId: MEMBER.orgId,
      rows: [
        row({ id: "0190a3c2-7b1e-7c00-8000-000000000002", flowLevel: "org" }),
        row({
          id: "0190a3c2-7b1e-7c00-8000-000000000003",
          deletedAt: "2027-01-02T06:00:00.000Z",
        }),
        row(),
      ],
    });

    const listed = await bed.automations.list(MEMBER.orgId);
    expect(listed.map(({ id }) => id)).toEqual([AUTOMATION_ID]);
  });

  it("brings every automation of an organisation left to Personal: the ones run here stay on, the others are off, and nothing more is sent or received", async () => {
    const personal = await bed.module
      .get(PreferenceService)
      .localIdentity(bed.clock.now());
    const { id } = await createAutomation(bed, { orgId: MEMBER.orgId });
    await receive();

    await outbox.close(MEMBER.orgId);
    await bed.module.get(PreferenceService).detachOrganisation(MEMBER.orgId);
    await bed.automations.leaveOrganisation(MEMBER.orgId, personal);

    expect(await found(id)).toMatchObject({ runsHere: true, enabled: true });
    expect(await found()).toMatchObject({ runsHere: true, enabled: false });
    await expect(bed.automations.list(null)).resolves.toHaveLength(2);
    await expect(sent()).resolves.toEqual([]);

    await receive({ name: "From the server" });
    expect((await found()).name).toBe("Client report");
  });
});
