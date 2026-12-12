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

  it("says which parts Claude wrote", () => {
    const report = new ProblemReportVO({
      title: "It broke",
      type: "Bug",
      sections: [{ kind: "writing", text: "It broke" }],
    });

    expect(report.body).toContain(
      "### Steps to reproduce\n\n_Added by Claude._\n\nIt broke\n",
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
});
