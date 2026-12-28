import { ProblemReportVO } from "@repo/core/modules/problem-report/domain/problem-report/problem-report.vo";
import { describe, expect, it } from "vitest";

const DIAGNOSTICS = "```text\nVersions:\n  Verdikt: 0.3.0\n```\n";

function drafted(words: string, diagnostics: string | null = DIAGNOSTICS) {
  return ProblemReportVO.draft({ words, diagnostics });
}

describe("ProblemReportVO", () => {
  it("assembles the words and the diagnostics, marked as sent from the app", () => {
    expect(drafted("The terminal froze.\n\nTwice.").body).toBe(
      [
        "### What happened",
        "",
        "The terminal froze.",
        "",
        "Twice.",
        "",
        "### Diagnostics",
        "",
        "_Added by Verdikt._",
        "",
        "```text",
        "Versions:",
        "  Verdikt: 0.3.0",
        "```",
        "",
        "<!-- verdikt:from-app -->",
        "",
      ].join("\n"),
    );
  });

  it("leaves the diagnostics out when there are none", () => {
    expect(drafted("It broke", null).body).toBe(
      "### What happened\n\nIt broke\n\n<!-- verdikt:from-app -->\n",
    );
  });

  it("changes only the heading of the words for a feature", () => {
    const bug = drafted("It broke");

    expect(bug.as("Feature").body).toBe(
      bug.body.replace("### What happened", "### What you are trying to do"),
    );
    expect(bug.as("Feature").title).toBe(bug.title);
  });

  it("keeps diagnostics that hold a code fence inside their own block", () => {
    const text = "````text\n```\nnot the end\n````\n";

    expect(drafted("It broke", text).body).toContain(
      "````text\n```\nnot the end\n````\n\n<!-- verdikt:from-app -->\n",
    );
  });

  it.each([
    ["the agent that wrote", { writer: "Codex", note: "_Added by Codex._" }],
    ["an unknown agent", { writer: null, note: "_Added by an agent._" }],
  ])("says %s added a part", (_case, { writer, note }) => {
    const report = new ProblemReportVO({
      title: "It broke",
      type: "Bug",
      writer,
      sections: [{ kind: "writing", text: "It broke" }],
    });

    expect(report.body).toContain(
      `### Steps to reproduce\n\n${note}\n\nIt broke\n`,
    );
  });

  it.each([
    [
      "a sentence",
      { words: "The app froze. I had to quit.", title: "The app froze" },
    ],
    [
      "a question",
      { words: "Why is it slow? It is.", title: "Why is it slow?" },
    ],
    ["a line", { words: "  The app froze\nI quit.", title: "The app froze" }],
    ["a version number", { words: "0.3.0 froze. Help.", title: "0.3.0 froze" }],
    ["a lone dot", { words: ".", title: "." }],
    ["everything", { words: "It broke", title: "It broke" }],
  ])("takes %s as the title", (_case, { words, title }) => {
    expect(drafted(words).title).toBe(title);
  });

  it("cuts a long title at a word", () => {
    const { title } = drafted(
      "When I open the terminal of a task that has been put down for a few days nothing at all shows up",
    );

    expect(title).toBe(
      "When I open the terminal of a task that has been put down for a few days…",
    );
  });

  it("cuts a title without a space at its length", () => {
    expect(drafted("x".repeat(100)).title).toBe(`${"x".repeat(79)}…`);
  });

  it("adds what Claude wrote and the duplicates before the diagnostics, under the user's words", () => {
    const report = drafted("It broke")
      .written({
        title: " Terminal freezes ",
        type: "Feature",
        steps: " Open a task ",
        expected: " It shows ",
        lead: " The host died ",
        writer: "Codex",
      })
      .withDuplicates([12, 40]);

    expect(report.title).toBe("Terminal freezes");
    expect(report.type).toBe("Feature");
    expect(report.rendered.writer).toBe("Codex");
    expect(report.sections).toEqual([
      { kind: "words", text: "It broke" },
      {
        kind: "writing",
        text: "Open a task\n\nExpected: It shows\n\nLead: The host died",
      },
      { kind: "duplicates", text: "- #12\n- #40" },
      { kind: "diagnostics", text: DIAGNOSTICS.trim() },
    ]);
  });

  it("adds no section for what Claude left blank, nor for no duplicate", () => {
    const report = drafted("It broke", null)
      .written({
        title: "It broke",
        type: "Bug",
        steps: " ",
        expected: "",
        lead: " ",
        writer: "Codex",
      })
      .withDuplicates([]);

    expect(report.sections).toEqual([{ kind: "words", text: "It broke" }]);
  });

  it("refuses a blank title", () => {
    expect(() => drafted(" ")).toThrow("needs a title");
  });
});
