import type {
  ClaudeCodePort,
  ListedModelsOptions,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  ModelListing,
  ProbeAnswer,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import { FAKE_CLAUDE_CODE } from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import type {
  ClaudeModelListStorePort,
  KeptModelList,
} from "@repo/core/modules/claude-code/adapters/claude-model-list-store/claude-model-list-store.port";
import { InMemoryClaudeModelListStoreAdapter } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/in-memory-claude-model-list-store.adapter";
import { ModelReadingService } from "@repo/core/modules/claude-code/services/model-reading/model-reading.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  FakeClockAdapter,
  FakeLoggerAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { describe, expect, it } from "vitest";

const LISTING: ModelListing = {
  defaultModel: "opus",
  own: null,
  models: [
    {
      value: "opus",
      displayName: "Opus 5.5",
      description: null,
      effortLevels: ["low", "high"],
      supportsFastMode: true,
      disabled: false,
      resolvedModel: null,
    },
  ],
};

const INSTALLATION = { path: FAKE_CLAUDE_CODE.path, version: "2.4.1" };

const KEPT: KeptModelList = {
  readAt: new Date("2025-12-31T00:00:00.000Z"),
  claude: { path: "/old/bin/claude", version: "2.1.300" },
  listing: { defaultModel: null, own: null, models: [] },
};

class ScriptedClaudeCode {
  public readonly asked: { executable: string; timeoutMs: number }[] = [];
  public readonly answers: (ProbeAnswer | Promise<ProbeAnswer>)[] = [];

  public listedModels(
    executable: string,
    { timeoutMs }: ListedModelsOptions,
  ): Promise<ProbeAnswer> {
    this.asked.push({ executable, timeoutMs });
    return Promise.resolve(this.answers.shift() ?? null);
  }
}

class UnwritableStore extends InMemoryClaudeModelListStoreAdapter {
  public override write(): Promise<void> {
    return Promise.reject(new Error("EACCES"));
  }

  public override clear(): Promise<void> {
    return Promise.reject(new Error("EACCES"));
  }
}

type Bed = {
  reading: ModelReadingService;
  port: ScriptedClaudeCode;
  store: InMemoryClaudeModelListStoreAdapter;
  clock: FakeClockAdapter;
  logger: FakeLoggerAdapter;
};

function bedOf(
  store: InMemoryClaudeModelListStoreAdapter = new InMemoryClaudeModelListStoreAdapter(),
): Bed {
  const port = new ScriptedClaudeCode();
  const clock = new FakeClockAdapter();
  const logger = new FakeLoggerAdapter();
  const fullPort: ClaudeCodePort = {
    label: "Claude",
    locate: () => Promise.resolve(null),
    stamp: () => Promise.resolve(null),
    printedVersion: () => Promise.resolve(null),
    listedModels: (executable, options) =>
      port.listedModels(executable, options),
    printed: () => Promise.resolve(null),
  };
  const kept: ClaudeModelListStorePort = store;
  return {
    reading: new ModelReadingService(
      fullPort,
      kept,
      new ClockService(clock),
      new LoggingService(logger),
    ),
    port,
    store,
    clock,
    logger,
  };
}

describe("ModelReadingService.last", () => {
  it("reads the kept file once in the life of the host", async () => {
    const { reading, store } = bedOf(
      new InMemoryClaudeModelListStoreAdapter(KEPT),
    );

    await expect(reading.last()).resolves.toEqual(KEPT);
    await expect(reading.last()).resolves.toEqual(KEPT);

    expect(store.reads).toBe(1);
  });

  it("answers nothing when nothing is kept", async () => {
    await expect(bedOf().reading.last()).resolves.toBeNull();
  });
});

describe("ModelReadingService.read", () => {
  it("probes the installation within 10 s, then keeps and writes what it lists", async () => {
    const { reading, port, store, clock } = bedOf();
    port.answers.push(LISTING);

    const read = await reading.read(INSTALLATION);

    const expected = {
      readAt: clock.now(),
      claude: INSTALLATION,
      listing: LISTING,
    };
    expect(read).toEqual(expected);
    expect(port.asked).toEqual([
      { executable: INSTALLATION.path, timeoutMs: 10_000 },
    ]);
    await expect(store.read()).resolves.toEqual(expected);
    await expect(reading.last()).resolves.toEqual(expected);
  });

  it("shares one probe between two callers asking at once", async () => {
    const { reading, port } = bedOf();
    const answer = Promise.withResolvers<ProbeAnswer>();
    port.answers.push(answer.promise);

    const first = reading.read(INSTALLATION);
    const second = reading.read(INSTALLATION);
    answer.resolve(LISTING);

    expect(await first).toEqual(await second);
    expect(port.asked).toHaveLength(1);
  });

  it("reuses a list read less than 60 s ago, and probes again after", async () => {
    const { reading, port, clock } = bedOf();
    port.answers.push(LISTING, LISTING);
    await reading.read(INSTALLATION);

    clock.advance(59_999);
    await reading.read(INSTALLATION);
    expect(port.asked).toHaveLength(1);

    clock.advance(1);
    await reading.read(INSTALLATION);
    expect(port.asked).toHaveLength(2);
  });

  it("drops the kept list on unsupported, and probes that path and version no more", async () => {
    const { reading, port, store } = bedOf(
      new InMemoryClaudeModelListStoreAdapter(KEPT),
    );
    port.answers.push("unsupported");

    await expect(reading.read(INSTALLATION)).resolves.toBeNull();
    await expect(reading.read(INSTALLATION)).resolves.toBeNull();

    expect(port.asked).toHaveLength(1);
    await expect(store.read()).resolves.toBeNull();
    await expect(reading.last()).resolves.toBeNull();
  });

  it("still probes no more a claude that refused the list once a minute has passed", async () => {
    const { reading, port, clock } = bedOf();
    port.answers.push("unsupported", LISTING);
    await reading.read(INSTALLATION);

    clock.advance(60_000);

    await expect(reading.read(INSTALLATION)).resolves.toBeNull();
    expect(port.asked).toHaveLength(1);
  });

  it("probes another version of the same path after an unsupported one", async () => {
    const { reading, port } = bedOf();
    port.answers.push("unsupported", LISTING);
    await reading.read(INSTALLATION);

    const read = await reading.read({ ...INSTALLATION, version: "2.4.2" });

    expect(port.asked).toHaveLength(2);
    expect(read?.listing).toEqual(LISTING);
  });

  it("probes again within 60 s a list whose own settings turn the hooks off, so a start sees them back on", async () => {
    const { reading, port } = bedOf();
    const off = { ...LISTING, own: { theme: null, hooksOff: true } };
    const on = { ...LISTING, own: { theme: null, hooksOff: false } };
    port.answers.push(off, on, off);

    await reading.read(INSTALLATION);
    const read = await reading.read(INSTALLATION);
    await reading.read(INSTALLATION);

    expect(read?.listing.own).toEqual({ theme: null, hooksOff: false });
    expect(port.asked).toHaveLength(2);
  });

  it("probes another installation within 60 s of a read", async () => {
    const { reading, port } = bedOf();
    port.answers.push(LISTING, LISTING);
    await reading.read(INSTALLATION);

    await reading.read({ path: "/other/bin/claude", version: "2.4.1" });

    expect(port.asked.map(({ executable }) => executable)).toEqual([
      INSTALLATION.path,
      "/other/bin/claude",
    ]);
  });

  it("probes another installation while a probe is in the air", async () => {
    const { reading, port } = bedOf();
    const answer = Promise.withResolvers<ProbeAnswer>();
    port.answers.push(answer.promise, LISTING);

    const first = reading.read(INSTALLATION);
    const second = reading.read({ ...INSTALLATION, version: "2.4.2" });
    answer.resolve(LISTING);
    await Promise.all([first, second]);

    expect(port.asked).toHaveLength(2);
  });

  it("keeps the kept list when the probe fails, and waits 60 s before probing again", async () => {
    const { reading, port, store, clock } = bedOf(
      new InMemoryClaudeModelListStoreAdapter(KEPT),
    );
    port.answers.push(null, null);

    await expect(reading.read(INSTALLATION)).resolves.toEqual(KEPT);
    clock.advance(59_999);
    await expect(reading.read(INSTALLATION)).resolves.toEqual(KEPT);
    expect(port.asked).toHaveLength(1);

    clock.advance(1);
    await reading.read(INSTALLATION);
    expect(port.asked).toHaveLength(2);
    await expect(store.read()).resolves.toEqual(KEPT);
  });

  it("keeps the list in memory and says so when the file cannot be written", async () => {
    const { reading, port, logger, clock } = bedOf(new UnwritableStore());
    port.answers.push(LISTING, "unsupported");

    await expect(reading.read(INSTALLATION)).resolves.toMatchObject({
      listing: LISTING,
    });
    await expect(reading.last()).resolves.toMatchObject({ listing: LISTING });
    clock.advance(60_000);
    await expect(
      reading.read({ ...INSTALLATION, version: "2.4.2" }),
    ).resolves.toBeNull();

    expect(
      logger.entries.filter((entry) => entry.level === "warn"),
    ).toHaveLength(2);
  });
});
