import { call } from "@orpc/server";
import { USUAL_RULES } from "@repo/core/modules/tool/tool.service";
import {
  fakeToolDiskOf,
  PERSONAL_TOOLS,
  PROJECT_TOOLS,
} from "@repo/core/test-utils/tool-testing";
import type { Actor } from "@repo/host/command/actor";
import type { CommandDoor } from "@repo/host/command/command-door";
import { hostRouter } from "@repo/host/rpc/host.router";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000e001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000e001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const SOURCE =
  "# Search videos.\n# inputs:\n#   query: { type: text }\n# outputs: [count]\n";
const BROKEN = "# Broken.\n# inputs: 4\n";

describe("the commands of the tools", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    const disk = fakeToolDiskOf(bed.app);
    disk.put(`${PROJECT_TOOLS}/videos/search.py`, SOURCE);
    disk.put(`${PERSONAL_TOOLS}/notes.py`, SOURCE);
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Find it" });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  function agentRuns(name: string): void {
    const { tools } = bed.services;
    void tools
      .run({
        repoId: null,
        name,
        given: { values: {}, arguments: [] },
        shown: null,
        trusts: false,
        worktree: null,
        caller: {
          kind: "agent",
          taskId: TASK,
          sessionId: SESSION,
          agent: "Claude",
        },
        rules: USUAL_RULES,
      })
      .catch(() => null);
  }

  async function questionOn(name: string): Promise<string> {
    return vi.waitFor(async () => {
      const { out } = await bed.run(["tool", "questions", "--json"]);
      expect(out).toContain(`"name":"${name}"`);
      return /"id":"([^"]+)"/u.exec(out)?.[1] ?? "";
    });
  }

  it("lists the tools of the repo and the personal ones, in a folder or not", async () => {
    const { out, exit } = await bed.run(["tool", "list"]);
    expect(exit).toBe(0);
    expect(out).toContain("videos/search");
    expect(out).toContain("notes");
    const { out: folder } = await bed.run(["tool", "list", "videos"]);
    expect(folder).toContain("videos/search");
    expect(folder).not.toContain("notes");
  });

  it("shows a tool, its guide and what is wrong with one", async () => {
    await expect(
      bed.run(["tool", "show", "videos/search"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("--query"),
    });
    const guide = await bed.run(["tool", "guide"]);
    expect(guide).toMatchObject({ exit: 0 });
    expect(guide.out).toContain("Run verdikt tool list.");
    expect(guide.out).not.toContain("VERDIKT_COMMAND");
    await expect(bed.run(["tool", "check"])).resolves.toMatchObject({
      exit: 0,
    });
    fakeToolDiskOf(bed.app).put(`${PROJECT_TOOLS}/videos/broken.py`, BROKEN);
    await expect(
      bed.run(["tool", "check", "videos/broken"]),
    ).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining("videos/broken"),
    });
  });

  it("runs a tool for a person only once it was read and trusted", async () => {
    const execute = vi.spyOn(bed.services.commandBus, "execute");
    const refused = await bed.run([
      "tool",
      "run",
      "videos/search",
      "--query",
      "cats",
    ]);
    expect(refused.exit).toBe(1);
    expect(refused.err).toContain("# Search videos.");
    expect(refused.err).toContain(
      "verdikt tool run --trust --repo platform videos/search --query cats",
    );
    expect(execute).not.toHaveBeenCalled();

    const ran = await bed.run([
      "tool",
      "run",
      "--trust",
      "videos/search",
      "--query",
      "cats",
    ]);
    expect(ran.err).toContain("Runs as the call");
    expect(execute.mock.calls[0]?.[0]).toMatchObject({
      props: {
        name: "videos/search",
        trusts: true,
        given: { values: { query: ["cats"] }, arguments: [] },
      },
    });
    await expect(bed.run(["tool", "calls"])).resolves.toMatchObject({
      out: expect.stringContaining("videos/search"),
    });
  });

  it("asks the user before an agent deletes a tool", async () => {
    await expect(
      bed.run(["tool", "delete", "videos/search"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    expect(bed.questions.open()).toMatchObject([
      { action: "delete the tool", subjects: ['"videos/search"'] },
    ]);
  });

  it("never lets an agent trust a tool, nor choose where it comes from", async () => {
    const execute = vi.spyOn(bed.services.commandBus, "execute");
    const tool = vi.fn<NonNullable<CommandDoor["tool"]>>();
    for (const named of [["videos/search"], ["--personal", "notes"]]) {
      await expect(
        bed.run(["tool", "run", "--trust", ...named], { actor: AGENT, tool }),
      ).resolves.toMatchObject({ exit: 3 });
    }
    expect(tool).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(bed.questions.open()).toEqual([]);
    await expect(
      call(
        hostRouter.tool.run,
        {
          repoId: null,
          name: "notes",
          shown: { level: "personal", fingerprint: "abc" },
          trusts: true,
          given: { values: {}, arguments: [] },
        },
        {
          context: {
            ...bed.services,
            actor: { ...AGENT, writesWith: "Claude" },
          },
        },
      ),
    ).rejects.toMatchObject({ code: "TOOL.TRUST_NEEDS_PERSON" });
  });

  it("hands the tool commands of an agent to the tools, and gives back their answer", async () => {
    const tool = vi.fn<NonNullable<CommandDoor["tool"]>>().mockResolvedValue({
      code: 3,
      out: "",
      err: "It waits for an answer.",
    });
    await expect(
      bed.run(["tool", "run", "videos/search", "--query", "a", "--json"], {
        actor: AGENT,
        tool,
      }),
    ).resolves.toMatchObject({ exit: 3, err: "It waits for an answer." });
    expect(tool).toHaveBeenCalledWith(
      expect.objectContaining({
        words: ["run", "videos/search", "--query", "a", "--json"],
      }),
    );
    tool.mockResolvedValue({ code: 0, out: "videos/", err: "" });
    await expect(
      bed.run(["tool", "list", "--json"], { actor: AGENT, tool }),
    ).resolves.toMatchObject({ exit: 0, out: '{"text":"videos/"}' });
  });

  describe("a tool that an agent runs", () => {
    it("is named by the list of questions, for a person only", async () => {
      await expect(bed.run(["question", "list"])).resolves.toMatchObject({
        out: "No question waits for an answer.",
      });
      agentRuns("notes");
      await questionOn("notes");
      await expect(bed.run(["question", "list"])).resolves.toMatchObject({
        exit: 0,
        out: "1 tool waits for an answer: verdikt tool questions",
      });
      await expect(
        bed.run(["question", "list", "--watch"], {
          signal: AbortSignal.timeout(500),
        }),
      ).resolves.toMatchObject({
        out: "1 tool waits for an answer: verdikt tool questions",
      });
      await expect(
        bed.run(["question", "list"], { actor: AGENT }),
      ).resolves.toMatchObject({ out: "No question waits for an answer." });
    });

    it("runs on a plain yes when it only asks before each run", async () => {
      fakeToolDiskOf(bed.app).put(
        `${PERSONAL_TOOLS}/send.py`,
        "# Send it.\n# confirm: true\n",
      );
      agentRuns("send");
      const trust = await questionOn("send");
      await expect(
        bed.run(["tool", "answer", trust, "yes", "--yes"]),
      ).resolves.toMatchObject({ exit: 0 });
      const confirm = await vi.waitFor(async () => {
        const id = await questionOn("send");
        expect(id).not.toBe(trust);
        return id;
      });
      await expect(
        bed.run(["tool", "answer", confirm, "yes"]),
      ).resolves.toMatchObject({
        exit: 0,
        out: expect.stringContaining("wants to run send"),
      });
    });

    it("is trusted by a person who read it, and never by an agent", async () => {
      agentRuns("notes");
      const id = await questionOn("notes");
      await expect(
        bed.run(["tool", "answer", id, "yes"], { actor: AGENT }),
      ).resolves.toMatchObject({ exit: 3 });
      const unread = await bed.run(["tool", "answer", id, "yes"]);
      expect(unread.exit).toBe(2);
      expect(unread.err).toContain("# Search videos.");
      expect(unread.err).toContain("Try: verdikt help tool answer");
      await expect(
        bed.run(["tool", "answer", id, "no"]),
      ).resolves.toMatchObject({ exit: 0 });
      await expect(bed.run(["tool", "questions"])).resolves.toMatchObject({
        out: "No tool waits for an answer.",
      });
    });
  });
});
