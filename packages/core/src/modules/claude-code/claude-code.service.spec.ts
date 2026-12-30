import {
  ClaudeCodeMissingException,
  type ClaudeCodePort,
  type ListedModelsOptions,
  type PrintedVersionOptions,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  OwnSettings,
  PrintAnswer,
  PrintRequest,
  ProbeAnswer,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  FakeClaudeCodeAdapter,
  type FakeClaudeCodeFile,
} from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { NodeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/node-claude-code.adapter";
import type { KeptModelList } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/claude-model-list-store.port";
import { InMemoryClaudeModelListStoreAdapter } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/in-memory-claude-model-list-store.adapter";
import { InMemoryClaudeTokenSourceAdapter } from "@repo/core/modules/claude-code/adapters/token-source/in-memory-claude-token-source.adapter";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { ClaudeAskDomainService } from "@repo/core/modules/claude-code/domain/services/claude-ask/claude-ask.domain-service";
import { ClaudeAgentService } from "@repo/core/modules/claude-code/services/claude-agent/claude-agent.service";
import { ClaudeConversationService } from "@repo/core/modules/claude-code/services/claude-conversation/claude-conversation.service";
import { ClaudeLaunchService } from "@repo/core/modules/claude-code/services/claude-launch/claude-launch.service";
import { ClaudeReportService } from "@repo/core/modules/claude-code/services/claude-report/claude-report.service";
import { ModelListService } from "@repo/core/modules/claude-code/services/model-list/model-list.service";
import { ModelReadingService } from "@repo/core/modules/claude-code/services/model-reading/model-reading.service";
import { PrintService } from "@repo/core/modules/claude-code/services/print/print.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ShellReadResult } from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  FakeClockAdapter,
  FakeLoggerAdapter,
  FakeShellEnvironmentAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { bootProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const IN_LAUNCH_PATH: FakeClaudeCodeFile = {
  path: "/usr/bin/claude",
  executable: true,
  prints: "2.4.1 (Claude Code)",
};

const IN_SHELL_PATH: FakeClaudeCodeFile = {
  path: "/shell/bin/claude",
  executable: true,
  prints: "2.4.1 (Claude Code)",
};

const SHELL_READ: ShellReadResult = {
  ok: true,
  env: { PATH: "/shell/bin" },
};

function printing(prints: string | null): FakeClaudeCodeAdapter {
  return new FakeClaudeCodeAdapter([{ ...IN_LAUNCH_PATH, prints }]);
}

type ClaudeCodeBed = {
  shellEnvironment: ShellEnvironmentService;
  store?: InMemoryClaudeModelListStoreAdapter;
};

function claudeCodeOf(
  port: ClaudeCodePort,
  {
    shellEnvironment,
    store = new InMemoryClaudeModelListStoreAdapter(),
  }: ClaudeCodeBed,
): ClaudeCodeService {
  return new ClaudeCodeService(
    port,
    shellEnvironment,
    new ModelListService(),
    new ModelReadingService(
      port,
      store,
      new ClockService(new FakeClockAdapter()),
      new LoggingService(new FakeLoggerAdapter()),
    ),
    new PrintService(port, new LoggingService(new FakeLoggerAdapter())),
    new ClaudeAgentService(
      new InMemoryClaudeTokenSourceAdapter(),
      new ClaudeLaunchService(),
      new ClaudeReportService(new ClaudeAskDomainService()),
      new ClaudeConversationService(shellEnvironment),
      shellEnvironment,
    ),
  );
}

function valuesOf(models: readonly { value: string }[]): string[] {
  return models.map((model) => model.value);
}

const NOT_PROBED: Pick<ClaudeCodePort, "stamp" | "listedModels" | "printed"> = {
  stamp: () => Promise.resolve(null),
  listedModels: () => Promise.resolve(null),
  printed: () => Promise.resolve(null),
};

class CountingClaudeCode implements ClaudeCodePort {
  public searches = 0;
  public versions = 0;

  public constructor(
    private readonly inner: ClaudeCodePort,
    private readonly answersVersion = true,
  ) {}

  public locate(searchPath: string): Promise<string | null> {
    this.searches += 1;
    return this.inner.locate(searchPath);
  }

  public stamp(executable: string): Promise<string | null> {
    return this.inner.stamp(executable);
  }

  public printedVersion(
    executable: string,
    options: PrintedVersionOptions,
  ): Promise<string | null> {
    this.versions += 1;
    return this.answersVersion
      ? this.inner.printedVersion(executable, options)
      : new Promise<string | null>(() => undefined);
  }

  public listedModels(
    executable: string,
    options: ListedModelsOptions,
  ): Promise<ProbeAnswer> {
    return this.inner.listedModels(executable, options);
  }

  public printed(
    executable: string,
    request: PrintRequest,
  ): Promise<PrintAnswer> {
    return this.inner.printed(executable, request);
  }
}

describe("ClaudeCodeService", () => {
  let shell: FakeShellEnvironmentAdapter;
  let shellRead: PromiseWithResolvers<ShellReadResult>;

  beforeEach(() => {
    vi.useFakeTimers();
    shell = new FakeShellEnvironmentAdapter();
    shellRead = Promise.withResolvers<ShellReadResult>();
    shell.results.push(shellRead.promise);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function shellOf(mode: "read" | "skip"): ShellEnvironmentService {
    return new ShellEnvironmentService(
      shell,
      new CoreConfigService({ VERDIKT_SHELL_ENV: mode }),
      new LoggingService(new FakeLoggerAdapter()),
    );
  }

  function service(
    port: ClaudeCodePort,
    mode: "read" | "skip" = "read",
  ): ClaudeCodeService {
    return claudeCodeOf(port, { shellEnvironment: shellOf(mode) });
  }

  function keeping(
    port: ClaudeCodePort,
    kept: KeptModelList,
  ): ClaudeCodeService {
    return claudeCodeOf(port, {
      shellEnvironment: shellOf("skip"),
      store: new InMemoryClaudeModelListStoreAdapter(kept),
    });
  }

  it("finds an installation of the launch PATH without waiting for the shell", async () => {
    const found = service(new FakeClaudeCodeAdapter([IN_LAUNCH_PATH])).find();

    await expect(found).resolves.toEqual({
      path: "/usr/bin/claude",
      version: "2.4.1",
    });
  });

  it("looks again once the shell is read when the first search finds nothing", async () => {
    const found = service(new FakeClaudeCodeAdapter([IN_SHELL_PATH])).find();

    await vi.advanceTimersByTimeAsync(500);
    shellRead.resolve(SHELL_READ);

    await expect(found).resolves.toEqual({
      path: "/shell/bin/claude",
      version: "2.4.1",
    });
  });

  it("answers no installation at 2 s when the shell is slower than that", async () => {
    const found = service(new FakeClaudeCodeAdapter([IN_SHELL_PATH])).find();
    let answered = false;
    void found.then(() => {
      answered = true;
    });

    await vi.advanceTimersByTimeAsync(1999);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(found).resolves.toBeNull();
  });

  it("is not taken for missing as an agent while the shell is still read", async () => {
    const found = service(new FakeClaudeCodeAdapter([IN_SHELL_PATH]))
      .agent()
      .find();

    await vi.advanceTimersByTimeAsync(5000);
    shellRead.resolve(SHELL_READ);

    await expect(found).resolves.toEqual({
      path: "/shell/bin/claude",
      version: "2.4.1",
    });
  });

  it("answers the installation without a version at 2 s when claude --version never answers", async () => {
    const found = service(
      new CountingClaudeCode(
        new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]),
        false,
      ),
    ).find();

    await vi.advanceTimersByTimeAsync(2000);

    await expect(found).resolves.toEqual({
      path: "/usr/bin/claude",
      version: null,
    });
  });

  it("answers the installation without a version when what claude prints is not one", async () => {
    const found = service(
      new FakeClaudeCodeAdapter([{ ...IN_LAUNCH_PATH, prints: "Claude Code" }]),
    ).find();

    await expect(found).resolves.toEqual({
      path: "/usr/bin/claude",
      version: null,
    });
  });

  it("reads the version out of the first line claude prints", async () => {
    const found = service(
      new FakeClaudeCodeAdapter([
        { ...IN_LAUNCH_PATH, prints: "  2.1.322 (Claude Code)\n" },
      ]),
    ).find();

    await expect(found).resolves.toEqual({
      path: "/usr/bin/claude",
      version: "2.1.322",
    });
  });

  it("gives claude --version the time left, and tells it when that time is up", async () => {
    const asked: PrintedVersionOptions[] = [];
    const port: ClaudeCodePort = {
      ...NOT_PROBED,
      locate: () =>
        new Promise<string | null>((resolve) => {
          setTimeout(() => {
            resolve("/usr/bin/claude");
          }, 500);
        }),
      printedVersion: (_executable, options) => {
        asked.push(options);
        return new Promise<string | null>(() => undefined);
      },
    };
    const found = service(port, "skip").find();

    await vi.advanceTimersByTimeAsync(500);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.timeoutMs).toBe(1500);
    expect(asked[0]?.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1500);

    await expect(found).resolves.toEqual({
      path: "/usr/bin/claude",
      version: null,
    });
    expect(asked[0]?.signal.aborted).toBe(true);
  });

  it("answers no installation at 2 s when the search itself never ends", async () => {
    const port: ClaudeCodePort = {
      ...NOT_PROBED,
      locate: () => new Promise<string | null>(() => undefined),
      printedVersion: () => Promise.resolve(null),
    };
    const found = service(port, "skip").find();

    await vi.advanceTimersByTimeAsync(2000);

    await expect(found).resolves.toBeNull();
  });

  it("answers no installation at 2 s when the search after the shell read never ends", async () => {
    let searches = 0;
    const port: ClaudeCodePort = {
      ...NOT_PROBED,
      locate: () => {
        searches += 1;
        return searches === 1
          ? Promise.resolve(null)
          : new Promise<string | null>(() => undefined);
      },
      printedVersion: () => Promise.resolve(null),
    };
    const found = service(port).find();
    shellRead.resolve(SHELL_READ);

    await vi.advanceTimersByTimeAsync(2000);

    await expect(found).resolves.toBeNull();
    expect(searches).toBe(2);
  });

  it("runs claude --version once for a file that did not change", async () => {
    const port = new CountingClaudeCode(
      new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]),
    );
    const target = service(port, "skip");

    await target.find();

    await expect(target.find()).resolves.toEqual({
      path: "/usr/bin/claude",
      version: "2.4.1",
    });
    expect(port.versions).toBe(1);
  });

  it("runs claude --version again once the file was replaced", async () => {
    const fake = new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]);
    const port = new CountingClaudeCode(fake);
    const target = service(port, "skip");
    await target.find();

    fake.replace({ ...IN_LAUNCH_PATH, prints: "2.5.0 (Claude Code)" });

    await expect(target.find()).resolves.toEqual({
      path: "/usr/bin/claude",
      version: "2.5.0",
    });
    expect(port.versions).toBe(2);
  });

  it("asks again for a version claude --version did not give", async () => {
    const fake = new FakeClaudeCodeAdapter([
      { ...IN_LAUNCH_PATH, prints: null },
    ]);
    const port = new CountingClaudeCode(fake);
    const target = service(port, "skip");

    await target.find();
    await target.find();

    expect(port.versions).toBe(2);
  });

  it("searches once when the shell is not read", async () => {
    const port = new CountingClaudeCode(new FakeClaudeCodeAdapter([]));

    await expect(service(port, "skip").find()).resolves.toBeNull();
    expect(port.searches).toBe(1);
  });

  it("searches once when the shell read is over", async () => {
    const port = new CountingClaudeCode(new FakeClaudeCodeAdapter([]));
    const target = service(port);
    shellRead.resolve(SHELL_READ);
    await target.find();
    port.searches = 0;

    await expect(target.find()).resolves.toBeNull();
    expect(port.searches).toBe(1);
  });

  describe("models", () => {
    const LISTING = {
      defaultModel: "opus",
      own: null,
      models: [
        {
          value: "opus",
          displayName: "Opus 5.5",
          description: "Most capable",
          effortLevels: ["low", "medium", "high"],
          supportsFastMode: true,
          disabled: false,
          resolvedModel: null,
        },
        {
          value: "claude-opus-4-8",
          displayName: "Opus 4.8",
          description: null,
          effortLevels: [],
          supportsFastMode: false,
          disabled: false,
          resolvedModel: null,
        },
      ],
    } as const;
    const KEPT: KeptModelList = {
      readAt: new Date("2026-11-16T18:00:00.000Z"),
      claude: { path: "/usr/bin/claude", version: "2.1.325" },
      listing: LISTING,
    };

    it("answers the four aliases without looking for claude while nothing is kept", async () => {
      const port = new CountingClaudeCode(
        new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]),
      );

      const answer = await service(port, "skip").models({ fresh: false });

      expect(answer.complete).toBe(false);
      expect(valuesOf(answer.models)).toEqual([
        "fable",
        "opus",
        "sonnet",
        "haiku",
      ]);
      expect(port.searches).toBe(0);
    });

    it("answers the kept list, merged, without looking for claude or probing it", async () => {
      const fake = new FakeClaudeCodeAdapter([IN_LAUNCH_PATH], LISTING);
      const port = new CountingClaudeCode(fake);

      const answer = await keeping(port, KEPT).models({ fresh: false });

      expect(answer.complete).toBe(true);
      expect(valuesOf(answer.models)).toEqual([
        "fable",
        "opus",
        "sonnet",
        "haiku",
        "claude-opus-4-8",
      ]);
      expect(port.searches).toBe(0);
      expect(fake.probed).toEqual([]);
    });

    it("probes the claude it finds when asked for a fresh list", async () => {
      const fake = new FakeClaudeCodeAdapter([IN_LAUNCH_PATH], LISTING);

      const answer = await service(fake, "skip").models({ fresh: true });

      expect(fake.probed).toEqual(["/usr/bin/claude"]);
      expect(answer.complete).toBe(true);
      expect(answer.models.find((model) => model.isDefault)?.value).toBe(
        "opus",
      );
    });

    it.each([
      { name: "no claude", files: [] },
      {
        name: "a claude with no version",
        files: [{ ...IN_LAUNCH_PATH, prints: "?" }],
      },
    ])(
      "answers the kept list with $name, and probes nothing",
      async ({ files }) => {
        const fake = new FakeClaudeCodeAdapter(files, LISTING);

        const answer = await keeping(fake, KEPT).models({ fresh: true });

        expect(fake.probed).toEqual([]);
        expect(answer.complete).toBe(true);
        expect(valuesOf(answer.models)).toContain("claude-opus-4-8");
      },
    );

    it("hands out a list a caller cannot change for the next one", async () => {
      const target = service(new FakeClaudeCodeAdapter([]), "skip");
      const first = await target.models({ fresh: false });
      first.models[0]!.displayName = "Changed";

      const second = await target.models({ fresh: false });

      expect(second.models[0]?.displayName).toBe("Fable");
    });
  });

  describe("accepted", () => {
    it("starts the installation it finds, by its path and with its version", async () => {
      await expect(
        service(printing("2.4.1 (Claude Code)")).accepted({
          model: "opus",
          effort: "high",
          fastMode: false,
        }),
      ).resolves.toEqual({
        command: "/usr/bin/claude",
        version: "2.4.1",
        effort: "high",
        fastMode: false,
        theme: null,
        hookEvents: ["UserPromptExpansion", "PostModelSwitch"],
      });
    });

    it.each([
      { prints: null, hookEvents: [] },
      { prints: "not a version", hookEvents: [] },
      { prints: "2.1.115 (Claude Code)", hookEvents: [] },
      { prints: "2.1.116 (Claude Code)", hookEvents: ["UserPromptExpansion"] },
      { prints: "2.1.250 (Claude Code)", hookEvents: ["UserPromptExpansion"] },
      {
        prints: "2.1.251 (Claude Code)",
        hookEvents: ["UserPromptExpansion", "PostModelSwitch"],
      },
    ])(
      "declares with version $prints the versioned hooks $hookEvents",
      async ({ prints, hookEvents }) => {
        await expect(
          service(printing(prints)).accepted({
            model: "opus",
            effort: "high",
            fastMode: false,
          }),
        ).resolves.toHaveProperty("hookEvents", hookEvents);
      },
    );

    it.each([
      { prints: null, effort: "max", accepted: "max" },
      { prints: "2.1.37 (Claude Code)", effort: "high", accepted: null },
      { prints: "2.1.38 (Claude Code)", effort: "high", accepted: "high" },
      { prints: "2.1.71 (Claude Code)", effort: "max", accepted: "high" },
      { prints: "2.1.72 (Claude Code)", effort: "max", accepted: "max" },
      { prints: "2.1.110 (Claude Code)", effort: "xhigh", accepted: "high" },
      { prints: "2.1.110 (Claude Code)", effort: "max", accepted: "max" },
      { prints: "2.1.111 (Claude Code)", effort: "xhigh", accepted: "xhigh" },
      { prints: "2.4.1 (Claude Code)", effort: "low", accepted: "low" },
      {
        prints: "2.4.1-beta.2 (Claude Code)",
        effort: "xhigh",
        accepted: "xhigh",
      },
    ] as const)(
      "accepts with version $prints the effort $effort as $accepted",
      async ({ prints, effort, accepted }) => {
        await expect(
          service(printing(prints)).accepted({
            model: "opus",
            effort,
            fastMode: false,
          }),
        ).resolves.toHaveProperty("effort", accepted);
      },
    );

    it("accepts no effort for an alias that has none", async () => {
      await expect(
        service(printing("2.4.1 (Claude Code)")).accepted({
          model: "haiku",
          effort: "high",
          fastMode: false,
        }),
      ).resolves.toHaveProperty("effort", null);
    });

    it("accepts the fast mode only on an alias that supports it", async () => {
      const claude = service(printing("2.4.1 (Claude Code)"));

      await expect(
        claude.accepted({ model: "opus", effort: "high", fastMode: true }),
      ).resolves.toHaveProperty("fastMode", true);
      await expect(
        claude.accepted({ model: "sonnet", effort: "high", fastMode: true }),
      ).resolves.toHaveProperty("fastMode", false);
      await expect(
        claude.accepted({ model: "opus", effort: "high", fastMode: false }),
      ).resolves.toHaveProperty("fastMode", false);
    });

    it("accepts a model outside the aliases as it is, with every effort and no fast mode", async () => {
      await expect(
        service(printing("2.4.1 (Claude Code)")).accepted({
          model: "claude-opus-4-5[1m]",
          effort: "max",
          fastMode: true,
        }),
      ).resolves.toEqual({
        command: "/usr/bin/claude",
        version: "2.4.1",
        effort: "max",
        fastMode: false,
        theme: null,
        hookEvents: ["UserPromptExpansion", "PostModelSwitch"],
      });
    });

    it("takes the fast mode of the alias for its [1m] form", async () => {
      await expect(
        service(printing("2.4.1 (Claude Code)")).accepted({
          model: "opus[1m]",
          effort: "high",
          fastMode: true,
        }),
      ).resolves.toHaveProperty("fastMode", true);
    });

    describe("after Claude Code gave a list", () => {
      const ROWS = [
        {
          value: "opus",
          displayName: "Opus 5.5",
          description: null,
          effortLevels: ["low", "medium", "high"],
          supportsFastMode: true,
          disabled: false,
          resolvedModel: null,
        },
        {
          value: "claude-sonnet-4-6",
          displayName: "Sonnet 4.6",
          description: null,
          effortLevels: ["medium", "high"],
          supportsFastMode: false,
          disabled: false,
          resolvedModel: null,
        },
        {
          value: "claude-haiku-4-5",
          displayName: "Haiku 4.5",
          description: null,
          effortLevels: [],
          supportsFastMode: false,
          disabled: true,
          resolvedModel: null,
        },
      ] as const;
      function kept(
        version: string,
        own: OwnSettings | null = null,
      ): KeptModelList {
        return {
          readAt: new Date("2026-11-16T18:00:00.000Z"),
          claude: { path: "/usr/bin/claude", version },
          listing: { models: ROWS, defaultModel: null, own },
        };
      }

      it.each([
        { theme: null, accepted: "auto" },
        { theme: "dark", accepted: "auto" },
        { theme: "light", accepted: "auto" },
        { theme: "auto", accepted: null },
        { theme: "custom:mine", accepted: null },
        { theme: "dark-daltonized", accepted: null },
        { theme: "light-ansi", accepted: null },
      ])(
        "accepts the theme $accepted over the user's own $theme",
        async ({ theme, accepted }) => {
          const claude = keeping(
            printing("2.4.1 (Claude Code)"),
            kept("2.4.1", { theme, hooksOff: false }),
          );

          await expect(
            claude.accepted({ model: "opus", effort: "high", fastMode: false }),
          ).resolves.toHaveProperty("theme", accepted);
        },
      );

      it("accepts no theme while it knows nothing of the user's own settings", async () => {
        await expect(
          listing().claude.accepted({
            model: "opus",
            effort: "high",
            fastMode: false,
          }),
        ).resolves.toHaveProperty("theme", null);
      });

      it.each([
        { own: { theme: null, hooksOff: true }, hooksOff: true },
        { own: { theme: null, hooksOff: false }, hooksOff: false },
        { own: null, hooksOff: false },
      ])("says the hooks are off: $hooksOff", async ({ own, hooksOff }) => {
        const claude = keeping(
          printing("2.4.1 (Claude Code)"),
          kept("2.4.1", own),
        );

        await expect(claude.models({ fresh: false })).resolves.toHaveProperty(
          "hooksOff",
          hooksOff,
        );
      });

      function listing(
        prints = "2.4.1 (Claude Code)",
        listedBy = "2.4.1",
      ): {
        fake: FakeClaudeCodeAdapter;
        claude: ClaudeCodeService;
      } {
        const fake = printing(prints);
        return { fake, claude: keeping(fake, kept(listedBy)) };
      }

      it.each(["claude-opus-4-1", "claude-haiku-4-5"])(
        "refuses %s, a model the last list does not offer, and probes nothing",
        async (model) => {
          const { fake, claude } = listing();

          const refused = claude.accepted({
            model,
            effort: "high",
            fastMode: false,
          });

          await expect(refused).rejects.toMatchObject({
            code: "AGENT.MODEL_NOT_LISTED",
            metadata: { model },
          });
          expect(fake.probed).toEqual([]);
        },
      );

      it.each([
        { model: "opus", effort: "max", accepted: "high" },
        { model: "claude-sonnet-4-6", effort: "low", accepted: "medium" },
        { model: "claude-sonnet-4-6[1m]", effort: "xhigh", accepted: "high" },
        { model: "fable", effort: "max", accepted: "max" },
      ] as const)(
        "accepts $model with the effort $effort as $accepted",
        async ({ model, effort, accepted }) => {
          await expect(
            listing().claude.accepted({ model, effort, fastMode: false }),
          ).resolves.toHaveProperty("effort", accepted);
        },
      );

      it("takes the levels of a row Claude Code lists as they are, without bounding them by the version found", async () => {
        await expect(
          listing("2.1.37 (Claude Code)").claude.accepted({
            model: "opus",
            effort: "high",
            fastMode: false,
          }),
        ).resolves.toHaveProperty("effort", "high");
      });

      it("bounds an alias Claude Code does not list by the version that gave the list, not by the one found", async () => {
        await expect(
          listing("2.4.1 (Claude Code)", "2.1.110").claude.accepted({
            model: "fable",
            effort: "xhigh",
            fastMode: false,
          }),
        ).resolves.toHaveProperty("effort", "high");
        await expect(
          listing("2.1.110 (Claude Code)", "2.4.1").claude.accepted({
            model: "fable",
            effort: "xhigh",
            fastMode: false,
          }),
        ).resolves.toHaveProperty("effort", "xhigh");
      });

      it("keeps the effort of a row Claude Code lists when the version is unknown", async () => {
        await expect(
          listing("Claude Code").claude.accepted({
            model: "opus",
            effort: "high",
            fastMode: false,
          }),
        ).resolves.toHaveProperty("effort", "high");
      });

      it("takes the fast mode from the model's row", async () => {
        const { claude } = listing();

        await expect(
          claude.accepted({
            model: "opus[1m]",
            effort: "high",
            fastMode: true,
          }),
        ).resolves.toHaveProperty("fastMode", true);
        await expect(
          claude.accepted({
            model: "claude-sonnet-4-6",
            effort: "high",
            fastMode: true,
          }),
        ).resolves.toHaveProperty("fastMode", false);
      });
    });

    it("keeps the effort asked when Claude Code gave no list and the version is unknown", async () => {
      await expect(
        service(printing("Claude Code")).accepted({
          model: "opus",
          effort: "xhigh",
          fastMode: false,
        }),
      ).resolves.toHaveProperty("effort", "xhigh");
    });

    it("keeps the effort asked when claude --version never answers", async () => {
      const accepted = service(
        new CountingClaudeCode(
          new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]),
          false,
        ),
      ).accepted({ model: "opus", effort: "high", fastMode: false });

      await vi.advanceTimersByTimeAsync(2000);

      await expect(accepted).resolves.toHaveProperty("effort", "high");
    });

    it("accepts no theme and reports no hooks off while Claude Code gave no list", async () => {
      const claude = service(printing("2.4.1 (Claude Code)"));

      await expect(
        claude.accepted({ model: "opus", effort: "high", fastMode: false }),
      ).resolves.toHaveProperty("theme", null);
      await expect(claude.models({ fresh: false })).resolves.toHaveProperty(
        "hooksOff",
        false,
      );
    });

    it("refuses no model while Claude Code gave no list, a full id included", async () => {
      const fake = printing("2.4.1 (Claude Code)");

      await expect(
        service(fake).accepted({
          model: "claude-opus-4-1",
          effort: "high",
          fastMode: false,
        }),
      ).resolves.toHaveProperty("command", "/usr/bin/claude");
      expect(fake.probed).toEqual([]);
    });

    it("refuses when no claude is found", async () => {
      shellRead.resolve({ ok: true, env: {} });

      await expect(
        service(new FakeClaudeCodeAdapter([])).accepted({
          model: "opus",
          effort: "high",
          fastMode: false,
        }),
      ).rejects.toBeInstanceOf(ClaudeCodeMissingException);
    });
  });
});

function skipping(port: ClaudeCodePort): ClaudeCodeService {
  return claudeCodeOf(port, {
    shellEnvironment: new ShellEnvironmentService(
      new FakeShellEnvironmentAdapter(),
      new CoreConfigService({ VERDIKT_SHELL_ENV: "skip" }),
      new LoggingService(new FakeLoggerAdapter()),
    ),
  });
}

describe("ClaudeCodeService.print", () => {
  const REQUEST: PrintRequest = {
    model: "haiku",
    system: "Write a title.",
    answerLanguage: "the language of the prompt",
    prompt: "Fix the login page",
    timeoutMs: 30_000,
    queue: "title",
    maxBytes: 4096,
    env: {},
    isolated: false,
    signal: null,
  };

  it("asks the installation it finds and answers what it printed", async () => {
    const port = new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]);
    port.answerPrints({ kind: "answered", text: "Login fix" });

    await expect(skipping(port).print(REQUEST)).resolves.toBe("Login fix");
    expect(port.asked).toEqual([REQUEST]);
  });

  it("answers nothing and asks nothing when no claude is found", async () => {
    const port = new FakeClaudeCodeAdapter([]);
    port.answerPrints({ kind: "answered", text: "Login fix" });

    await expect(skipping(port).print(REQUEST)).resolves.toBeNull();
    expect(port.asked).toEqual([]);
  });

  it("is not held by a probe of the same installation still running", async () => {
    const fake = new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]);
    fake.answerPrints({ kind: "answered", text: "Login fix" });
    const port: ClaudeCodePort = {
      locate: (searchPath) => fake.locate(searchPath),
      stamp: (executable) => fake.stamp(executable),
      printedVersion: (executable, options) =>
        fake.printedVersion(executable, options),
      listedModels: () => new Promise<ProbeAnswer>(() => undefined),
      printed: (executable, request) => fake.printed(executable, request),
    };
    const target = skipping(port);
    void target.models({ fresh: true });

    await expect(target.print(REQUEST)).resolves.toBe("Login fix");
  });
});

describe("ClaudeCodeService over the process module", () => {
  it("starts no claude --version once its time is up while the shell is still read", async () => {
    const shellRead = Promise.withResolvers<ShellReadResult>();
    const bed = await bootProcessService({
      saved: null,
      prepare: () => undefined,
      shellReads: [shellRead.promise],
    });
    const disk = new FakeClaudeCodeAdapter([IN_LAUNCH_PATH]);
    const node = new NodeClaudeCodeAdapter(bed.service, bed.logger);
    const port: ClaudeCodePort = {
      ...NOT_PROBED,
      locate: () => disk.locate("/usr/bin"),
      printedVersion: (executable, options) =>
        node.printedVersion(executable, options),
    };
    const target = claudeCodeOf(port, {
      shellEnvironment: bed.module.get(ShellEnvironmentService),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const found = target.find();
      await vi.advanceTimersByTimeAsync(2000);

      await expect(found).resolves.toEqual({
        path: "/usr/bin/claude",
        version: null,
      });
    } finally {
      vi.useRealTimers();
    }
    shellRead.resolve(SHELL_READ);
    await bed.module.get(ShellEnvironmentService).whenUsable();
    await new Promise((resolve) => setImmediate(resolve));

    expect(bed.port.spawned).toEqual([]);
    await bed.service.stopAll();
    await bed.module.close();
  });
});
