import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { StorageStatusReadEvent } from "@repo/core/modules/insights/domain/insights/storage-status-read.event";
import { StorageStatusService } from "@repo/core/modules/insights/services/storage-status/storage-status.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { StorageSeqPulledEvent } from "@repo/core/modules/sync/domain/sync-organisation/storage-seq-pulled.event";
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

const ALERT = {
  subject: "conversations",
  bytes: 96,
  limit: 100,
  percent: 96,
  perMonth: 12,
  fullInDays: 4,
  since: "2026-12-02T09:00:00.000Z",
  whenFull: "stop" as const,
};

const CHECKED = new ServerCheckedEvent(ORG);

interface Script {
  role?: "admin" | "member";
  features?: string[];
  alerts?: (typeof ALERT)[];
  answers?: "ok" | "unreachable";
}

describe("StorageStatusService", () => {
  let directory: string;
  let scriptFile: string;
  let booted: BootedServer;
  let statuses: StorageStatusService;
  let heard: StorageStatusReadEvent[];

  function script({
    role = "admin",
    features = ["insights"],
    alerts = [ALERT],
    answers = "ok",
  }: Script = {}): Promise<void> {
    return writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        answers,
        features,
        accounts: [
          {
            email: CONNECT_INPUT.email,
            password: CONNECT_INPUT.password,
            role,
          },
        ],
        insights: { alerts },
      }),
    );
  }

  async function shown(): Promise<unknown> {
    const left = new AbortController();
    for await (const { organisations } of statuses.watch(
      { after: 0 },
      { signal: left.signal },
    )) {
      return organisations;
    }
    return null;
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-storage-status-"));
    scriptFile = join(directory, "test-server.json");
    await script();
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
    statuses = new StorageStatusService(
      booted.service,
      booted.events,
      booted.module.get(LoggingService),
    );
    heard = [];
    booted.events.subscribe((event) => {
      if (event instanceof StorageStatusReadEvent) {
        heard.push(event);
      }
    });
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("holds nothing before any organisation is connected", async () => {
    await statuses.handle(CHECKED);

    await expect(shown()).resolves.toEqual([]);
  });

  it("reads the status of an organisation once its server was checked, with the detail an admin gets", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);

    const status = {
      runningOut: true,
      since: ALERT.since,
      detail: [ALERT],
      pending: [],
    };
    await expect(shown()).resolves.toEqual([
      { orgId: ORG, storageNumber: null, ...status },
    ]);
    expect(heard).toEqual([new StorageStatusReadEvent(ORG, status)]);
  });

  it("reads it as soon as a connection opens", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(new ServerStateChangedEvent(ORG, true));

    await expect(shown()).resolves.toMatchObject([{ runningOut: true }]);
  });

  it("gives a member no detail", async () => {
    await script({ role: "member" });
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);

    await expect(shown()).resolves.toEqual([
      {
        orgId: ORG,
        storageNumber: null,
        runningOut: true,
        since: ALERT.since,
        detail: null,
        pending: [],
      },
    ]);
  });

  it("reads it again once a pull brought a new storage number", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);
    await script({ alerts: [] });
    await statuses.handle(new StorageSeqPulledEvent(ORG, 4));

    await expect(shown()).resolves.toEqual([
      {
        orgId: ORG,
        storageNumber: 4,
        runningOut: false,
        since: null,
        detail: [],
        pending: [],
      },
    ]);
  });

  it("tells the screen a new storage number, even when the status stays the same", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(new StorageSeqPulledEvent(ORG, 4));
    await statuses.handle(new StorageSeqPulledEvent(ORG, 5));

    await expect(shown()).resolves.toMatchObject([{ storageNumber: 5 }]);
  });

  it("keeps what it last read while the server does not answer", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);
    await script({ answers: "unreachable" });
    await statuses.handle(CHECKED);

    await expect(shown()).resolves.toMatchObject([{ runningOut: true }]);
  });

  it("shows the last status asked for, even when an earlier read answers late", async () => {
    await booted.service.connect(CONNECT_INPUT);
    const call = booted.service.offered.storage.bind(booted.service.offered);
    const late = Promise.withResolvers<null>();
    vi.spyOn(booted.service.offered, "storage").mockImplementationOnce(
      async (asked) => {
        const answer = await call(asked);
        await late.promise;
        return answer;
      },
    );
    const earlier = statuses.handle(CHECKED);
    await expect
      .poll(() => vi.mocked(booted.service.offered.storage).mock.results)
      .toHaveLength(1);
    await script({ alerts: [] });

    const later = statuses.handle(CHECKED);
    setTimeout(() => {
      late.resolve(null);
    }, 50);
    await Promise.all([earlier, later]);

    await expect(shown()).resolves.toMatchObject([{ runningOut: false }]);
  });

  it("forgets an organisation once it is disconnected", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);
    await booted.service.disconnect(ORG);
    await statuses.handle(new ServerStateChangedEvent(ORG, false));

    await expect(shown()).resolves.toEqual([]);
  });

  it("asks nothing of an older server, which offers no insights", async () => {
    await script({ features: [] });
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);

    await expect(shown()).resolves.toEqual([]);
  });

  it("gives a watcher each change, and nothing when a read changes nothing", async () => {
    await booted.service.connect(CONNECT_INPUT);
    await statuses.handle(CHECKED);
    const left = new AbortController();
    const seen: boolean[] = [];
    const watching = (async () => {
      for await (const { organisations } of statuses.watch(
        { after: 0 },
        { signal: left.signal },
      )) {
        seen.push(organisations.some(({ runningOut }) => runningOut));
      }
    })();
    await statuses.handle(CHECKED);
    await script({ alerts: [] });
    await statuses.handle(CHECKED);
    left.abort();
    await watching;

    expect(seen).toEqual([true, false]);
  });
});
