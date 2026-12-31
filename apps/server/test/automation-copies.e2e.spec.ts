import { randomUUIDv7 } from "node:crypto";

import type { NestExpressApplication } from "@nestjs/platform-express";
import { ScheduleFollowService } from "@repo/core/modules/automation/services/schedule-follow/schedule-follow.service";
import { FakeLoggerAdapter } from "@repo/core/modules/logging/adapters/logger/fake-logger.adapter";
import { HttpServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/http-server-api.adapter";
import { SERVER_API_PORT } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  REPORT,
  TOOL_START,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { startPostgres } from "@repo/core/test-utils/postgres.container";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  AccountsFixtures,
  type Joined,
  join,
  OWNER_EMAIL,
  PASSWORD,
} from "./accounts-fixtures";
import { startServer } from "./in-process-server";
import {
  type ServerClient,
  serverClient,
  useServerEnvironment,
} from "./server-under-test";
import { automationSave, numbered } from "./sync-fixtures";

const ALEX = "alex.martin@example.com";
const SAM = "sam.petit@example.com";
const WEBSITE = "https://github.com/acme/website.git";
const SECRET = "s3cret-value";
const NAME = "Client report for the board";
const MORNING = new Date("2027-01-04T06:00:00.000Z");

interface Installation extends AutomationBed {
  orgId: string;
  sync: () => Promise<void>;
  passes: (hours: number) => Promise<void>;
  runs: (automationId: string) => Promise<number>;
}

function fetchFromManyAddresses(): void {
  const direct = globalThis.fetch;
  let calls = 0;
  vi.stubGlobal("fetch", async (...[input, init]: Parameters<typeof fetch>) => {
    calls += 1;
    const request = new Request(input, init);
    request.headers.set("x-forwarded-for", `10.1.${calls >> 8}.${calls & 255}`);
    return await direct(request);
  });
}

describe("the automations of a member, across the computers and the members of an organization", () => {
  let container: StartedPostgreSqlContainer;
  let app: NestExpressApplication;
  let baseUrl: string;
  let owner: ServerClient;
  let alex: Joined;
  let sam: Joined;
  let database: AccountsFixtures;
  let opened: Installation[] = [];

  beforeAll(async () => {
    container = await startPostgres();
    useServerEnvironment(container.getConnectionUri(), {
      TRUSTED_PROXIES: "loopback",
    });
    fetchFromManyAddresses();
    ({ app, baseUrl } = await startServer());
    database = new AccountsFixtures(container.getConnectionUri());
    const { sessionToken } = await database.signUpOwner(serverClient(baseUrl));
    owner = serverClient(baseUrl, sessionToken);
    alex = await join({ baseUrl, owner, email: ALEX });
    sam = await join({ baseUrl, owner, email: SAM });
  });

  beforeEach(() => {
    opened = [];
  });

  afterEach(async () => {
    for (const { module } of opened) await module.close();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
    await container?.stop();
  });

  async function install(email: string): Promise<Installation> {
    const bed = await bootAutomations({
      imports: [CoreSyncModule.forRoot({ scriptFile: null })],
      overrides: [
        ...withoutComputerName(),
        {
          provide: SERVER_API_PORT,
          useValue: new HttpServerApiAdapter({
            logger: new FakeLoggerAdapter(),
          }),
        },
      ],
    });
    bed.clock.moveTo("UTC");
    bed.clock.set(MORNING);
    await bed.module
      .get(ServerService)
      .connect({ server: baseUrl, email, password: PASSWORD });
    const sync = async (): Promise<void> => {
      await bed.module.get(SyncEngineService).wake(null);
    };
    await sync();
    await bed.automations.recovered();
    const orgId = (await owner.account.me()).organization.id;
    if (orgId === undefined) throw new Error("The server gave no id");
    const installation: Installation = {
      ...bed,
      orgId,
      sync,
      passes: async (hours) => {
        bed.clock.advance(hours * 60 * 60_000);
        await bed.module.get(ScheduleFollowService).look();
      },
      runs: async (automationId) =>
        (
          await bed.automations.listOccurrences({
            automationId,
            after: null,
            limit: 50,
          })
        ).total,
    };
    opened.push(installation);
    return installation;
  }

  async function addWebsite(bed: Installation, root: string): Promise<string> {
    const { id } = await bed.addRepo({ root, originUrl: WEBSITE });
    bed.flowDisk.put(`${root}/.verdikt/flows`, [
      { name: "report", text: REPORT },
    ]);
    bed.flowDisk.putScripts(root, { "scripts/fetch.sh": "echo fetch\n" });
    await trustScripts({ ...bed, repoId: id });
    return id;
  }

  async function automate(
    bed: Installation,
    { repoId, token }: { repoId: string; token: string | null },
  ): Promise<string> {
    const { id } = await createAutomation(bed, {
      orgId: bed.orgId,
      name: NAME,
      repoId,
      inputs: { client: "acme", ...(token === null ? {} : { token }) },
    });
    await bed.sync();
    return id;
  }

  it("creates on one computer, comes back off on the other, moves there when it is turned on, and goes from both once removed", async () => {
    const first = await install(ALEX);
    const id = await automate(first, {
      repoId: await addWebsite(first, "/code/website"),
      token: null,
    });

    const second = await install(ALEX);
    expect(await second.automations.list(second.orgId)).toMatchObject([
      { id, name: NAME, enabled: false, runsHere: false, repoMissing: true },
    ]);
    const cloned = await addWebsite(second, "/work/site");
    await vi.waitFor(async () => {
      expect(await second.automations.get(id)).toMatchObject({
        repo: { id: cloned },
        repoMissing: false,
      });
    });
    await second.passes(6);
    expect(await second.runs(id)).toBe(0);

    await second.automations.turn({ id, enabled: true });
    await second.sync();
    await first.sync();

    expect(await first.automations.get(id)).toMatchObject({
      enabled: false,
      runsHere: false,
      nextRunAt: null,
    });
    await first.passes(24);
    expect(await first.runs(id)).toBe(0);
    expect(await second.automations.get(id)).toMatchObject({
      enabled: true,
      runsHere: true,
    });
    expect(await second.runs(id)).toBe(0);
    await second.passes(24);
    expect(await second.runs(id)).toBe(1);

    await second.automations.remove(id);
    await second.sync();
    await first.sync();

    expect(await first.automations.list(first.orgId)).toEqual([]);
    expect(await first.automations.get(id)).toBeNull();
  });

  it("stays where it was taken over when the computer it left was offline and changed it meanwhile", async () => {
    const first = await install(ALEX);
    const id = await automate(first, {
      repoId: await addWebsite(first, "/code/website"),
      token: null,
    });
    const second = await install(ALEX);
    await addWebsite(second, "/work/site");
    await vi.waitFor(async () => {
      expect(await second.automations.get(id)).toMatchObject({
        repoMissing: false,
      });
    });

    await second.automations.turn({ id, enabled: true });
    await second.sync();
    await first.automations.turn({ id, enabled: false });
    await first.sync();
    await second.sync();

    expect(await first.automations.get(id)).toMatchObject({ runsHere: false });
    expect(await second.automations.get(id)).toMatchObject({
      runsHere: true,
      enabled: true,
    });
  });

  it("carries the tool that starts one to the other computer, which may take it over, and keeps it through a save of an older app", async () => {
    const first = await install(ALEX);
    const { id } = await createAutomation(first, {
      orgId: first.orgId,
      name: NAME,
      repoId: await addWebsite(first, "/code/website"),
      inputs: { client: "acme" },
      starts: TOOL_START,
    });
    await first.sync();
    const second = await install(ALEX);
    const cloned = await addWebsite(second, "/work/site");
    await vi.waitFor(async () => {
      expect(await second.automations.get(id)).toMatchObject({
        starts: TOOL_START,
        runsHere: false,
        repoMissing: false,
      });
    });

    await second.automations.turn({ id, enabled: true });
    await second.sync();
    await first.sync();
    expect(await first.automations.get(id)).toMatchObject({
      starts: TOOL_START,
      runsHere: false,
      enabled: false,
    });

    const onServer = async () =>
      (await alex.client.sync.pull({ after: 0 })).changes.find(
        ({ row }) => row.id === id,
      )?.row;
    const {
      owner: _owner,
      visibility: _visibility,
      trigger: _trigger,
      ...older
    } = (await onServer()) ?? {};
    await alex.client.sync.push({
      clientId: randomUUIDv7(),
      mutations: numbered([
        automationSave(id, { ...older, name: "Renamed", cron: "0 9 * * *" }),
      ]),
    });
    await second.sync();
    expect(await second.automations.get(id)).toMatchObject({
      name: "Renamed",
      starts: TOOL_START,
      runsHere: true,
      enabled: true,
    });

    await second.automations.update({
      id,
      name: "Renamed",
      flow: { level: "project", name: "report" },
      repoId: cloned,
      launchText: null,
      inputs: { client: "acme" },
      agent: null,
      starts: { kind: "schedule", cron: "0 9 * * *" },
    });
    await second.sync();
    await first.sync();
    expect(await onServer()).toMatchObject({ trigger: null });
    expect(await first.automations.get(id)).toMatchObject({
      starts: { kind: "schedule", cron: "0 9 * * *" },
    });

    await second.automations.remove(id);
    await second.sync();
    await first.sync();
    expect(await first.automations.get(id)).toBeNull();
  });

  it("gives nothing of it to another member, an admin included, and keeps no secret answer on the server", async () => {
    const mine = await install(ALEX);
    const id = await automate(mine, {
      repoId: await addWebsite(mine, "/code/website"),
      token: SECRET,
    });

    for (const email of [SAM, OWNER_EMAIL]) {
      const theirs = await install(email);
      expect(await theirs.automations.list(theirs.orgId)).toEqual([]);
      expect(await theirs.automations.get(id)).toBeNull();
    }
    for (const client of [sam.client, owner]) {
      const pulled = JSON.stringify(await client.sync.pull({ after: 0 }));
      expect(pulled).not.toContain(id);
      expect(pulled).not.toContain(NAME);
      expect(pulled).not.toContain("automation_copy");
    }
    expect(JSON.stringify(await alex.client.sync.pull({ after: 0 }))).toContain(
      NAME,
    );
    const kept = await database.query("select * from automation_copy");
    expect(kept.length).toBeGreaterThan(0);
    expect(JSON.stringify(kept)).not.toContain(SECRET);
    expect(JSON.stringify(kept)).not.toContain("/code/website");
  });

  it("keeps an automation on the computer that leaves the organization, and off on the one that did not run it", async () => {
    const first = await install(ALEX);
    const id = await automate(first, {
      repoId: await addWebsite(first, "/code/website"),
      token: null,
    });
    const second = await install(ALEX);

    for (const { module, orgId } of [first, second]) {
      await module.get(SyncLeaveService).disconnect(orgId);
    }

    const personal = async (bed: Installation) =>
      (await bed.automations.list(null)).find((each) => each.id === id);
    expect(await personal(first)).toMatchObject({ enabled: true });
    expect(await personal(second)).toMatchObject({
      enabled: false,
      runsHere: true,
    });
  });
});
