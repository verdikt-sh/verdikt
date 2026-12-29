import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { ABSENT_FOLDER_RETRY_MS } from "@repo/core/modules/file-watcher/file-watcher.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import type { OfferedTool } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootTools,
  IN_MEMORY_TOOLS_HOME,
  PERSONAL_TOOLS,
  PROJECT_TOOLS,
  TOOL_BED_ROOT,
  type ToolBed,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SEARCH = "# Search videos.\n# secrets: [VIDEO_KEY]\nimport json\n";
const WAIT = { timeout: 1000, interval: 5 };

function sameAnywhere(tool: OfferedTool) {
  const { content, helpers } = tool.read;
  return { ...tool, at: null, read: { content, helpers } };
}

describe("ToolService", () => {
  let bed: ToolBed;
  let stop: AbortController;

  beforeEach(async () => {
    bed = await bootTools();
    stop = new AbortController();
  });

  afterEach(async () => {
    stop.abort();
    await bed.module.close();
    vi.useRealTimers();
  });

  function project(path: string, content = "print(1)\n"): void {
    bed.toolDisk.put(`${PROJECT_TOOLS}/${path}`, content);
  }

  function personal(path: string, content = "print(1)\n"): void {
    bed.toolDisk.put(`${PERSONAL_TOOLS}/${path}`, content);
  }

  async function listed() {
    const { groups, personal: mine } = await bed.tools.groups();
    return [...groups.flatMap(({ tools }) => tools), ...mine];
  }

  async function names(): Promise<string[]> {
    return (await listed()).map(({ name }) => name);
  }

  async function opened(name: string) {
    const tool = await bed.tools.get({ repoId: bed.repoId, name });
    if (tool === null) {
      throw new Error(`no tool named ${name}`);
    }
    return tool;
  }

  async function approve(name: string): Promise<void> {
    const { approval } = await opened(name);
    await bed.module.get(TrustService, { strict: false }).approve({
      root: TOOL_BED_ROOT,
      script: `tool:${name}`,
      content: approval.content,
      fingerprint: approval.fingerprint,
    });
  }

  function watch() {
    return bed.tools.watchCatalog({ signal: stop.signal });
  }

  async function watched(folder: string): Promise<void> {
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain(folder);
    }, WAIT);
  }

  it("asks again when a folder of packages comes beside or above a tool, not when it changes", async () => {
    project("videos/search.ts", "run();\n");
    await approve("videos/search");
    project("clients/node_modules/a/index.js");
    expect((await opened("videos/search")).trust).toBe("trusted");

    project("node_modules/a/index.js");
    const changed = await opened("videos/search");
    expect(changed).toMatchObject({ trust: "changed", helpers: [] });
    expect(changed.approval.content).toContain("--- node_modules\n");
    expect(changed.approval.diff).not.toBeNull();

    await approve("videos/search");
    project("node_modules/b/index.js");
    expect((await opened("videos/search")).trust).toBe("trusted");
    await expect(names()).resolves.toEqual(["videos/search"]);
  });

  it("asks again when a file beside a tool that it names changes, not when another one does", async () => {
    project("videos/search.py", "import json\nfrom common import run\n");
    project("videos/common.py", "import deep\n");
    project("videos/deep.py");
    project("videos/stats.py");
    await approve("videos/search");

    project("videos/stats.py", "print(2)\n");
    project("videos/README.md", "# json\n");
    expect((await opened("videos/search")).trust).toBe("trusted");

    project("videos/deep.py", "print(2)\n");
    expect(await opened("videos/search")).toMatchObject({
      trust: "changed",
      helpers: ["videos/common.py", "videos/deep.py"],
      approval: { holdsMore: true, loadsOutside: false },
    });
    await approve("videos/search");

    project("videos/json.py");
    expect((await opened("videos/search")).trust).toBe("changed");
  });

  it.each([
    [
      "is too big to show",
      (at: string) => {
        bed.toolDisk.put(at, `${"a".repeat(300_000)}b`);
      },
    ],
    [
      "leads out of the tools",
      (at: string) => {
        bed.toolDisk.linkOutside(at);
      },
    ],
  ])(
    "asks again when a file beside a tool that it names %s, and does not list it as a tool",
    async (_name, change) => {
      project("videos/search.py", "import json\n");
      bed.toolDisk.put(`${PROJECT_TOOLS}/videos/json.py`, "a".repeat(300_001));
      await approve("videos/search");

      change(`${PROJECT_TOOLS}/videos/json.py`);

      const { trust, approval } = await opened("videos/search");
      expect(trust).toBe("changed");
      expect(approval.content).toContain("--- videos/json.py\n--- not shown: ");
      await expect(names()).resolves.toEqual(["videos/search"]);
    },
  );

  it("asks again when the file of a tool takes another extension, which runs it with another program", async () => {
    project("say.sh", "print(1)\n");
    await approve("say");
    bed.toolDisk.delete(`${PROJECT_TOOLS}/say.sh`);
    project("say.py", "print(1)\n");

    expect(await opened("say")).toMatchObject({
      trust: "changed",
      approval: { content: "--- say.py\nprint(1)\n" },
    });
  });

  async function openWatch() {
    const changes = watch();
    await expect(changes.next()).resolves.toEqual({ done: false, value: {} });
    return changes;
  }

  describe("the list", () => {
    it("shows what the header of a tool says, where its file is and what runs it", async () => {
      project("videos/search.py", SEARCH);
      project("videos/_api.py");

      await expect(listed()).resolves.toEqual([
        {
          name: "videos/search",
          level: "project",
          repoName: "platform",
          file: ".verdikt/tools/videos/search.py",
          script: "videos/search.py",
          language: "py",
          runsWith: "python3",
          description: "Search videos.",
          inputs: [],
          outputs: [],
          secrets: ["VIDEO_KEY"],
          confirm: "none",
          timeoutMs: 600_000,
          notifier: false,
          trust: "new",
          helpers: ["videos/_api.py"],
          problem: null,
          hidesPersonal: false,
          hiddenIn: [],
        },
      ]);
    });

    it("gives a group per connected repo by name, even without a tool, then the personal tools once", async () => {
      const billing = await bed.addRepo({
        root: "/code/billing",
        userName: "Ada",
      });
      const empty = await bed.addRepo({ root: "/code/empty", userName: "Ada" });
      project("deploy.sh");
      project("notes.sh");
      bed.toolDisk.put("/code/billing/.verdikt/tools/deploy.py", "");
      personal("deploy.sh");
      personal("mine.sh");
      const scan = vi.spyOn(bed.toolDisk, "scan");

      const { groups, personal: mine } = await bed.tools.groups();

      expect(
        groups.map(({ repoId, repoName, tools }) => ({
          repoId,
          repoName,
          tools: tools.map(({ name, hidesPersonal, hiddenIn }) => ({
            name,
            hidesPersonal,
            hiddenIn,
          })),
        })),
      ).toEqual([
        {
          repoId: billing.id,
          repoName: "billing",
          tools: [{ name: "deploy", hidesPersonal: true, hiddenIn: [] }],
        },
        { repoId: empty.id, repoName: "empty", tools: [] },
        {
          repoId: bed.repoId,
          repoName: "platform",
          tools: [
            { name: "deploy", hidesPersonal: true, hiddenIn: [] },
            { name: "notes", hidesPersonal: false, hiddenIn: [] },
          ],
        },
      ]);
      expect(mine).toMatchObject([
        {
          name: "deploy",
          level: "personal",
          repoName: null,
          file: "~/.verdikt/tools/deploy.sh",
          hidesPersonal: false,
          hiddenIn: ["billing", "platform"],
        },
        { name: "mine", hiddenIn: [] },
      ]);
      expect(
        scan.mock.calls.filter(([{ folder }]) => folder === PERSONAL_TOOLS),
      ).toHaveLength(1);
    });

    it("opens the tool of the project before the personal one of the same name", async () => {
      project("deploy.sh", "# Project.\n");
      personal("deploy.py", "# Mine.\n");

      await expect(opened("deploy")).resolves.toMatchObject({
        level: "project",
        description: "Project.",
        hidesPersonal: true,
        hiddenIn: [],
      });
      await expect(
        bed.tools.get({ repoId: null, name: "deploy" }),
      ).resolves.toMatchObject({
        level: "personal",
        description: "Mine.",
        hidesPersonal: false,
        hiddenIn: ["platform"],
      });
    });

    it("shows two files of one name as one tool with a problem", async () => {
      project("deploy.sh");
      project("deploy.py");

      await expect(listed()).resolves.toMatchObject([
        {
          name: "deploy",
          file: ".verdikt/tools/deploy.py",
          problem: {
            reason: "`deploy.py` and `deploy.sh` have the same name. Keep one.",
            line: null,
            files: [".verdikt/tools/deploy.py", ".verdikt/tools/deploy.sh"],
          },
        },
      ]);
    });

    it("shows a tool whose folder is a page of Verdikt as a problem", async () => {
      project("new/deploy.sh");

      await expect(listed()).resolves.toMatchObject([
        {
          name: "new/deploy",
          problem: {
            reason:
              "`new` is a page of Verdikt. Move the tool to another folder.",
          },
        },
      ]);
    });

    it("leaves out helpers, READMEs, files that are no script, links out of the folder, and files too big or binary", async () => {
      project("_api.py");
      project("README.md", "# Tools\n");
      project("data.json", "{}");
      project("LICENSE", "Free.\n");
      project("huge.py", "#".repeat(256 * 1024 + 1));
      project("binary.py", "\0");
      bed.toolDisk.linkOutside(`${PROJECT_TOOLS}/outside.py`);
      project("run", "#!/usr/bin/env ruby\n");

      await expect(listed()).resolves.toMatchObject([
        { name: "run", runsWith: "ruby", helpers: ["_api.py"] },
      ]);
    });

    it.each([
      {
        what: "a badly written confirm",
        content: "# Pay.\n# confirm: maybe\n",
        line: 2,
      },
      {
        what: "a mistyped key",
        content: "# Pay.\n#\n# secret: [KEY]\n",
        line: 3,
      },
    ])(
      "shows $what as a problem with its line, and never as no question",
      async ({ content, line }) => {
        project("pay.sh", content);

        const [tool] = await listed();

        expect(tool?.problem).toMatchObject({
          line,
          files: [".verdikt/tools/pay.sh"],
        });
        expect(tool?.confirm).toBe("always");
      },
    );
  });

  it("reads a file it could not open again, though the file did not change", async () => {
    project("deploy.sh", "# Deploy.\n");
    project("_api.sh", "KEY=1\n");
    bed.toolDisk.unreadable.add(`${PROJECT_TOOLS}/deploy.sh`);
    await expect(names()).resolves.toEqual([]);

    bed.toolDisk.unreadable.clear();
    await expect(names()).resolves.toEqual(["deploy"]);
    const read = await opened("deploy");

    bed.toolDisk.put(`${PROJECT_TOOLS}/_api.sh`, "KEY=1\n");
    bed.toolDisk.unreadable.add(`${PROJECT_TOOLS}/_api.sh`);
    const unread = await opened("deploy");
    expect(unread.approval.content).toContain("not shown: unreadable");
    expect(unread.approval.fingerprint).not.toBe(read.approval.fingerprint);

    bed.toolDisk.unreadable.clear();
    await expect(opened("deploy")).resolves.toMatchObject({
      approval: read.approval,
    });
  });

  describe("trust", () => {
    it("goes from new to trusted, then to changed when a helper changes", async () => {
      project("videos/search.py", SEARCH);
      project("_api.py", "KEY = 1\n");
      await approve("videos/search");
      await expect(listed()).resolves.toMatchObject([{ trust: "trusted" }]);
      const before = await opened("videos/search");
      expect(before).toMatchObject({
        trust: "trusted",
        approval: { diff: null },
      });

      project("_api.py", "KEY = 2\n");

      await expect(listed()).resolves.toMatchObject([{ trust: "changed" }]);
      const after = await opened("videos/search");
      expect(after.trust).toBe("changed");
      expect(after.approval.fingerprint).not.toBe(before.approval.fingerprint);
      expect(after.approval.diff).toMatchObject({
        added: 1,
        removed: 1,
        files: ["_api.py"],
      });
      expect(after.approval.diff?.lines.map(({ text }) => text)).not.toContain(
        "",
      );
      expect(after.approval.content).toContain("\n\n--- _api.py\n");
      expect(after.source).toBe(SEARCH);
    });
  });

  describe("the page", () => {
    it("tells who changed a tool of the project since it was trusted, from git", async () => {
      project("deploy.sh");
      await approve("deploy");
      project("deploy.sh", "print(2)\n");
      const at = new Date("2026-10-02T08:00:00Z");
      bed.history.commit({
        root: TOOL_BED_ROOT,
        path: ".verdikt/tools/deploy.sh",
        author: "Grace",
        at,
      });
      const changed = vi
        .spyOn(bed.git, "changedFiles")
        .mockResolvedValue(new Set());

      await expect(opened("deploy")).resolves.toMatchObject({
        trust: "changed",
        changedBy: "Grace",
        changedAt: at,
      });
      changed.mockResolvedValue(new Set([".verdikt/tools/deploy.sh"]));
      await expect(opened("deploy")).resolves.toMatchObject({
        changedBy: null,
        changedAt: new Date("2026-01-01T00:00:00Z"),
      });
    });

    it("does not wait on git for a tool that is new, trusted or personal, and tells the time of its file", async () => {
      project("deploy.sh");
      project("trusted.sh");
      personal("notes.sh");
      const asked = vi.spyOn(bed.git, "changedFiles");
      await approve("trusted");

      for (const name of ["deploy", "trusted", "notes"]) {
        await expect(opened(name)).resolves.toMatchObject({
          changedBy: null,
          changedAt: new Date("2026-01-01T00:00:00Z"),
        });
      }

      expect(bed.history.asked).toEqual([]);
      expect(asked).not.toHaveBeenCalled();
    });

    it("says where a run starts: the main checkout of the repo, or the home folder for a personal tool", async () => {
      const root = `${IN_MEMORY_TOOLS_HOME}/code/reports`;
      const { id: repoId } = await bed.addRepo({ root, userName: "Ada" });
      project("deploy.sh");
      personal("notes.sh");
      bed.toolDisk.put(`${root}/.verdikt/tools/weekly.sh`, "date\n");
      const runsIn = async (ref: { repoId: string | null; name: string }) =>
        (await bed.tools.get(ref))?.runsIn;

      await expect(
        runsIn({ repoId: bed.repoId, name: "deploy" }),
      ).resolves.toBe(TOOL_BED_ROOT);
      await expect(runsIn({ repoId, name: "weekly" })).resolves.toBe(
        "~/code/reports",
      );
      await expect(runsIn({ repoId, name: "notes" })).resolves.toBe("~");
      await expect(runsIn({ repoId: null, name: "notes" })).resolves.toBe("~");
    });

    it("says where each secret of a tool is found", async () => {
      project("videos/search.py", "# Search.\n# secrets: [A_KEY, B_KEY]\n");
      await bed.module.get(FlowSecretService, { strict: false }).set({
        name: "A_KEY",
        value: "kept-on-this-device",
        flows: null,
        tools: [],
      });

      await expect(opened("videos/search")).resolves.toMatchObject({
        foundSecrets: [
          { name: "A_KEY", found: "device", ready: true },
          { name: "B_KEY", found: "missing", ready: false },
        ],
        envFileUnreadable: false,
      });
    });

    it("lists the files of the main checkout, and says when it cannot", async () => {
      await expect(bed.tools.files(bed.repoId)).rejects.toThrow(
        "could not be listed",
      );
      bed.files.plant(TOOL_BED_ROOT, ["b.csv", "a.csv"]);

      await expect(bed.tools.files(bed.repoId)).resolves.toEqual({
        files: ["a.csv", "b.csv"],
        truncated: false,
      });
    });

    it("is null for a tool that does not exist", async () => {
      await expect(
        bed.tools.get({ repoId: bed.repoId, name: "gone" }),
      ).resolves.toBeNull();
    });
  });

  describe("the file", () => {
    it("opens in the editor or shows in the file manager", async () => {
      project("deploy.sh");
      const ref = {
        repoId: bed.repoId,
        name: "deploy",
        file: ".verdikt/tools/deploy.sh",
      };

      await bed.tools.showFile(ref, "editor");
      await bed.tools.showFile(ref, "file-manager");

      expect(bed.launcher.plans).toHaveLength(2);
      for (const { args } of bed.launcher.plans) {
        expect(args.join(" ")).toContain(`${PROJECT_TOOLS}/deploy.sh`);
      }
    });

    it("is deleted alone, the one that was shown", async () => {
      project("deploy.sh");
      project("deploy.py");
      personal("deploy.sh");

      await bed.tools.remove({
        repoId: bed.repoId,
        name: "deploy",
        file: ".verdikt/tools/deploy.sh",
      });

      await expect(listed()).resolves.toMatchObject([
        { file: ".verdikt/tools/deploy.py", problem: null },
        { file: "~/.verdikt/tools/deploy.sh" },
      ]);
    });

    it("is not deleted through a linked folder, where the tool is another one's too", async () => {
      project("clips/search.sh");
      bed.toolDisk.linkedFolders.add(`${PROJECT_TOOLS}/clips`);

      await expect(
        bed.tools.remove({
          repoId: bed.repoId,
          name: "clips/search",
          file: ".verdikt/tools/clips/search.sh",
        }),
      ).rejects.toMatchObject({ code: EXCEPTION_CODES.TOOL_IN_LINKED_FOLDER });
      await expect(names()).resolves.toEqual(["clips/search"]);
    });

    it("refuses a file no tool has, and says when the disk keeps it", async () => {
      project("deploy.sh");
      project("_api.sh");
      const remove = (name: string, file: string) =>
        bed.tools.remove({ repoId: bed.repoId, name, file });

      await expect(
        remove("deploy", ".verdikt/tools/../../secret.sh"),
      ).rejects.toMatchObject({ code: EXCEPTION_CODES.TOOL_NOT_FOUND });
      await expect(
        remove("_api", ".verdikt/tools/_api.sh"),
      ).rejects.toMatchObject({ code: EXCEPTION_CODES.TOOL_NOT_FOUND });
      bed.toolDisk.isReadOnly = true;
      await expect(
        remove("deploy", ".verdikt/tools/deploy.sh"),
      ).rejects.toMatchObject({ code: EXCEPTION_CODES.TOOL_NOT_DELETED });
    });
  });

  describe("the watch", () => {
    it("tells once its folders are open, so that a tool saved after the first read and before is not missed", async () => {
      await expect(names()).resolves.toEqual([]);
      const letOpen = bed.watcher.hold("watch");
      const changes = watch();
      let told = 0;
      const first = changes.next().then((change) => {
        told += 1;
        return change;
      });
      await watched(PROJECT_TOOLS);
      project("deploy.sh");
      expect(told).toBe(0);

      letOpen();

      await expect(first).resolves.toEqual({ done: false, value: {} });
      await expect(names()).resolves.toEqual(["deploy"]);
      const plans = vi.spyOn(bed.module.get(RepoService), "connected");
      let again = false;
      void changes.next().then(() => {
        again = true;
      });
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      expect(again).toBe(false);
      expect(plans).not.toHaveBeenCalled();
    });

    it("tells when a script appears and when it disappears", async () => {
      const changes = await openWatch();
      const appeared = changes.next();

      project("videos/search.py", SEARCH);
      bed.watcher.write(`${PROJECT_TOOLS}/videos/search.py`);
      await expect(appeared).resolves.toEqual({ done: false, value: {} });
      await expect(names()).resolves.toEqual(["videos/search"]);

      const disappeared = changes.next();
      bed.toolDisk.delete(`${PROJECT_TOOLS}/videos/search.py`);
      bed.watcher.write(`${PROJECT_TOOLS}/videos/search.py`);
      await expect(disappeared).resolves.toEqual({ done: false, value: {} });
      await expect(names()).resolves.toEqual([]);
    });

    it("watches the personal folder too, and nothing once nobody reads", async () => {
      const next = (await openWatch()).next();
      expect(bed.watcher.watched).toContain(PROJECT_TOOLS);
      expect(bed.watcher.watched).toContain(PERSONAL_TOOLS);

      stop.abort();

      await expect(next).resolves.toEqual({ done: true, value: undefined });
      await vi.waitFor(() => {
        expect(bed.watcher.watched).not.toContain(PROJECT_TOOLS);
        expect(bed.watcher.watched).not.toContain(PERSONAL_TOOLS);
      }, WAIT);
    });

    it("finds a tools folder made later, and one that was removed and made again", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      bed.watcher.absent.add(PROJECT_TOOLS);
      const changes = watch();
      await changes.next();
      const made = changes.next();

      bed.watcher.absent.delete(PROJECT_TOOLS);
      await vi.waitFor(async () => {
        await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS);
        expect(bed.watcher.watched).toContain(PROJECT_TOOLS);
      }, WAIT);
      await expect(made).resolves.toEqual({ done: false, value: {} });

      const lost = changes.next();
      bed.watcher.remove(PROJECT_TOOLS);
      await expect(lost).resolves.toEqual({ done: false, value: {} });
      bed.watcher.absent.delete(PROJECT_TOOLS);
      await vi.waitFor(async () => {
        await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS);
        expect(bed.watcher.watched).toContain(PROJECT_TOOLS);
      }, WAIT);
    });

    it("follows a repo added while it is read", async () => {
      const added = (await openWatch()).next();

      await bed.addRepo({ root: "/code/billing", userName: "Ada" });

      await expect(added).resolves.toEqual({ done: false, value: {} });
      await watched("/code/billing/.verdikt/tools");
    });

    it("tells when a tool is deleted from Verdikt", async () => {
      project("deploy.sh");
      const deleted = (await openWatch()).next();

      await bed.tools.remove({
        repoId: bed.repoId,
        name: "deploy",
        file: ".verdikt/tools/deploy.sh",
      });

      await expect(deleted).resolves.toEqual({ done: false, value: {} });
    });
  });

  describe("500 tools", () => {
    const COUNT = 500;

    it("are read in one pass, parsed once, and cost one trust read a folder and no git call", async () => {
      for (let index = 0; index < COUNT; index += 1) {
        project(`group-${String(index % 20)}/tool-${String(index)}.py`, SEARCH);
      }
      project("_shared.py");
      const read = vi.spyOn(bed.toolDisk, "read");
      const headers = vi.spyOn(
        bed.module.get(ToolHeaderDomainService, { strict: false }),
        "read",
      );
      const prints = vi.spyOn(
        bed.module.get(TrustService, { strict: false }),
        "fingerprintOf",
      );
      const trusted = vi.spyOn(
        bed.module.get(TrustService, { strict: false }),
        "statesOf",
      );

      await expect(listed()).resolves.toHaveLength(COUNT);
      expect(read).toHaveBeenCalledTimes(1);
      expect(headers).toHaveBeenCalledTimes(COUNT);
      expect(prints).toHaveBeenCalledTimes(COUNT);
      expect(trusted).toHaveBeenCalledTimes(2);

      await expect(listed()).resolves.toHaveLength(COUNT);
      expect(read).toHaveBeenCalledTimes(1);
      expect(headers).toHaveBeenCalledTimes(COUNT);
      expect(prints).toHaveBeenCalledTimes(COUNT);

      project("group-1/tool-1.py", "# Other.\n");
      await expect(listed()).resolves.toHaveLength(COUNT);
      expect(headers).toHaveBeenCalledTimes(COUNT + 1);
      expect(prints).toHaveBeenCalledTimes(COUNT + 1);
      expect(bed.history.asked).toEqual([]);
    });

    it("leave the thread to other work while they are read, and compose once the text of the helpers they share", async () => {
      for (let index = 0; index < COUNT; index += 1) {
        project(`group-${String(index % 20)}/tool-${String(index)}.py`, SEARCH);
      }
      project("_shared.py", "-----\nvalue = 1\n");
      const approvals = bed.module.get(ToolApprovalDomainService, {
        strict: false,
      });
      const composed = vi.spyOn(approvals, "textWith");
      const headers = bed.module.get(ToolHeaderDomainService, {
        strict: false,
      });
      const trust = bed.module.get(TrustService, { strict: false });
      const read = headers.read.bind(headers);
      const print = trust.fingerprintOf.bind(trust);
      const began = performance.now();
      let now = began;
      let seen = began;
      let longest = 0;
      let isReading = true;
      vi.spyOn(performance, "now").mockImplementation(() => now);
      vi.spyOn(headers, "read").mockImplementation((content) => {
        now += 1;
        return read(content);
      });
      vi.spyOn(trust, "fingerprintOf").mockImplementation((content) => {
        now += 1;
        return print(content);
      });
      const turn = () => {
        longest = Math.max(longest, now - seen);
        seen = now;
        if (isReading) {
          setImmediate(turn);
        }
      };
      setImmediate(turn);

      const tools = await listed();
      isReading = false;
      turn();

      expect(tools).toHaveLength(COUNT);
      expect(now - began).toBeCloseTo(2 * COUNT);
      expect(longest).toBeLessThanOrEqual(20);
      expect(composed).toHaveBeenCalledTimes(1);
      const { approval } = await opened("group-1/tool-1");
      expect(approval.fingerprint).toBe(print(approval.content));
    });
  });

  describe("the tools a flow may run", () => {
    const COMMIT = "a".repeat(40);
    const FILES = {
      "clients/find.py": "# Find a client.\n# outputs: [id]\nprint(1)\n",
      "clients/_api.py": "KEY = 1\n",
      "clients/notes": "not a script\n",
      deploy: "#!/bin/sh\necho 1\n",
    };

    function commit(files: Readonly<Record<string, string>>): void {
      bed.git.commitBase({
        root: TOOL_BED_ROOT,
        commit: COMMIT,
        tree: Object.fromEntries(
          Object.entries(files).map(([path, content]) => [
            `.verdikt/tools/${path}`,
            content,
          ]),
        ),
      });
    }

    it("are the same at a commit as in the folder", async () => {
      commit(FILES);
      for (const [path, content] of Object.entries(FILES)) {
        project(path, content);
      }

      const committed = await bed.tools.projectAt({
        root: TOOL_BED_ROOT,
        commit: COMMIT,
      });

      const inFolder = await bed.tools.projectAt({
        root: TOOL_BED_ROOT,
        commit: null,
      });
      expect(committed.map(sameAnywhere)).toEqual(inFolder.map(sameAnywhere));
      expect(committed).toMatchObject([
        {
          name: "clients/find",
          level: "project",
          files: [
            ".verdikt/tools/clients/find.py",
            ".verdikt/tools/clients/_api.py",
          ],
          outputs: [{ name: "id" }],
          problem: null,
        },
        { name: "deploy", files: [".verdikt/tools/deploy"] },
      ]);
    });

    it("are read once at a commit, whatever the folder holds since", async () => {
      commit(FILES);
      const read = vi.spyOn(bed.git, "treeFiles");
      const at = { root: TOOL_BED_ROOT, commit: COMMIT };

      const [first] = await Promise.all([
        bed.tools.projectAt(at),
        bed.tools.projectAt(at),
      ]);
      project("clients/find.py", "# Changed.\n");

      await expect(bed.tools.projectAt(at)).resolves.toEqual(first);
      expect(read).toHaveBeenCalledTimes(1);
    });

    it("differ between two reads by the tools added, changed and gone", async () => {
      project("clients/find.py", FILES["clients/find.py"]);
      project("clients/_api.py", "KEY = 1\n");
      project("stats.py");
      project("gone.py");
      const at = { root: TOOL_BED_ROOT, commit: null };
      const before = await bed.tools.projectAt(at);

      project("clients/_api.py", "KEY = 2\n");
      project("new.py");
      bed.toolDisk.delete(`${PROJECT_TOOLS}/gone.py`);
      const changed = bed.tools.changedBetween(
        before,
        await bed.tools.projectAt(at),
      );

      expect([...changed].toSorted()).toEqual(["clients/find", "gone", "new"]);
    });

    it("take the project's before a personal one of the same name", async () => {
      project("stats.py");
      personal("stats.py");
      personal("mine.py");

      const offered = bed.tools.merged([
        await bed.tools.personal(),
        await bed.tools.projectAt({ root: TOOL_BED_ROOT, commit: null }),
      ]);

      expect(offered.map(({ name, level }) => [name, level])).toEqual([
        ["mine", "personal"],
        ["stats", "project"],
      ]);
    });
  });
});
