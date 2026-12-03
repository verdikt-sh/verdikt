import type { AccountNamePort } from "@repo/core/modules/server/adapters/account-name/account-name.port";
import {
  CliAccountNameAdapter,
  type CliAccountNameOptions,
} from "@repo/core/modules/server/adapters/account-name/cli-account-name.adapter";
import { FakeAccountNameAdapter } from "@repo/core/modules/server/adapters/account-name/fake-account-name.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import {
  bootProcessService,
  bootRealProcessService,
  type ProcessTestBedOptions,
} from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const ID = { command: "/usr/bin/id", args: ["-F"] };

interface Created {
  names: AccountNamePort;
  logger: FakeLoggerAdapter;
  close: () => Promise<void>;
}

async function overId(
  prepare: ProcessTestBedOptions["prepare"],
  options: Partial<Omit<CliAccountNameOptions, "processes" | "logger">> = {},
): Promise<Created> {
  const bed = await bootProcessService({
    saved: null,
    prepare,
    shellReads: null,
  });
  const logger = new FakeLoggerAdapter();
  return {
    names: new CliAccountNameAdapter({
      processes: bed.service,
      logger,
      userName: () => "alex",
      platform: "darwin",
      ...options,
    }),
    logger,
    close: async () => {
      await bed.service.stopAll();
      await bed.module.close();
    },
  };
}

const opened: Created[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((created) => created.close()));
});

async function create(created: Promise<Created>): Promise<Created> {
  const done = await created;
  opened.push(done);
  return done;
}

describe.each([
  {
    name: "CliAccountNameAdapter",
    create: () => overId((fake) => fake.answer(ID, "Alex Martin\n")),
  },
  {
    name: "FakeAccountNameAdapter",
    create: (): Promise<Created> =>
      Promise.resolve({
        names: new FakeAccountNameAdapter(),
        logger: new FakeLoggerAdapter(),
        close: () => Promise.resolve(),
      }),
  },
])("$name keeps the account name port's contract", ({ create: make }) => {
  it("answers the full name of the account, trimmed", async () => {
    const created = await create(make());

    await expect(created.names.read()).resolves.toBe("Alex Martin");
  });
});

describe("FakeAccountNameAdapter", () => {
  it("answers no name when it is given none", async () => {
    await expect(new FakeAccountNameAdapter(null).read()).resolves.toBeNull();
  });
});

describe("CliAccountNameAdapter", () => {
  it("answers the user name off macOS without asking id, and warns of nothing", async () => {
    const created = await create(
      overId((fake) => fake.answer(ID, "Alex Doe\n"), { platform: "linux" }),
    );

    await expect(created.names.read()).resolves.toBe("alex");
    expect(created.logger.messages("warn")).toEqual([]);
  });

  it("falls back on the user name when the account has no full name", async () => {
    const created = await create(overId((fake) => fake.answer(ID, "  \n")));

    await expect(created.names.read()).resolves.toBe("alex");
    expect(created.logger.messages("warn")).toEqual([
      "the account name could not be read",
    ]);
  });

  it("falls back on the user name when id does not answer in time", async () => {
    const created = await create(overId(() => undefined, { timeoutMs: 10 }));

    await expect(created.names.read()).resolves.toBe("alex");
  });

  it("falls back on the user name when id cannot be started", async () => {
    const created = await create(
      overId((fake) => fake.notDirectories.add("/")),
    );

    await expect(created.names.read()).resolves.toBe("alex");
    expect(created.logger.messages("warn")).toEqual([
      "the account name could not be read",
    ]);
  });

  it.each([
    ["is empty", () => " "],
    [
      "cannot be read",
      () => {
        throw new Error("no such user");
      },
    ],
  ])("answers no name when the user name %s too", async (_case, userName) => {
    const created = await create(
      overId(() => undefined, { timeoutMs: 10, userName }),
    );

    await expect(created.names.read()).resolves.toBeNull();
  });

  it("reads the user name of this process by default", async () => {
    const bed = await bootProcessService({
      saved: null,
      prepare: () => undefined,
      shellReads: null,
    });
    try {
      const name = await new CliAccountNameAdapter({
        processes: bed.service,
        logger: new FakeLoggerAdapter(),
        timeoutMs: 10,
        platform: hostPlatform(),
      }).read();

      expect(name?.length).toBeGreaterThan(0);
    } finally {
      await bed.service.stopAll();
      await bed.module.close();
    }
  });

  it("reads a name from the real id command", async () => {
    const bed = await bootRealProcessService();
    try {
      const name = await new CliAccountNameAdapter({
        processes: bed.service,
        logger: new FakeLoggerAdapter(),
        platform: hostPlatform(),
      }).read();

      expect(name?.length).toBeGreaterThan(0);
    } finally {
      await bed.close();
    }
  });
});
