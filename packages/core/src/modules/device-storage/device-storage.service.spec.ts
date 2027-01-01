import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { BringBackItemsCommand } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.command";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { ClearCachesCommand } from "@repo/core/modules/device-storage/commands/clear-caches/clear-caches.command";
import { MeasureStorageCommand } from "@repo/core/modules/device-storage/commands/measure-storage/measure-storage.command";
import { SetSendRuleCommand } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.command";
import {
  DEVICE_STORAGE_DB,
  type DeviceStorageDb,
} from "@repo/core/modules/device-storage/database/device-storage.tables";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import {
  DeviceStorageService,
  type SendKind,
} from "@repo/core/modules/device-storage/device-storage.service";
import {
  SendRuleRefusedException,
  StorageChoicesUnreadableException,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import type {
  ItemsAsked,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { SendRulesChangedEvent } from "@repo/core/modules/device-storage/domain/send-rules/send-rules-changed.event";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import { StorageChoicesChangedEvent } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices-changed.event";
import type { StorageChoicesChange } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { GetSendRulesQuery } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.query";
import { GetStorageChoicesQuery } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.query";
import { GetStorageOverviewQuery } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.query";
import { ListPendingRemovalsQuery } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.query";
import { ListStoredItemsQuery } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.query";
import { SendingService } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerTooOldException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { StorageSeqPulledEvent } from "@repo/core/modules/sync/domain/sync-organisation/storage-seq-pulled.event";
import { spoilPreference } from "@repo/core/test-utils/preference-testing";
import {
  bootServerService,
  type BootedServer,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import {
  CONNECTED_ORGANISATION_ID as ORG,
  StubCipher,
} from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ASKED: ItemsAsked = {
  kinds: [],
  scope: "default",
  where: null,
  search: "",
  sort: "size",
  searchKinds: [],
  groupBy: "none",
  cursor: null,
  limit: 2,
};

const ALEX = {
  email: CONNECT_INPUT.email,
  password: CONNECT_INPUT.password,
  role: "admin",
} as const;

const SAM = {
  email: "sam@northwind.dev",
  password: "another-horse-battery",
  role: "member",
} as const;

function item(id: string, bytes: number): StoredItem {
  return {
    kind: "backups",
    id,
    name: id,
    bytes,
    taskId: null,
    taskTitle: null,
    person: null,
    repository: null,
    organisationId: null,
    isPersonal: true,
    archivedAt: null,
    lastOpenedAt: null,
    where: "device",
    comesBack: "no",
    writtenAt: null,
    isWaiting: false,
    isHeldOpen: false,
  };
}

function limit(
  maxBytes: number | null,
  atLimit: "stop" | "make-room",
): StorageChoicesChange {
  return { type: "device", settings: { maxBytes, atLimit } };
}

function sending(
  rules: Record<string, string>,
  { full = [], revision = 1 }: { full?: string[]; revision?: number } = {},
) {
  return { sending: { rules, full, revision } } as Partial<
    typeof SERVER_SCRIPT
  >;
}

describe("DeviceStorageService", () => {
  let directory: string;
  let scriptFile: string;
  let booted: BootedServer;
  let storage: DeviceStorageService;
  let heard: unknown[];

  async function script(changes: Partial<typeof SERVER_SCRIPT>) {
    await writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        features: ["send-rules"],
        accounts: [ALEX],
        ...changes,
      }),
    );
  }

  async function boot(): Promise<void> {
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
      imports: [CoreDeviceStorageModule],
    });
    storage = booted.module.get(DeviceStorageService);
    heard = [];
    booted.events.subscribe((event) => {
      if (
        event instanceof SendRulesChangedEvent ||
        event instanceof SendingChangedEvent ||
        event instanceof StorageChoicesChangedEvent
      ) {
        heard.push(event);
      }
    });
  }

  async function connect(): Promise<void> {
    await booted.service.connect(CONNECT_INPUT);
    await booted.service.check(ORG);
  }

  function change(asked: StorageChoicesChange): Promise<void> {
    return booted.module
      .get(CommandBus)
      .execute(new ChangeStorageChoicesCommand({ change: asked }));
  }

  async function ruled(...asked: Parameters<typeof sending>): Promise<void> {
    await script(sending(...asked));
    await booted.service.check(ORG);
  }

  function choose(send: Partial<Record<SendKind, boolean>>): Promise<void> {
    return change({ type: "choose", scope: ORG, keep: {}, send });
  }

  function sendingChanges(): SendingChangedEvent[] {
    return heard.filter((event) => event instanceof SendingChangedEvent);
  }

  async function held() {
    const { rules } = await booted.module
      .get(QueryBus)
      .execute(new GetSendRulesQuery({ orgId: ORG }));
    return rules.map((rule) => rule.held);
  }

  async function documentsShown() {
    const { scopes } = await booted.module
      .get(QueryBus)
      .execute(new GetStorageChoicesQuery());
    return scopes
      .find(({ scope }) => scope === ORG)
      ?.sends.find(({ kind }) => kind === "documents");
  }

  async function spoilChoices(): Promise<void> {
    await spoilPreference(booted.module, "deviceStorage");
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-device-storage-"));
    scriptFile = join(directory, "test-server.json");
    await script({});
    await boot();
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  describe("what is sent", () => {
    it("sends as today while the organisation set no rule and the member nothing", async () => {
      await expect(storage.sends(ORG, "conversations")).resolves.toBe(true);
      await expect(storage.sends(ORG, "side")).resolves.toBe(false);
      await expect(storage.sends(ORG, "load")).resolves.toBe(false);
      await expect(storage.sends(null, "documents")).resolves.toBe(false);
    });

    it("follows the rules of the server once it was checked, and says they changed", async () => {
      await script({
        sending: {
          rules: { side: "required", frictions: "never" },
          full: ["costs"],
          revision: 2,
        },
      });
      await connect();

      await expect.poll(() => storage.sends(ORG, "side")).toBe(true);
      await expect(storage.sends(ORG, "frictions")).resolves.toBe(false);
      await expect(storage.sendAnswer(ORG, "costs")).resolves.toMatchObject({
        isFull: true,
      });
      await expect(storage.sendAnswer(ORG, "side")).resolves.toMatchObject({
        isFull: false,
      });
      expect(heard).toContainEqual(new SendRulesChangedEvent(ORG));
    });

    it("reads the rules as it connects, before any check", async () => {
      await script({ sending: { rules: { frictions: "never" } } });
      await boot();

      await booted.service.connect(CONNECT_INPUT);

      await vi.waitFor(async () => {
        expect(await storage.sends(ORG, "frictions")).toBe(false);
      });
    });

    it("reads the rules again once a pull brought a new storage number", async () => {
      await connect();
      await expect.poll(() => heard.length).toBeGreaterThan(0);
      await script(sending({ documents: "required" }, { full: ["costs"] }));

      booted.events.publish(new StorageSeqPulledEvent(ORG, 4));

      await expect
        .poll(() => storage.sendAnswer(ORG, "costs"))
        .toMatchObject({ isFull: true });
      await expect(storage.sendAnswer(ORG, "documents")).resolves.toMatchObject(
        { rule: "required" },
      );
    });

    it("reads them once more, however many storage numbers come while it reads", async () => {
      await connect();
      await expect.poll(() => heard.length).toBeGreaterThan(0);
      await script(sending({}, { full: ["costs"] }));
      const answered = Promise.withResolvers<null>();
      const read = booted.server.sending.rules.bind(booted.server.sending);
      const rules = vi
        .spyOn(booted.server.sending, "rules")
        .mockImplementation(async (session) => {
          await answered.promise;
          return read(session);
        });

      booted.events.publish(new StorageSeqPulledEvent(ORG, 4));
      await expect.poll(() => rules.mock.calls.length).toBe(1);
      for (const seq of [5, 6, 7]) {
        booted.events.publish(new StorageSeqPulledEvent(ORG, seq));
      }
      answered.resolve(null);

      await expect.poll(() => rules.mock.calls.length).toBe(2);
      await expect
        .poll(() => storage.sendAnswer(ORG, "costs"))
        .toMatchObject({ isFull: true });
      await booted.service.check(ORG);
      await expect.poll(() => rules.mock.calls.length).toBe(3);
    });

    it("asks nothing of the server of an organisation it is not connected to", async () => {
      await connect();
      await expect.poll(() => heard.length).toBeGreaterThan(0);
      const rules = vi.spyOn(booted.server.sending, "rules");

      booted.events.publish(new StorageSeqPulledEvent("another", 4));
      booted.events.publish(new StorageSeqPulledEvent(ORG, 4));

      await expect.poll(() => rules.mock.calls.length).toBe(1);
    });

    it("goes back to today's rules once the server no longer offers any", async () => {
      await script({ sending: { rules: { frictions: "never" } } });
      await connect();
      await expect.poll(() => storage.sends(ORG, "frictions")).toBe(false);

      await script({ features: [] });
      await booted.service.check(ORG);

      await expect.poll(() => storage.sends(ORG, "frictions")).toBe(true);
    });

    it("follows the member where the organisation leaves the choice", async () => {
      await change({
        type: "choose",
        scope: "default",
        keep: {},
        send: { side: true },
      });
      await expect(storage.sends(ORG, "side")).resolves.toBe(true);

      await change({
        type: "choose",
        scope: ORG,
        keep: {},
        send: { side: false },
      });
      await expect(storage.sendAnswer(ORG, "side")).resolves.toEqual({
        sends: false,
        rule: "choice",
        decidedBy: "own",
        isFull: false,
      });
      expect(heard).toEqual([
        new StorageChoicesChangedEvent(),
        new StorageChoicesChangedEvent(),
      ]);
    });

    it("sends what is required, and nothing left to a choice it cannot read", async () => {
      await change({
        type: "choose",
        scope: "default",
        keep: {},
        send: { load: true },
      });
      await spoilChoices();

      await expect(storage.sends(ORG, "conversations")).resolves.toBe(true);
      await expect(storage.sendAnswer(ORG, "load")).resolves.toEqual({
        sends: false,
        rule: "choice",
        decidedBy: "unreadable",
        isFull: false,
      });
    });

    it("sets a rule as an admin, and follows it at once", async () => {
      await connect();
      const commands = booted.module.get(CommandBus);

      await expect(
        commands.execute(
          new SetSendRuleCommand({
            orgId: ORG,
            kind: "side",
            rule: "required",
            revision: 0,
          }),
        ),
      ).resolves.toEqual({ revision: 1 });
      await expect(storage.sends(ORG, "side")).resolves.toBe(true);
      await expect(
        commands.execute(
          new SetSendRuleCommand({
            orgId: ORG,
            kind: "load",
            rule: "required",
            revision: 1,
          }),
        ),
      ).rejects.toThrow(SendRuleRefusedException);
    });

    it("says a server without the feature is too old to set a rule, and keeps to today's", async () => {
      await script({ features: [] });
      await connect();

      await expect(
        booted.module.get(CommandBus).execute(
          new SetSendRuleCommand({
            orgId: ORG,
            kind: "side",
            rule: "required",
            revision: 0,
          }),
        ),
      ).rejects.toThrow(ServerTooOldException);
      await expect(
        booted.module
          .get(QueryBus)
          .execute(new GetSendRulesQuery({ orgId: ORG })),
      ).resolves.toMatchObject({ isOffered: false, revision: null });
    });

    it("sends nothing by rules it cannot read, until the server gives them again", async () => {
      const at = new Date("2026-12-01T10:00:00.000Z");
      await booted.module
        .get<symbol, DeviceStorageDb>(DEVICE_STORAGE_DB, { strict: false })
        .insertInto("send_rules")
        .values({
          org_id: ORG,
          rules_json: "not json",
          revision: 1,
          created_at: at,
          updated_at: at,
        })
        .execute();

      await expect(storage.sends(ORG, "documents")).resolves.toBe(false);
      await connect();
      await expect.poll(() => storage.sends(ORG, "documents")).toBe(true);
    });
  });

  describe("what changes in what is sent", () => {
    it("sends nothing before the rules of a server that has some are read", async () => {
      const rules = vi
        .spyOn(booted.server.sending, "rules")
        .mockResolvedValue({ ok: false, failure: "unreachable" });
      await connect();

      await expect(storage.sends(ORG, "documents")).resolves.toBe(false);
      await expect(storage.takes(ORG, "documents")).resolves.toBe(false);

      rules.mockRestore();
      await booted.service.check(ORG);
      await expect.poll(() => storage.takes(ORG, "documents")).toBe(true);
    });

    it("takes nothing after the computer slept until the rules are read again, then follows them", async () => {
      await script(sending({ frictions: "required" }));
      await connect();
      await expect.poll(() => storage.takes(ORG, "frictions")).toBe(true);
      await expect.poll(() => sendingChanges().length).toBe(1);
      heard = [];

      booted.service.renewReaches();

      await expect(storage.takes(ORG, "frictions")).resolves.toBe(false);
      await expect(storage.takes(ORG, "conversations")).resolves.toBe(false);

      await ruled({ frictions: "never" }, { revision: 2 });
      await expect.poll(() => storage.takes(ORG, "conversations")).toBe(true);
      await expect(storage.takes(ORG, "frictions")).resolves.toBe(false);
      await expect
        .poll(sendingChanges)
        .toContainEqual(new SendingChangedEvent(ORG));
    });

    it("does not take for new the rules a read brings that was asked before the computer slept", async () => {
      await connect();
      await expect.poll(() => storage.takes(ORG, "documents")).toBe(true);
      const answered = Promise.withResolvers<null>();
      const read = booted.server.sending.rules.bind(booted.server.sending);
      const rules = vi
        .spyOn(booted.server.sending, "rules")
        .mockImplementationOnce(async (session) => {
          const old = await read(session);
          await answered.promise;
          return old;
        });
      booted.events.publish(new StorageSeqPulledEvent(ORG, 4));
      await expect.poll(() => rules.mock.calls.length).toBe(1);

      booted.service.renewReaches();
      const kept = vi.spyOn(booted.module.get(SendingService), "readDuring");
      answered.resolve(null);
      await expect.poll(() => kept.mock.calls.length).toBe(1);

      await expect(storage.takes(ORG, "documents")).resolves.toBe(false);
      await booted.service.check(ORG);
      await expect.poll(() => storage.takes(ORG, "documents")).toBe(true);
    });

    it("sends again to a server without rules whose link came back while an older check still ran", async () => {
      await script({ features: [] });
      await connect();
      await expect.poll(() => storage.takes(ORG, "documents")).toBe(true);
      const answered = Promise.withResolvers<null>();
      const me = booted.server.me.bind(booted.server);
      const asked = vi
        .spyOn(booted.server, "me")
        .mockImplementationOnce(async (session) => {
          await answered.promise;
          return me(session);
        });
      const running = booted.service.check(ORG);
      await expect.poll(() => asked.mock.calls.length).toBe(1);

      booted.server.hold("listDevices")({ ok: false, failure: "unreachable" });
      await expect(booted.service.listDevices(ORG)).rejects.toThrow(
        "did not answer",
      );
      await booted.service.listDevices(ORG);
      await expect(storage.takes(ORG, "documents")).resolves.toBe(false);
      answered.resolve(null);
      await running;

      await expect.poll(() => storage.takes(ORG, "documents")).toBe(true);
    });

    it("takes nothing of a kind the server has no room for, though it is sent", async () => {
      await connect();
      await ruled({}, { full: ["conversations"], revision: 2 });

      await expect.poll(() => storage.takes(ORG, "conversations")).toBe(false);
      await expect(storage.sends(ORG, "conversations")).resolves.toBe(true);
      await expect(storage.pastOwed(ORG, "conversations")).resolves.toBeNull();
    });

    it("owes no past to an organization that sent it from the start", async () => {
      await connect();

      await expect(storage.pastOwed(ORG, "conversations")).resolves.toBeNull();
      await expect(storage.sendingSince(ORG, "load")).resolves.toBeNull();
    });

    it("owes the past of a kind turned on, until it was sent", async () => {
      await script(sending({ usage: "choice" }));
      await connect();
      await expect
        .poll(async () => (await storage.sendAnswer(ORG, "usage")).rule)
        .toBe("choice");
      await choose({ usage: false });
      await expect(storage.pastOwed(ORG, "usage")).resolves.toBeNull();
      await choose({ usage: true });

      const asked = await storage.pastOwed(ORG, "usage");
      expect(asked).toBe(1);
      await storage.pastSent({ orgId: ORG, kind: "usage", asked: 1 });
      await expect(storage.pastOwed(ORG, "usage")).resolves.toBeNull();
    });

    it("sends the load from the moment the member says so", async () => {
      await connect();
      booted.clock.set(new Date("2026-12-05T10:00:00.000Z"));
      await choose({ load: true });
      await expect(storage.sendingSince(ORG, "load")).resolves.toEqual(
        new Date("2026-12-05T10:00:00.000Z"),
      );

      await choose({ load: false });
      await expect(storage.sendingSince(ORG, "load")).resolves.toBeNull();
      booted.clock.set(new Date("2026-12-08T10:00:00.000Z"));
      await choose({ load: true });
      await expect(storage.sendingSince(ORG, "load")).resolves.toEqual(
        new Date("2026-12-08T10:00:00.000Z"),
      );
    });

    it("sends the load from the return to an organization on, never what was recorded while out of it", async () => {
      await connect();
      booted.clock.set(new Date("2026-12-05T10:00:00.000Z"));
      await choose({ load: true });
      await storage.sendingSince(ORG, "load");
      await booted.service.disconnect(ORG);
      booted.clock.set(new Date("2026-12-20T10:00:00.000Z"));
      await connect();

      await expect(storage.sendingSince(ORG, "load")).resolves.toEqual(
        new Date("2026-12-20T10:00:00.000Z"),
      );
      booted.clock.set(new Date("2026-12-21T10:00:00.000Z"));
      await booted.service.check(ORG);
      await expect(storage.sendingSince(ORG, "load")).resolves.toEqual(
        new Date("2026-12-20T10:00:00.000Z"),
      );
      await expect(storage.sends(ORG, "load")).resolves.toBe(true);
      await expect(storage.pastOwed(ORG, "documents")).resolves.toBeNull();
    });

    it("takes back the yes for the load when it cannot read whose it was", async () => {
      const at = new Date("2026-12-01T10:00:00.000Z");
      await booted.module
        .get<symbol, DeviceStorageDb>(DEVICE_STORAGE_DB, { strict: false })
        .insertInto("sending_state")
        .values({
          org_id: ORG,
          member_id: "0193f5a0-7c1e-7a00-8000-0000000000ff",
          kinds_json: "not json",
          created_at: at,
          updated_at: at,
        })
        .execute();
      await change({
        type: "choose",
        scope: "default",
        keep: {},
        send: { load: true },
      });
      await connect();

      await expect(storage.sendingSince(ORG, "load")).resolves.toBeNull();
      await expect(storage.sends(ORG, "load")).resolves.toBe(false);
    });

    it("forgets what another member of this device chose for the organization, and keeps what is chosen by default", async () => {
      await script({ accounts: [ALEX, SAM] });
      await connect();
      await choose({ side: true, load: true });
      await change({
        type: "choose",
        scope: ORG,
        keep: { conversations: 7 },
        send: {},
      });
      await expect(storage.sends(ORG, "side")).resolves.toBe(true);
      await booted.service.disconnect(ORG);

      await booted.service.connect({ ...CONNECT_INPUT, ...SAM });
      await booted.service.check(ORG);

      await expect.poll(() => storage.takes(ORG, "documents")).toBe(true);
      await expect(storage.takes(ORG, "side")).resolves.toBe(false);
      await expect(storage.takes(ORG, "load")).resolves.toBe(false);
      const { scopes } = await booted.module
        .get(QueryBus)
        .execute(new GetStorageChoicesQuery());
      expect(scopes[1]?.chosen).toEqual({
        keep: { conversations: 7 },
        send: {},
      });

      booted.clock.set(new Date("2026-12-05T10:00:00.000Z"));
      await change({
        type: "choose",
        scope: "default",
        keep: {},
        send: { load: true },
      });
      await booted.service.disconnect(ORG);
      await connect();
      await expect.poll(() => storage.takes(ORG, "load")).toBe(true);
    });

    it("takes nothing by the choice of another member while it is still being forgotten", async () => {
      await script({ accounts: [ALEX, SAM], features: [] });
      await connect();
      await choose({ side: true });
      await booted.service.disconnect(ORG);
      const { promise, resolve } = Promise.withResolvers<undefined>();
      const preferences = booted.module.get(PreferenceService, {
        strict: false,
      });
      const set = preferences.set.bind(preferences);
      vi.spyOn(preferences, "set").mockImplementation(async (...asked) => {
        if (asked[0] === "deviceStorage") {
          await promise;
        }
        await set(...asked);
      });

      await booted.service.connect({ ...CONNECT_INPUT, ...SAM });
      await booted.service.check(ORG);
      const taken = storage.takes(ORG, "side");
      resolve(undefined);

      await expect(taken).resolves.toBe(false);
    });

    it("says once that what is sent changed, and says nothing when it did not", async () => {
      await connect();
      await expect.poll(sendingChanges).toEqual([new SendingChangedEvent(ORG)]);
      await choose({ load: true });
      await expect.poll(() => sendingChanges().length).toBe(2);

      await change({ type: "device", settings: { maxBytes: 5_000 } });
      await booted.service.check(ORG);
      expect(sendingChanges()).toHaveLength(2);

      await ruled({}, { full: ["costs"], revision: 3 });
      await expect.poll(() => sendingChanges().length).toBe(3);
    });

    it("reports to the server what it sends, once each time it changes and once a connection", async () => {
      const report = vi.spyOn(booted.server.sending, "report");
      await connect();
      await expect.poll(() => report.mock.calls.length).toBe(1);
      expect(report.mock.calls[0]?.[1]).toContainEqual({
        kind: "load",
        sends: false,
      });
      await booted.service.check(ORG);
      await choose({ load: true });
      await expect.poll(() => report.mock.calls.length).toBe(2);
      expect(report.mock.calls[1]?.[1]).toContainEqual({
        kind: "load",
        sends: true,
      });

      await booted.service.disconnect(ORG);
      await connect();
      await expect.poll(() => report.mock.calls.length).toBe(3);
    });

    it("reports again at the next check what the server did not take", async () => {
      const report = vi
        .spyOn(booted.server.sending, "report")
        .mockResolvedValueOnce({ ok: false, failure: "unreachable" });
      await booted.service.connect(CONNECT_INPUT);
      await expect.poll(() => report.mock.calls.length).toBe(1);

      await booted.service.check(ORG);
      await expect.poll(() => report.mock.calls.length).toBe(2);
    });

    it("holds back the documents a rule of the member names, unless they are required", async () => {
      await script(sending({ documents: "choice" }));
      await connect();
      await change({
        type: "save-rule",
        rule: {
          id: null,
          pattern: "*.private.md",
          scope: ORG,
          action: { type: "never-send" },
        },
      });
      const paths = ["plan.md", "notes/a.private.md"];
      await expect
        .poll(() => storage.sendsDocuments({ orgId: ORG, paths }))
        .toEqual(new Set(["plan.md"]));
      await expect(
        storage.sendsDocuments({ orgId: null, paths: ["plan.md"] }),
      ).resolves.toEqual(new Set());

      await ruled({ documents: "required" }, { revision: 2 });
      await expect
        .poll(() => storage.sendsDocuments({ orgId: ORG, paths }))
        .toEqual(new Set(paths));

      await ruled({ documents: "never" }, { revision: 3 });
      await expect
        .poll(() => storage.sendsDocuments({ orgId: ORG, paths }))
        .toEqual(new Set());
    });

    it("tells how much waits for room, for a full kind alone", async () => {
      storage.holdWith({
        kind: "costs",
        held: () => Promise.resolve({ count: 3, bytes: null }),
      });
      storage.holdWith({
        kind: "documents",
        held: () => Promise.reject(new Error("no such table")),
      });
      await connect();
      await expect(held()).resolves.toEqual(Array(7).fill(null));

      await ruled({}, { full: ["costs", "documents"], revision: 2 });
      await expect
        .poll(held)
        .toEqual([
          null,
          { count: 3, bytes: null },
          null,
          null,
          null,
          null,
          null,
        ]);
    });
  });

  describe("what is chosen", () => {
    it("tells every scope what it keeps and sends, and who decided it", async () => {
      await connect();
      await change({
        type: "choose",
        scope: ORG,
        keep: { conversations: 7 },
        send: {},
      });

      const read = await booted.module
        .get(QueryBus)
        .execute(new GetStorageChoicesQuery());

      expect(read.isReadable).toBe(true);
      expect(read.scopes.map(({ scope }) => scope)).toEqual([
        "default",
        ORG,
        "personal",
      ]);
      expect(read.scopes[1]).toMatchObject({
        chosen: { keep: { conversations: 7 }, send: {} },
        keep: { conversations: 7, documentDays: 7 },
      });
      expect(read.scopes[1]?.sends).toContainEqual({
        kind: "documents",
        sends: true,
        rule: "required",
        decidedBy: "rule",
        isFull: false,
      });
    });

    it("says the rules are not read yet when it starts offline and never read any", async () => {
      vi.spyOn(booted.server.sending, "rules").mockResolvedValue({
        ok: false,
        failure: "unreachable",
      });
      await connect();
      await booted.module.close();
      await script({ answers: "unreachable" });
      await boot();
      await booted.service.check(ORG);

      expect(await documentsShown()).toMatchObject({ decidedBy: "unreadable" });

      await script({});
      await booted.service.check(ORG);
      await expect
        .poll(documentsShown)
        .toMatchObject({ sends: true, decidedBy: "rule" });
    });

    it("tells the screens once a server without rules was heard", async () => {
      await script({ features: [] });
      await connect();
      await booted.module.close();
      await boot();
      expect(await documentsShown()).toMatchObject({ decidedBy: "unreadable" });
      const changed = vi.spyOn(
        booted.module.get(StorageChangesService),
        "changed",
      );

      await booted.service.check(ORG);
      await expect.poll(() => changed.mock.calls).toEqual([["rules"]]);
      await booted.service.check(ORG);

      expect(await documentsShown()).toMatchObject({ sends: true });
      expect(changed).toHaveBeenCalledOnce();
    });

    it("keeps two changes asked for at once", async () => {
      await Promise.all([
        change({ type: "device", settings: { maxBytes: 5_000 } }),
        change({ type: "device", settings: { removeAgentFiles: true } }),
      ]);

      await expect(storage.choices()).resolves.toMatchObject({
        maxBytes: 5_000,
        removeAgentFiles: true,
      });
    });

    it("changes nothing over choices it cannot read, and starts again from a reset", async () => {
      await change({ type: "device", settings: { maxBytes: 5_000 } });
      await spoilChoices();

      await expect(storage.choices()).resolves.toBeNull();
      await expect(
        change({ type: "device", settings: { maxBytes: 1 } }),
      ).rejects.toThrow(StorageChoicesUnreadableException);
      await change({ type: "reset", scope: "default" });
      await expect(storage.choices()).resolves.toMatchObject({
        maxBytes: null,
      });
    });
  });

  describe("what is stored", () => {
    it("shows nothing measured at first, then the sizes, and keeps the others when one fails", async () => {
      storage.register({
        name: "backups",
        measure: () => Promise.resolve({ bytes: 60, count: 3, byScope: [] }),
        list: () => Promise.resolve([]),
        leavingUnder: null,
        remove: () => Promise.resolve({ bytes: 0, count: 0, missing: [] }),
      });
      storage.register({
        name: "logs",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.reject(new Error("no such folder")),
        list: () => Promise.resolve([]),
      });
      storage.registerAgentFolder({
        agent: "claude",
        measure: () => Promise.resolve({ path: "/agents/claude", bytes: 900 }),
      });
      const queries = booted.module.get(QueryBus);
      const overview = () => queries.execute(new GetStorageOverviewQuery());

      await expect(overview()).resolves.toMatchObject({
        kinds: [
          { kind: "backups", size: null, canRemove: true },
          { kind: "logs", size: null, canRemove: false },
        ],
        totalBytes: 0,
        isMeasuring: false,
      });
      await booted.module.get(CommandBus).execute(new MeasureStorageCommand());
      await expect.poll(async () => (await overview()).isMeasuring).toBe(false);
      await expect(overview()).resolves.toMatchObject({
        kinds: [
          {
            family: "app",
            size: { bytes: 60 },
            measuredAt: expect.any(Number),
          },
          { size: null, measuredAt: null },
        ],
        agents: [{ agent: "claude", bytes: 900 }],
        totalBytes: 60,
      });
    });

    it("refuses a kind registered twice", () => {
      const kind = {
        name: "logs",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
        list: () => Promise.resolve([]),
      } as const;
      storage.register(kind);

      expect(() => {
        storage.register(kind);
      }).toThrow("registered twice");
    });

    it.each([
      { kind: "ignored-files", pin: { kind: "worktrees", id: "task-1" } },
      { kind: "ignored-files", pin: { kind: "ignored-files", id: "task-1" } },
      {
        kind: "member-documents",
        pin: { kind: "member-documents", id: "task:task-1" },
      },
    ] as const)(
      "says $kind are kept once $pin.kind $pin.id is pinned",
      async ({ kind, pin }) => {
        storage.register({
          name: kind,
          leavingUnder: null,
          remove: null,
          measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
          list: () =>
            Promise.resolve([
              { ...item("held", 2), kind, taskId: "task-1" },
              { ...item("free", 1), kind, taskId: "task-2" },
            ]),
        });
        await change({ type: "pin", items: [pin] });

        const page = await booted.module
          .get(QueryBus)
          .execute(new ListStoredItemsQuery(ASKED));

        expect(page.items).toMatchObject([
          { id: "held", isKept: true, pins: [pin] },
          { id: "free", isKept: false, pins: [] },
        ]);
      },
    );

    it("tells when an item was last used: its opening, or else its last write", async () => {
      const written = { ...item("written", 3), writtenAt: 7 };
      storage.register({
        name: "ignored-files",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
        list: () =>
          Promise.resolve(
            [
              written,
              { ...written, id: "opened", bytes: 2, lastOpenedAt: 5 },
              item("unknown", 1),
            ].map((one) => ({ ...one, kind: "ignored-files" as const })),
          ),
      });

      const page = await booted.module
        .get(QueryBus)
        .execute(new ListStoredItemsQuery({ ...ASKED, limit: 10 }));

      expect(page.items).toMatchObject([
        { id: "written", lastUsedAt: 7 },
        { id: "opened", lastUsedAt: 5 },
        { id: "unknown", lastUsedAt: null },
      ]);
    });

    it("names every pin that keeps an item, its own included", async () => {
      storage.register({
        name: "ignored-files",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
        list: () =>
          Promise.resolve([
            { ...item("held", 2), kind: "ignored-files", taskId: "task-1" },
          ]),
      });
      const pins = [
        { kind: "ignored-files", id: "held" },
        { kind: "worktrees", id: "task-1" },
      ] as const;
      await change({ type: "pin", items: [...pins] });

      const page = await booted.module
        .get(QueryBus)
        .execute(new ListStoredItemsQuery(ASKED));

      expect(page.items[0]?.pins).toEqual(pins);
    });

    it("lists the items page by page from one reading, and names a kind it could not read", async () => {
      let readings = 0;
      storage.register({
        name: "backups",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
        list: () => {
          readings += 1;
          return Promise.resolve([item("a", 1), item("b", 3), item("c", 2)]);
        },
      });
      storage.register({
        name: "logs",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
        list: () => Promise.reject(new Error("no such folder")),
      });
      await change({ type: "pin", items: [{ kind: "backups", id: "c" }] });
      const queries = booted.module.get(QueryBus);

      const first = await queries.execute(new ListStoredItemsQuery(ASKED));
      const second = await queries.execute(
        new ListStoredItemsQuery({ ...ASKED, cursor: first.next }),
      );

      expect(first).toMatchObject({
        items: [
          { id: "b", isKept: false },
          { id: "c", isKept: true },
        ],
        total: { bytes: 6, count: 3 },
        unread: ["logs"],
      });
      expect(second.items.map(({ id }) => id)).toEqual(["a"]);
      expect(second.next).toBeNull();
      expect(readings).toBe(1);
    });

    it("says an item is kept, and when it leaves, as its kind says it", async () => {
      storage.register({
        name: "backups",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 0, count: 0, byScope: [] }),
        list: () =>
          Promise.resolve([
            { ...item("kept", 3), isKept: true, leavesAt: null },
            { ...item("leaving", 2), isKept: false, leavesAt: 42 },
            item("silent", 1),
          ]),
      });

      const page = await booted.module
        .get(QueryBus)
        .execute(new ListStoredItemsQuery({ ...ASKED, limit: 10 }));

      expect(
        page.items.map(({ id, isKept, leavesAt }) => [id, isKept, leavesAt]),
      ).toEqual([
        ["kept", true, null],
        ["leaving", false, 42],
        ["silent", false, null],
      ]);
    });

    it("says the room left only when the limit stops the storage, none before it is measured", async () => {
      storage.register({
        name: "backups",
        leavingUnder: null,
        remove: null,
        measure: () => Promise.resolve({ bytes: 60, count: 3, byScope: [] }),
        list: () => Promise.resolve([]),
      });
      await expect(storage.roomLeft("backups")).resolves.toBeNull();

      await change(limit(100, "stop"));
      await expect(storage.roomLeft("backups")).resolves.toEqual({
        bytes: 0,
        measuredAt: null,
      });
      await storage.measured();
      await expect(storage.roomLeft("backups")).resolves.toEqual({
        bytes: 40,
        measuredAt: expect.any(Number),
      });
      await change(limit(50, "stop"));
      await expect(storage.roomLeft("backups")).resolves.toMatchObject({
        bytes: 0,
      });
      await change(limit(100, "make-room"));
      await expect(storage.roomLeft("backups")).resolves.toBeNull();
      await change(limit(null, "stop"));
      await expect(storage.roomLeft("backups")).resolves.toBeNull();
    });

    it("brings back each item through the module that moved its kind", async () => {
      const asked: unknown[] = [];
      for (const kind of ["conversations", "archived-documents"] as const) {
        storage.moveWith({
          kind,
          statuses: () => Promise.resolve([]),
          places: () => Promise.resolve([]),
          preview: () =>
            Promise.resolve({ moves: [], stays: [], hidesSecrets: false }),
          bringBack: (items) => {
            asked.push([kind, items.map(({ id }) => id)]);
            return Promise.resolve({
              bytes: 10,
              count: 1,
              missing: [],
              stayed: items.slice(1).map((ref) => ({ ref, reason: "open" })),
            });
          },
        });
      }

      const back = await booted.module.get(CommandBus).execute(
        new BringBackItemsCommand({
          items: [
            { kind: "conversations", id: "a" },
            { kind: "archived-documents", id: "b" },
            { kind: "conversations", id: "c" },
          ],
        }),
      );

      expect(back).toEqual({
        bytes: 20,
        count: 2,
        missing: [],
        stayed: [{ ref: { kind: "conversations", id: "c" }, reason: "open" }],
      });
      expect(asked).toEqual([
        ["conversations", ["a", "c"]],
        ["archived-documents", ["b"]],
      ]);
      expect(() => {
        storage.moveWith({
          kind: "conversations",
          statuses: () => Promise.resolve([]),
          places: () => Promise.resolve([]),
          preview: () =>
            Promise.resolve({ moves: [], stays: [], hidesSecrets: false }),
          bringBack: () =>
            Promise.resolve({ bytes: 0, count: 0, missing: [], stayed: [] }),
        });
      }).toThrow(/already says how it moves/u);
    });

    it("has nothing waiting to leave nor any cache to clear at first", async () => {
      await expect(
        booted.module.get(QueryBus).execute(new ListPendingRemovalsQuery()),
      ).resolves.toEqual([]);
      await expect(
        booted.module.get(CommandBus).execute(new ClearCachesCommand()),
      ).resolves.toEqual({ bytes: 0, count: 0 });
    });

    it("tells what changed to who watches", async () => {
      const left = new AbortController();
      const changes = storage.watch({ after: 0 }, { signal: left.signal });
      const first = await changes.next();
      await change({ type: "device", settings: { maxBytes: 5_000 } });
      const second = await changes.next();
      left.abort();

      expect(first.value).toMatchObject({ versions: { choices: 0 } });
      expect(second.value).toMatchObject({ versions: { choices: 1 } });
    });
  });
});
