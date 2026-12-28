import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { IssueFormVO } from "@repo/core/modules/problem-report/domain/issue-form/issue-form.vo";
import type { ReportType } from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import { ProblemReportVO } from "@repo/core/modules/problem-report/domain/problem-report/problem-report.vo";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const TEMPLATES = fileURLToPath(
  new URL("../../../../../../../.github/ISSUE_TEMPLATE", import.meta.url),
);
const DIAGNOSTICS = "```text\nVersions\n```";
const MARKER = "<!-- verdikt:from-app -->";
const LIMIT = 6000;

function report(words: string, diagnostics: string | null = DIAGNOSTICS) {
  return ProblemReportVO.draft({ words, diagnostics });
}

function linkOf(of: ProblemReportVO) {
  return new IssueFormVO({
    title: of.title,
    type: of.type,
    writer: of.rendered.writer,
    sections: of.sections,
  }).link;
}

function paramsOf(of: ProblemReportVO): Record<string, string> {
  return Object.fromEntries(new URL(linkOf(of).url).searchParams);
}

describe("IssueFormVO", () => {
  it("fills the bug form, the marker and the diagnostics in its logs", () => {
    const link = linkOf(report("It broke & died."));

    expect(link.url).toMatch(
      /^https:\/\/github\.com\/verdikt-sh\/verdikt\/issues\/new\?template=bug\.yml&/u,
    );
    expect(link.overflow).toBeNull();
    expect(Object.fromEntries(new URL(link.url).searchParams)).toEqual({
      template: "bug.yml",
      title: "It broke & died",
      "what-happened": "It broke & died.",
      logs: `### Diagnostics\n\n_Added by Verdikt._\n\n${DIAGNOSTICS}\n\n${MARKER}`,
    });
  });

  it("puts everything in the first field of the feature form, which has no logs", () => {
    expect(paramsOf(report("Let me sort.").as("Feature"))).toEqual({
      template: "feature.yml",
      title: "Let me sort",
      problem: `Let me sort.\n\n### Diagnostics\n\n_Added by Verdikt._\n\n${DIAGNOSTICS}\n\n${MARKER}`,
    });
  });

  it.each<ReportType>(["Bug", "Feature"])(
    "names only fields the %s form has",
    (type) => {
      const { template, title, ...fields } = paramsOf(report("It").as(type));
      const form: unknown = parse(
        readFileSync(join(TEMPLATES, template ?? ""), "utf8"),
      );
      expect(title).toBe("It");
      expect(form).toMatchObject({
        type,
        body: expect.arrayContaining(
          Object.keys(fields).map((id) => expect.objectContaining({ id })),
        ),
      });
    },
  );

  it.each<[ReportType, string, string]>([
    ["Bug", "short", "Logs or screenshots"],
    ["Bug", "é".repeat(LIMIT), "What happened"],
    ["Feature", "short", "What you are trying to do"],
    ["Feature", "é".repeat(LIMIT), "What you are trying to do"],
  ])(
    "names the field of the %s form the overflow goes under",
    (...[type, words, field]) => {
      const { pasteUnder } = linkOf(report(words, "x".repeat(LIMIT)).as(type));
      const form = readFileSync(
        join(TEMPLATES, type === "Bug" ? "bug.yml" : "feature.yml"),
        "utf8",
      );

      expect(pasteUnder).toBe(field);
      expect(form).toContain(`label: ${field}\n`);
    },
  );

  it("keeps the diagnostics in the address up to the limit, and hands them over past it", () => {
    const short = linkOf(report("It broke", ""));
    const room = LIMIT - short.url.length;
    const fits = linkOf(report("It broke", "x".repeat(room)));
    const over = linkOf(report("It broke", "x".repeat(room + 1)));

    expect(fits.url).toHaveLength(LIMIT);
    expect(fits.overflow).toBeNull();
    expect(over.overflow).toBe(
      `### Diagnostics\n\n_Added by Verdikt._\n\n${"x".repeat(room + 1)}`,
    );
    expect(new URL(over.url).searchParams.get("logs")).toBe(MARKER);
    expect(new URL(over.url).searchParams.get("what-happened")).toBe(
      "It broke",
    );
  });

  it.each<ReportType>(["Bug", "Feature"])(
    "hands the words of a %s over too when they alone are too long",
    (type) => {
      const words = `It broke. ${"é".repeat(LIMIT)}`;
      const link = linkOf(report(words).as(type));

      expect(link.url.length).toBeLessThan(LIMIT);
      expect(link.url).toContain(encodeURIComponent("verdikt:from-app"));
      expect(link.overflow).toContain(words);
      expect(link.overflow).toContain(DIAGNOSTICS);
    },
  );
});
