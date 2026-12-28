import { FAKE_CLAUDE_CODE } from "@repo/core/test-utils/agent-provider-testing";
import {
  type FakeReporting,
  fakeReportingOf,
} from "@repo/core/test-utils/problem-report-testing";
import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000e001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000e001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const REPORT = ["report", "create", "The sidebar flickers"];
const WRITTEN = JSON.stringify({
  title: "Sidebar flickers on hover",
  type: "Bug",
  steps: "Hover a task.",
  expected: "It stays still.",
  lead: null,
  queries: ["sidebar", "flicker", "hover"],
});

describe("the report command", () => {
  let bed: CommandBed;
  let tracker: FakeReporting["tracker"];
  let claude: FakeReporting["claude"];

  beforeEach(async () => {
    bed = await bootCommands();
    ({ claude, tracker } = fakeReportingOf(bed.app));
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Fix" });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("has Claude write it as the app does, and publishes what it showed", async () => {
    claude.answerPrints({ kind: "answered", text: WRITTEN });
    const published = await bed.run(REPORT, { tty: true, answer: "y" });
    expect(published).toMatchObject({
      exit: 0,
      out: expect.stringContaining("Published: https://"),
      err: expect.stringContaining("Title: Sidebar flickers on hover"),
    });
    expect(tracker.created[0]?.title).toContain("Sidebar flickers on hover");
  });

  it("publishes no words of Claude that nobody read", async () => {
    claude.answerPrints({ kind: "answered", text: WRITTEN });
    await expect(bed.run([...REPORT, "--yes"])).resolves.toMatchObject({
      exit: 0,
    });
    expect(tracker.created[0]?.title).toContain("The sidebar flickers");
  });

  it("keeps the words of the person when asked to, or when Claude cannot", async () => {
    claude.answerPrints({ kind: "answered", text: WRITTEN });
    const inTerminal = { tty: true, answer: "y" };
    const own = await bed.run([...REPORT, "--as-is"], inTerminal);
    expect(own.err).toContain("Title: The sidebar flickers");
    expect(own.err).not.toContain("Claude");
    claude.answerPrints(null);
    const alone = await bed.run(REPORT, inTerminal);
    expect(alone.err).toContain("these are your own words");
    expect(alone.err).toContain("Title: The sidebar flickers");
  });

  it("keeps the words of the person, without naming an agent, when none can write", async () => {
    claude.replace({ ...FAKE_CLAUDE_CODE, executable: false });
    const alone = await bed.run(REPORT, { tty: true, answer: "y" });
    expect(alone.err).toContain("Title: The sidebar flickers");
    expect(alone.err).not.toMatch(/writes it from your words|could not write/u);
  });

  it("keeps the words an agent wrote", async () => {
    claude.answerPrints({ kind: "answered", text: WRITTEN });
    await bed.run(REPORT, { actor: AGENT });
    const [question] = bed.questions.open();
    expect(JSON.stringify(question)).toContain("The sidebar flickers");
    expect(JSON.stringify(question)).not.toContain("on hover");
  });

  it("prints the report a question asks about, and says yes only once it was read", async () => {
    await bed.run(REPORT, { actor: AGENT });
    const id = bed.questions.open()[0]?.id ?? "";
    const shown = await bed.run(["question", "show", id]);
    expect(shown.out).toContain("Title: The sidebar flickers");
    expect(shown.out).toContain("### What happened\n\nThe sidebar flickers");

    const yes = ["question", "answer", id, "yes"];
    await expect(bed.run(yes)).resolves.toMatchObject({
      exit: 2,
      err: expect.stringMatching(
        /Title: The sidebar flickers[^]+add --yes\.\nTry: verdikt question show \w{4}$/u,
      ),
    });
    await expect(
      bed.run(yes, { tty: true, answer: "n" }),
    ).resolves.toMatchObject({ exit: 1 });
    expect(tracker.created).toEqual([]);
    await expect(
      bed.run(yes, { tty: true, answer: "y" }),
    ).resolves.toMatchObject({ exit: 0 });
    expect(tracker.created).toHaveLength(1);
  });

  it("publishes nothing with gh when the preferences say so, and gives the form", async () => {
    await bed.run(["preference", "set", "report-posts-with-gh", "off"]);
    await expect(
      bed.run([...REPORT, "--as-is", "--yes"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Your preferences publish a report in the browser[^\n]+\n\nOpen this address/u,
      ),
    });
    expect(tracker.created).toEqual([]);
  });

  it("takes a session only for its diagnostics", async () => {
    await expect(
      bed.run([...REPORT, "--session", "e001"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("add --diagnostics"),
    });
  });
});
