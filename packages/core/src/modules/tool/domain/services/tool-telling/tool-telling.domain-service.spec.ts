import { ToolCommentDomainService } from "@repo/core/modules/tool/domain/services/tool-comment/tool-comment.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import {
  type EndedCall,
  type ToldTool,
  ToolTellingDomainService,
} from "@repo/core/modules/tool/domain/services/tool-telling/tool-telling.domain-service";
import { ToolValuesDomainService } from "@repo/core/modules/tool/domain/services/tool-values/tool-values.domain-service";
import { describe, expect, it } from "vitest";

const telling = new ToolTellingDomainService();
const headers = new ToolHeaderDomainService(
  new ToolCommentDomainService(),
  new ToolValuesDomainService(),
);
const NO_LOG = { lines: [], printed: 0 };
const ENDED: EndedCall = {
  name: "go",
  status: "passed",
  exitCode: 0,
  failure: null,
  outputs: [],
};

function tool(name: string, ...lines: string[]): ToldTool {
  return { name, header: headers.read(lines.join("\n")), problem: null };
}

function broken(name: string, line: number | null): ToldTool {
  return { ...tool(name), problem: { reason: "It is not text.", line } };
}

function ended(call: Partial<EndedCall>, texts: readonly string[] = []) {
  return telling.ended(
    { ...ENDED, ...call },
    {
      lines: texts.map((text, at) => ({
        n: at + 1,
        stream: "err" as const,
        text,
      })),
      printed: texts.length,
    },
  );
}

function output(name: string, value: string | null) {
  return { name, value, isText: true, isCut: false };
}

function typed(name: string, value: string | null) {
  return { ...output(name, value), isText: false };
}

describe("ToolTellingDomainService", () => {
  it("gathers the tools by folder, and cuts a long one", () => {
    const many = Array.from({ length: 14 }, (_, at) =>
      tool(`many/t${String(at)}`),
    );

    const [first, second, ...rest] = telling
      .folders([tool("alone"), ...many])
      .split("\n");

    expect(first).toBe("./     alone");
    expect(second).toMatch(/^many\/ {2}t0, .*, t11 and 2 more$/u);
    expect(rest).toEqual([]);
    expect(telling.folders([])).toBe("This project has no tool yet.");
  });

  it("says in a list why a tool cannot run", () => {
    expect(telling.within([broken("a/b", 3)], ["a"])).toBe(
      "a/b    Cannot run. Line 3: It is not text.",
    );
    expect(telling.within([tool("ab/c")], ["a"])).toBeNull();
  });

  it("writes each kind of input the way it is passed", () => {
    expect(
      telling.example(
        tool(
          "go",
          "# Go.",
          "# inputs:",
          "#   to: { type: choice, options: [test, prod], required: true }",
          "#   dry: { type: switch }",
        ),
      ),
    ).toBe(
      'Run it with: "$VERDIKT_COMMAND" tool run go --to <test|prod> [--dry]',
    );
    expect(telling.example(tool("go"))).toBe(
      'Run it with: "$VERDIKT_COMMAND" tool run go [<argument>...]',
    );
  });

  it("tells about the secrets, the question and the time of a tool", () => {
    const said = telling.details(
      tool(
        "go",
        "# Go.",
        "# secrets: [A_KEY]",
        "# confirm: once",
        "# timeout: 2m",
      ),
    );

    expect(said).toContain("Secrets: A_KEY. Verdikt gives them to the tool.");
    expect(said).toContain("asks the user before its first run in a task.");
    expect(said).toContain("It is stopped after 2 minutes.");
    expect(telling.checked(tool("go", "# Go.", "# secrets: [A_KEY]"))).toBe(
      "0 inputs, 1 secret. No problem.",
    );
  });

  it("prints several outputs as JSON, each of the type the tool gave", () => {
    const { out } = ended({
      outputs: [
        typed("count", "3"),
        typed("list", "[1, 2]"),
        output("version", "1.10"),
        output("text", 'a "b"'),
        typed("none", null),
        { ...typed("cut", "[1, 2"), isCut: true },
        output("word", "null"),
      ],
    });

    expect(JSON.parse(out)).toEqual({
      count: 3,
      list: [1, 2],
      version: "1.10",
      cut: "[1, 2",
      text: 'a "b"',
      none: null,
      word: "null",
    });
  });

  it("says that an output is cut", () => {
    expect(
      ended({ outputs: [{ ...output("result", "abc"), isCut: true }] }),
    ).toEqual({
      out: "abc",
      err: "result is longer than 64 KiB: only its start is shown.",
    });
  });

  it("keeps the end of a long log, and counts what it leaves out", () => {
    const { err } = ended(
      {},
      Array.from({ length: 130 }, (_, at) => `line ${String(at)}`),
    );

    expect(err.split("\n")).toHaveLength(101);
    expect(err).toMatch(/^\(30 earlier lines left out\)\nline 30\n/u);
  });

  it.each<{ call: Partial<EndedCall>; err: string }>([
    {
      call: { status: "refused", failure: "You chose not to run it." },
      err: "You chose not to run it.",
    },
    {
      call: { status: "failed", exitCode: null, failure: "A_KEY is missing." },
      err: "A_KEY is missing.",
    },
    {
      call: { status: "failed", exitCode: 4 },
      err: "go failed with exit code 4.",
    },
    { call: { status: "failed", exitCode: null }, err: "go failed." },
  ])("says why a call did not pass: $err", ({ call, err }) => {
    expect(telling.ended({ ...ENDED, ...call }, NO_LOG)).toEqual({
      out: "",
      err,
    });
  });
});
