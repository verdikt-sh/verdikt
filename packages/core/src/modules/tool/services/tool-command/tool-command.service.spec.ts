import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  type ToolAsker,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import { TOOL_GUIDE } from "@repo/core/modules/tool/domain/tool/tool-guide.catalog";
import type {
  ToolCommandAnswer,
  ToolCommandInput,
} from "@repo/core/modules/tool/services/tool-command/tool-command.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type AskedToolQuestion,
  bootRealTools,
  openToolQuestions,
  type RealToolBed,
  realToolsFolder,
  type ToolAnswer,
} from "@repo/core/test-utils/real-tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const SLOW_MS = 30_000;
const WAIT = { timeout: 10_000, interval: 10 };
const SECRET = "sk-live-0123456789abcdef";
const NOT_HURRIED = { handsBack: new AbortController().signal };
const LONG_LOOP = "touch started; while [ ! -f go ]; do sleep 0.05; done";

const CLAUDE: ToolAsker = {
  kind: "agent",
  taskId: TASK,
  sessionId: "0190a3c2-7b1e-7c00-8000-0000000000cc",
  agent: "Claude",
};
const OTHER_SESSION: ToolAsker = {
  ...CLAUDE,
  sessionId: "0190a3c2-7b1e-7c00-8000-0000000000dd",
};
const SCRIPT: ToolAsker = {
  kind: "flow",
  taskId: TASK,
  runId: "0190a3c2-7b1e-7c00-8000-0000000000ee",
  stepSeq: 1,
  attempt: 0,
  flow: "ship",
};

describe("the tool command", { timeout: SLOW_MS }, () => {
  let top: string;
  let tree: string;
  let bed: RealToolBed;
  let handsBack: AbortController;
  let interrupted: AbortController;

  beforeEach(async () => {
    top = await realToolsFolder();
    tree = join(top, "tree");
    await mkdir(tree, { recursive: true });
    bed = await bootRealTools({ top });
    handsBack = new AbortController();
    interrupted = new AbortController();
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(top, { recursive: true, force: true });
  });

  function put(path: string, ...lines: string[]): Promise<string> {
    return bed.put(`tree/.verdikt/tools/${path}`, `${lines.join("\n")}\n`);
  }

  function ask(
    words: readonly string[],
    props: Partial<ToolCommandInput> = {},
  ): Promise<ToolCommandAnswer> {
    return bed.tools.command({
      caller: CLAUDE,
      place: { repoId: bed.repoId, worktree: tree },
      rulesOf: () => Promise.resolve(USUAL_RULES),
      words,
      handsBack: handsBack.signal,
      interrupted: interrupted.signal,
      isCallerGone: () => Promise.resolve(false),
      isOver: () => false,
      ...props,
    });
  }

  function asked(
    kind: AskedToolQuestion["ask"]["kind"],
  ): Promise<AskedToolQuestion> {
    return vi.waitFor(async () => {
      const question = (await openToolQuestions(bed.tools)).find(
        (one) => one.ask.kind === kind,
      );
      if (question === undefined) {
        throw new Error(`no question about ${kind} is open`);
      }
      return question;
    }, WAIT);
  }

  async function reply(
    kind: AskedToolQuestion["ask"]["kind"],
    props: Partial<ToolAnswer> = {},
  ): Promise<void> {
    const { id } = await asked(kind);
    await bed.tools.answer({
      questionId: id,
      answer: "yes",
      keepWhileEditing: false,
      secret: null,
      ...props,
    });
  }

  async function trusted(words: readonly string[]): Promise<ToolCommandAnswer> {
    const answer = ask(words);
    await reply("trust");
    return answer;
  }

  const trustedRows = () =>
    bed.module.get(TrustService, { strict: false }).trusted();

  async function twoFolders(): Promise<void> {
    await put(
      "videos/search.sh",
      "# Find videos by words.",
      "# inputs:",
      "#   query: { type: text, required: true, description: What to look for }",
      "#   limit: { type: number, default: 10, max: 50 }",
      "# outputs: [count]",
      'printf \'{"count": 3, "said": "%s"}\' "$2"',
    );
    await put(
      "videos/publish.sh",
      "# Publish a video.",
      "# confirm: true",
      ":",
    );
    await put("stats/median.sh", "# The median.", "echo 7");
  }

  describe("what it says without running anything", () => {
    it("lists a line for each folder, then the tools of one", async () => {
      await twoFolders();

      await expect(ask(["list"])).resolves.toEqual({
        code: 0,
        out: "stats/   median\nvideos/  publish, search",
        err: "",
      });
      await expect(ask(["list", "videos/"])).resolves.toEqual({
        code: 0,
        out: [
          "videos/publish                                     Publish a video. Asks first.",
          "videos/search   --query <query> [--limit <limit>]  Find videos by words.",
        ].join("\n"),
        err: "",
      });
      expect((await bed.tools.taskCalls(TASK)).calls).toEqual([]);
    });

    it("shows what a tool takes, what it gives and how to run it", async () => {
      await twoFolders();

      const { code, out } = await ask(["show", "videos/search"]);

      expect(code).toBe(0);
      expect(out).toContain("What to look for");
      expect(out).toContain("text, required");
      expect(out).toContain("number, default 10, at most 50");
      expect(out).toContain("Outputs: count");
      expect(out).toContain(
        'Run it with: "$VERDIKT_COMMAND" tool run videos/search --query <query> [--limit <limit>]',
      );
    });

    it("names the closest tool or folder for one that does not exist", async () => {
      await twoFolders();

      expect((await ask(["run", "videos/serch"])).err).toContain(
        "videos/serch does not exist. Did you mean videos/search?",
      );
      expect((await ask(["show", "median"])).err).toContain(
        "Did you mean stats/median?",
      );
      expect((await ask(["list", "video"])).err).toContain(
        "There is no tool in video. Did you mean videos?",
      );
      await expect(ask(["show", "zebra"])).resolves.toEqual({
        code: 1,
        out: "",
        err: 'zebra does not exist.\nSee them all with: "$VERDIKT_COMMAND" tool list',
      });
    });

    it("prints how to write a tool, the text a tool conversation gets, and its help names it", async () => {
      await expect(ask(["guide"])).resolves.toEqual({
        code: 0,
        out: TOOL_GUIDE,
        err: "",
      });
      expect((await ask(["help"])).out).toContain(
        '"$VERDIKT_COMMAND" tool guide\n    How to write a tool.',
      );
    });

    it("checks a tool, or all of them, and gives the line of a problem", async () => {
      await twoFolders();
      await expect(ask(["check", "videos/publish"])).resolves.toEqual({
        code: 0,
        out: "0 inputs, asks first. No problem.",
        err: "",
      });
      expect((await ask(["check"])).code).toBe(0);

      await put("bad.sh", "# Bad.", "# confirm: yes please", ":");

      const one = await ask(["check", "bad"]);
      expect(one.code).toBe(1);
      expect(one.err).toMatch(/^Line 2: /u);
      const all = await ask(["check"]);
      expect(all.code).toBe(1);
      expect(all.out).toMatch(/^bad +Line 2: /mu);
      expect(all.out).toMatch(/^stats\/median +ok$/mu);
    });

    it("answers with its help, and refuses a word it does not know", async () => {
      expect((await ask([])).out).toContain("tool run <tool>");
      await expect(ask(["trust", "stats/median"])).resolves.toMatchObject({
        code: 2,
        out: "",
      });
    });
  });

  describe("a run", () => {
    it("prints the outputs on one line of JSON, and the log apart", async () => {
      await put(
        "go.sh",
        "# Go.",
        "# inputs:",
        "#   who: { type: text }",
        "echo working >&2",
        'printf \'{"count": 3, "who": "%s", "none": null}\' "$2"',
      );

      await expect(
        trusted(["run", "go", "--who", "Ada"]),
      ).resolves.toMatchObject({ code: 0 });
      await expect(
        ask(["run", "go", "--who", "Ada Lovelace"]),
      ).resolves.toEqual({
        code: 0,
        out: '{"count": 3, "who": "Ada Lovelace", "none": null}',
        err: "working",
      });
    });

    it("prints a text as it is, and keeps the call under the name of its agent", async () => {
      await put("go.sh", "echo hello");

      await expect(trusted(["run", "go"])).resolves.toEqual({
        code: 0,
        out: "hello",
        err: "",
      });
      expect((await bed.tools.taskCalls(TASK)).calls).toMatchObject([
        { name: "go", status: "passed", caller: CLAUDE },
      ]);
    });

    it("gives the log and the code of a tool that fails", async () => {
      await put("go.sh", "echo no such client >&2", "exit 4");

      await expect(trusted(["run", "go"])).resolves.toEqual({
        code: 1,
        out: "",
        err: "no such client\ngo failed with exit code 4.",
      });
    });

    it("counts the lines left out of a long log once", async () => {
      await put("go.sh", "seq 1 6000 >&2", "sleep 0.5", "seq 6001 12000 >&2");

      const { err } = await trusted(["run", "go"]);

      const lines = err.split("\n");
      expect(lines).toHaveLength(101);
      expect(lines[0]).toBe("(11900 earlier lines left out)");
      expect(lines.at(-1)).toBe("12000");
    });

    it("prints a text as a text, even one that reads as a number", async () => {
      await put(
        "go.sh",
        `printf '{"version": "1.10", "id": "00120", "count": 3, "long": 12345678901234567890, "tags": ["1", 2]}'`,
      );

      await expect(trusted(["run", "go"])).resolves.toMatchObject({
        out: '{"version": "1.10", "id": "00120", "count": 3, "long": "12345678901234567890", "tags": ["1",2]}',
      });
    });

    it("quotes a name the shell would cut, in the line that runs it", async () => {
      await put(
        "my videos/it's $new.sh",
        "# Go.",
        "# inputs:",
        "#   id: { type: text, required: true }",
        ":",
      );

      const { out } = await ask(["show", "my videos/it's $new"]);

      expect(out).toContain(`tool run 'my videos/it'\\''s $new' --id <id>`);
    });

    it("says which value is missing or wrong, then how to run it, without a question", async () => {
      await twoFolders();
      const example =
        'Run it with: "$VERDIKT_COMMAND" tool run videos/search --query <query> [--limit <limit>]';

      await expect(ask(["run", "videos/search"])).resolves.toEqual({
        code: 1,
        out: "",
        err: `--query is required.\n${example}`,
      });
      await expect(ask(["run", "videos/search", "--query"])).resolves.toEqual({
        code: 2,
        out: "",
        err: `--query needs a value.\n${example}`,
      });
      expect(await openToolQuestions(bed.tools)).toEqual([]);
    });

    it("masks a secret the tool prints, in its result and in its log", async () => {
      await bed.module.get(FlowSecretService, { strict: false }).add({
        name: "MY_KEY",
        value: SECRET,
        flows: null,
        tools: [],
      });
      await put(
        "go.sh",
        "# Go.",
        "# secrets: [MY_KEY]",
        'echo "$MY_KEY" >&2',
        'echo "key $MY_KEY"',
      );

      const { code, out, err } = await trusted(["run", "go"]);

      expect(code).toBe(0);
      expect(out).toMatch(/^key /u);
      expect(`${out}${err}`).not.toContain(SECRET);
    });
  });

  describe("what it can never do for the user", () => {
    it.each([
      { what: "an agent", caller: CLAUDE },
      { what: "a script of a flow", caller: SCRIPT },
    ])(
      "asks before the first run for $what, whatever its words say, and trusts nothing by itself",
      async ({ caller }) => {
        await put(
          "go.sh",
          "# Go.",
          "# inputs:",
          "#   name: { type: text }",
          "touch started",
        );

        for (const words of [
          ["run", "go", "--trust"],
          ["run", "go", "--trusts", "true"],
          ["run", "go", "--caller", "person"],
          ["run", "go", "--session", "another"],
          ["trust", "go"],
          ["answer", "go", "yes"],
          ["secret", "set", "MY_KEY", "x"],
        ]) {
          const { code } = await ask(words, { caller });
          expect(code).not.toBe(0);
        }
        const run = ask(["run", "go"], { caller });
        const question = await asked("trust");
        expect(question.caller).toEqual(caller);

        expect(await trustedRows()).toEqual([]);
        expect(existsSync(join(tree, "started"))).toBe(false);
        await reply("trust", { answer: "no" });
        await expect(run).resolves.toEqual({
          code: 1,
          out: "",
          err: "You chose not to run it.",
        });
        expect(await trustedRows()).toEqual([]);
      },
    );

    it("asks for the confirm: of a tool a script runs, as for an agent", async () => {
      await put("go.sh", "# Go.", "# confirm: true", "touch started");
      const run = ask(["run", "go"], {
        caller: SCRIPT,
        rulesOf: () => Promise.resolve({ ...USUAL_RULES, stepConfirms: null }),
      });
      await reply("trust");
      expect((await asked("confirm")).ask).toMatchObject({ by: "tool" });
      await reply("confirm", { answer: "no" });

      await expect(run).resolves.toMatchObject({ code: 1 });
      expect(existsSync(join(tree, "started"))).toBe(false);
    });

    it("says which secret is missing once the user gives none", async () => {
      await put("go.sh", "# Go.", "# secrets: [MY_KEY]", "touch started");
      const run = ask(["run", "go"]);
      await reply("trust");
      await reply("secret", { answer: "no" });

      await expect(run).resolves.toEqual({
        code: 1,
        out: "",
        err: "MY_KEY is missing.",
      });
    });

    it("hides a tool left out at launch, and refuses to run it", async () => {
      await twoFolders();
      await bed.tools.leaveOut({
        taskId: TASK,
        names: ["stats/median"],
        broughtBack: [],
      });

      expect((await ask(["list"])).out).toBe("videos/  publish, search");
      for (const verb of ["show", "run"]) {
        await expect(ask([verb, "stats/median"])).resolves.toEqual({
          code: 1,
          out: "",
          err: "stats/median was left out at launch.",
        });
      }
    });
  });

  describe("a call that takes long", () => {
    it("hands back while the user is asked, and runs once they say yes, even later", async () => {
      await put("go.sh", "echo done");
      const run = ask(["run", "go"]);
      const { callId } = await asked("trust");

      handsBack.abort();
      const answer = await run;
      expect(answer).toMatchObject({ code: 3, out: "" });
      expect(answer.err).toContain(
        `Get its result with: "$VERDIKT_COMMAND" tool wait ${callId}`,
      );

      const rest = ask(["wait", callId], NOT_HURRIED);
      await reply("trust");
      await expect(rest).resolves.toMatchObject({ code: 0, out: "done" });
      await expect(ask(["wait", callId], NOT_HURRIED)).resolves.toMatchObject({
        code: 0,
        out: "done",
      });
    });

    it("hands back while it runs, without stopping it", async () => {
      await put("go.sh", LONG_LOOP, "echo done");
      const run = trusted(["run", "go"]);
      await vi.waitFor(() => {
        expect(existsSync(join(tree, "started"))).toBe(true);
      }, WAIT);

      handsBack.abort();
      const { code, err } = await run;
      expect(code).toBe(5);
      const callId = /wait (?<id>\S+)$/u.exec(err)?.groups?.id ?? "";

      const rest = ask(["wait", callId], NOT_HURRIED);
      await bed.put("tree/go", "");
      await expect(rest).resolves.toMatchObject({ code: 0, out: "done" });
    });

    it.each([
      { what: "stops the tool of an interrupted command", isGone: false },
      { what: "lets the tool of an ended session finish", isGone: true },
    ])("$what", async ({ isGone }) => {
      await put("go.sh", LONG_LOOP);
      const run = ask(["run", "go"], {
        isCallerGone: () => Promise.resolve(isGone),
      });
      await reply("trust");
      await vi.waitFor(() => {
        expect(existsSync(join(tree, "started"))).toBe(true);
      }, WAIT);

      interrupted.abort();
      await run;

      const [call] = (await bed.tools.taskCalls(TASK)).calls;
      expect(call?.status).toBe(isGone ? "running" : "failed");
    });

    it("closes the question of an interrupted command", async () => {
      await put("go.sh", ":");
      const run = ask(["run", "go"]);
      await asked("trust");

      interrupted.abort();
      await run;

      expect(await openToolQuestions(bed.tools)).toEqual([]);
    });

    it("lists the runs that failed since a date, whoever ran them", async () => {
      await put("go.sh", "echo no such client >&2", "exit 4");
      await trusted(["run", "go"]);

      const said = await ask(["runs", "--failed", "--since", "7d"], {
        caller: SCRIPT,
      });

      expect(said).toMatchObject({ code: 0, err: "" });
      expect(said.out).toMatch(/^1 failed run since /u);
      expect(said.out).toMatch(/go {2}\S+ {2}by an agent {2}exit code 4/u);
      expect(said.out).toContain("No friction noted since then.");
    });

    it.each([
      { since: "yesterday", hasRepo: true, code: 2, says: "7d" },
      { since: "7d", hasRepo: false, code: 1, says: "repository" },
    ])(
      "says why it lists no run since $since, with a repository: $hasRepo",
      async ({ since, hasRepo, code, says }) => {
        const said = await ask(["runs", "--failed", "--since", since], {
          place: { repoId: hasRepo ? bed.repoId : null, worktree: tree },
        });

        expect(said).toMatchObject({ code, out: "" });
        expect(said.err).toContain(says);
      },
    );

    it("gives the end of a call to its own caller only", async () => {
      await put("go.sh", "echo private");
      await trusted(["run", "go"]);
      const [call] = (await bed.tools.taskCalls(TASK)).calls;
      const words = ["wait", call?.id ?? ""];

      for (const caller of [OTHER_SESSION, SCRIPT]) {
        await expect(ask(words, { caller })).resolves.toMatchObject({
          code: 1,
          out: "",
        });
      }
      await expect(ask(["wait", "nothing"])).resolves.toMatchObject({
        code: 1,
      });
    });
  });
});
