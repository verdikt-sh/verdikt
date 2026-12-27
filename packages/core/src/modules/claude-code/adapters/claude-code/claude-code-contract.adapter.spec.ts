import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  ClaudeCodePort,
  PrintedVersionOptions,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import type {
  PrintAnswer,
  ProbeAnswer,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import { PROBE_REQUEST_IDS } from "@repo/core/modules/claude-code/adapters/claude-code/claude-control.constants";
import {
  FakeClaudeCodeAdapter,
  type FakeClaudeCodeFile,
} from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { NodeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/node-claude-code.adapter";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

type Disk = {
  folders: readonly string[];
  files: readonly FakeClaudeCodeFile[];
  probe?: Probe;
  print?: Print;
};

type Print = {
  script: string;
  answer: PrintAnswer;
};

type Probe = {
  script: string;
  answer: ProbeAnswer;
};

const OPUS_ROW = {
  value: "opus",
  displayName: "Opus",
  description: "Most capable",
  supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
  supportsFastMode: true,
};

const OPUS: ProbeAnswer = {
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: "Most capable",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      supportsFastMode: true,
      disabled: false,
      resolvedModel: null,
    },
  ],
  defaultModel: "opus",
  own: null,
};

function success(requestId: string, response: unknown): string {
  return JSON.stringify({
    type: "control_response",
    response: { subtype: "success", request_id: requestId, response },
  });
}

function failure(requestId: string, error: string): string {
  return JSON.stringify({
    type: "control_response",
    response: { subtype: "error", request_id: requestId, error },
  });
}

function answering(
  replies: Record<string, string | readonly string[]>,
): string {
  const cases = Object.entries(replies)
    .map(([subtype, reply]) => {
      const lines = (typeof reply === "string" ? [reply] : reply)
        .map((line) => `'${line}'`)
        .join(" ");
      return `    *'"subtype":"${subtype}"'*) printf '%s\\n' ${lines} ;;`;
    })
    .join("\n");
  return [
    "#!/bin/sh",
    "while IFS= read -r line; do",
    '  case "$line" in',
    cases,
    "  esac",
    "done",
    "",
  ].join("\n");
}

const INITIALIZED = success(PROBE_REQUEST_IDS.initialize, { models: [] });
const LISTED = success(PROBE_REQUEST_IDS.listModels, {
  models: [
    OPUS_ROW,
    { value: "default", displayName: "Default", resolvedModel: "opus" },
  ],
});

type Created = {
  claudeCode: ClaudeCodePort;
  folder: (name: string) => string;
  replace: (file: FakeClaudeCodeFile) => Promise<void>;
  close: () => Promise<void>;
};

function script(file: FakeClaudeCodeFile): string {
  if (file.prints === null) {
    return "#!/bin/sh\nexit 3\n";
  }
  return `#!/bin/sh\necho '${file.prints}'\n`;
}

function scriptOf(disk: Disk, file: FakeClaudeCodeFile): string {
  return disk.probe?.script ?? disk.print?.script ?? script(file);
}

async function onDisk(disk: Disk): Promise<Created> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-claude-code-"));
  const bed = await bootRealProcessService();
  const folder = (name: string): string => join(root, name);
  await Promise.all(
    disk.folders.map((name) => mkdir(folder(name), { recursive: true })),
  );
  await Promise.all(
    disk.files.map(async (file) => {
      const path = folder(file.path);
      await writeFile(path, scriptOf(disk, file));
      await chmod(path, file.executable ? 0o755 : 0o644);
    }),
  );
  return {
    claudeCode: new NodeClaudeCodeAdapter(bed.service, bed.logger),
    folder,
    replace: async (file) => {
      const next = `${folder(file.path)}.next`;
      await writeFile(next, `${script(file)}# replaced\n`, { mode: 0o755 });
      await rename(next, folder(file.path));
    },
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function inMemoryFolder(name: string): string {
  return join("/fake", name);
}

function inMemory(disk: Disk): Promise<Created> {
  const folder = inMemoryFolder;
  const claudeCode = new FakeClaudeCodeAdapter(
    disk.files.map((file) => ({ ...file, path: folder(file.path) })),
    disk.probe?.answer,
  );
  claudeCode.answerPrints(disk.print?.answer ?? null);
  return Promise.resolve({
    claudeCode,
    folder,
    replace: (file) => {
      claudeCode.replace({ ...file, path: folder(file.path) });
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

function waiting(): PrintedVersionOptions {
  return { signal: new AbortController().signal, timeoutMs: 2000 };
}

const ADAPTERS = [
  { name: "NodeClaudeCodeAdapter", create: onDisk },
  { name: "FakeClaudeCodeAdapter", create: inMemory },
];

describe.each(ADAPTERS)(
  "$name keeps the Claude Code port's contract",
  ({ create }) => {
    const opened: Created[] = [];

    async function open(disk: Disk): Promise<Created> {
      const created = await create(disk);
      opened.push(created);
      return created;
    }

    afterEach(async () => {
      await Promise.all(opened.splice(0).map((created) => created.close()));
    });

    it("gives a file the same stamp until another file takes its place", async () => {
      const file = {
        path: "bin/claude",
        executable: true,
        prints: "2.4.1 (Claude Code)",
      };
      const { claudeCode, folder, replace } = await open({
        folders: ["bin"],
        files: [file],
      });
      const first = await claudeCode.stamp(folder("bin/claude"));

      expect(first).not.toBeNull();
      await expect(claudeCode.stamp(folder("bin/claude"))).resolves.toBe(first);

      await replace({ ...file, prints: "2.5.0 (Claude Code)" });

      const second = await claudeCode.stamp(folder("bin/claude"));
      expect(second).not.toBeNull();
      expect(second).not.toBe(first);
    });

    it("gives no stamp to a file that is not there", async () => {
      const { claudeCode, folder } = await open({
        folders: ["bin"],
        files: [],
      });

      await expect(claudeCode.stamp(folder("bin/claude"))).resolves.toBeNull();
    });

    it("finds claude in the first folder of the search path that has it", async () => {
      const { claudeCode, folder } = await open({
        folders: ["empty", "first", "second"],
        files: [
          {
            path: "first/claude",
            executable: true,
            prints: "2.4.1 (Claude Code)",
          },
          {
            path: "second/claude",
            executable: true,
            prints: "1.0.0 (Claude Code)",
          },
        ],
      });

      await expect(
        claudeCode.locate(
          [folder("empty"), folder("first"), folder("second")].join(":"),
        ),
      ).resolves.toBe(folder("first/claude"));
    });

    it("answers null when no folder of the search path has claude", async () => {
      const { claudeCode, folder } = await open({
        folders: ["empty", "other"],
        files: [],
      });

      await expect(
        claudeCode.locate(
          [folder("empty"), folder("missing"), folder("other")].join(":"),
        ),
      ).resolves.toBeNull();
    });

    it("passes over a claude file that cannot be run", async () => {
      const { claudeCode, folder } = await open({
        folders: ["plain", "runnable"],
        files: [
          {
            path: "plain/claude",
            executable: false,
            prints: "9.9.9 (Claude Code)",
          },
          {
            path: "runnable/claude",
            executable: true,
            prints: "2.4.1 (Claude Code)",
          },
        ],
      });

      await expect(
        claudeCode.locate([folder("plain"), folder("runnable")].join(":")),
      ).resolves.toBe(folder("runnable/claude"));
    });

    it("answers what claude --version prints", async () => {
      const { claudeCode, folder } = await open({
        folders: ["bin"],
        files: [
          {
            path: "bin/claude",
            executable: true,
            prints: "2.4.1 (Claude Code)",
          },
        ],
      });

      await expect(
        claudeCode.printedVersion(folder("bin/claude"), waiting()),
      ).resolves.toBe("2.4.1 (Claude Code)");
    });

    it("answers nothing printed when claude --version fails", async () => {
      const { claudeCode, folder } = await open({
        folders: ["bin"],
        files: [{ path: "bin/claude", executable: true, prints: null }],
      });

      await expect(
        claudeCode.printedVersion(folder("bin/claude"), waiting()),
      ).resolves.toBeNull();
    });

    it("answers nothing printed for a file that is not there", async () => {
      const { claudeCode, folder } = await open({ folders: [], files: [] });

      await expect(
        claudeCode.printedVersion(folder("bin/claude"), waiting()),
      ).resolves.toBeNull();
    });

    it("runs nothing once the caller stopped waiting", async () => {
      const { claudeCode, folder } = await open({
        folders: ["bin"],
        files: [
          {
            path: "bin/claude",
            executable: true,
            prints: "2.4.1 (Claude Code)",
          },
        ],
      });
      const caller = new AbortController();
      caller.abort();

      await expect(
        claudeCode.printedVersion(folder("bin/claude"), {
          signal: caller.signal,
          timeoutMs: 2000,
        }),
      ).resolves.toBeNull();
    });

    async function probed(probe: Probe): Promise<ProbeAnswer> {
      const { claudeCode, folder } = await open({
        folders: ["bin"],
        files: [{ path: "bin/claude", executable: true, prints: null }],
        probe,
      });
      return claudeCode.listedModels(folder("bin/claude"), {
        timeoutMs: 5000,
      });
    }

    it("reads the model list with the model the settings apply", async () => {
      await expect(
        probed({
          script: answering({
            initialize: INITIALIZED,
            list_models: LISTED,
            get_settings: success(PROBE_REQUEST_IDS.getSettings, {
              applied: { model: "opus" },
            }),
          }),
          answer: OPUS,
        }),
      ).resolves.toEqual(OPUS);
    });

    it("does not take a reply to a request it did not send as an answer", async () => {
      await expect(
        probed({
          script: answering({
            initialize: INITIALIZED,
            list_models: [
              success("someone-else", {
                models: [{ value: "haiku", displayName: "Haiku" }],
              }),
              failure("someone-else", "Unsupported control request subtype"),
              LISTED,
            ],
            get_settings: success(PROBE_REQUEST_IDS.getSettings, {
              applied: { model: "opus" },
            }),
          }),
          answer: OPUS,
        }),
      ).resolves.toEqual(OPUS);
    });

    it("reads the model list when get_settings fails, with the default row's model", async () => {
      await expect(
        probed({
          script: answering({
            initialize: INITIALIZED,
            list_models: LISTED,
            get_settings: failure(
              PROBE_REQUEST_IDS.getSettings,
              "get_settings is not available on this connection",
            ),
          }),
          answer: OPUS,
        }),
      ).resolves.toEqual(OPUS);
    });

    it("reads the model list when claude exits without answering get_settings", async () => {
      const answer: ProbeAnswer = {
        models: OPUS.models,
        defaultModel: null,
        own: null,
      };

      await expect(
        probed({
          script: [
            "#!/bin/sh",
            `printf '%s\\n' '${success(PROBE_REQUEST_IDS.listModels, { models: [OPUS_ROW] })}'`,
            "",
          ].join("\n"),
          answer,
        }),
      ).resolves.toEqual(answer);
    });

    it("answers unsupported when claude refuses list_models", async () => {
      await expect(
        probed({
          script: answering({
            initialize: INITIALIZED,
            list_models: failure(
              PROBE_REQUEST_IDS.listModels,
              "Unsupported control request subtype: list_models",
            ),
            get_settings: failure(
              PROBE_REQUEST_IDS.getSettings,
              "Unsupported control request subtype: get_settings",
            ),
          }),
          answer: "unsupported",
        }),
      ).resolves.toBe("unsupported");
    });

    it("answers nothing when claude exits before any answer", async () => {
      await expect(
        probed({ script: "#!/bin/sh\nexit 1\n", answer: null }),
      ).resolves.toBeNull();
    });

    it("answers nothing for a claude that is not there", async () => {
      const { claudeCode, folder } = await open({
        folders: [],
        files: [],
        probe: { script: "", answer: OPUS },
      });

      await expect(
        claudeCode.listedModels(folder("bin/claude"), { timeoutMs: 5000 }),
      ).resolves.toBeNull();
    });

    async function printed(print: Print): Promise<PrintAnswer> {
      const { claudeCode, folder } = await open({
        folders: ["bin"],
        files: [{ path: "bin/claude", executable: true, prints: null }],
        print,
      });
      return claudeCode.printed(folder("bin/claude"), {
        model: "haiku",
        system: "Write a title.",
        answerLanguage: "the language of the prompt",
        prompt: "Fix the login page",
        timeoutMs: 5000,
        queue: "title",
        maxBytes: 4096,
        env: {},
        isolated: false,
        signal: null,
      });
    }

    it("answers what a print wrote, without its blanks around", async () => {
      await expect(
        printed({
          script: "#!/bin/sh\nprintf '  Login fix  \\n'\n",
          answer: { kind: "answered", text: "Login fix" },
        }),
      ).resolves.toEqual({ kind: "answered", text: "Login fix" });
    });

    it("answers unsupported when claude refuses a flag of the print", async () => {
      await expect(
        printed({
          script:
            "#!/bin/sh\necho \"error: unknown option '--tools'\" >&2\nexit 1\n",
          answer: { kind: "unsupported" },
        }),
      ).resolves.toEqual({ kind: "unsupported" });
    });

    it("answers nothing when a print fails", async () => {
      await expect(
        printed({ script: "#!/bin/sh\nexit 1\n", answer: null }),
      ).resolves.toBeNull();
    });

    it("answers nothing for a print of a claude that is not there", async () => {
      const { claudeCode, folder } = await open({
        folders: [],
        files: [],
        print: { script: "", answer: { kind: "answered", text: "Login" } },
      });

      await expect(
        claudeCode.printed(folder("bin/claude"), {
          model: "haiku",
          system: "Write a title.",
          answerLanguage: "the language of the prompt",
          prompt: "Fix the login page",
          timeoutMs: 5000,
          queue: "title",
          maxBytes: 4096,
          env: {},
          isolated: false,
          signal: null,
        }),
      ).resolves.toBeNull();
    });
  },
);
