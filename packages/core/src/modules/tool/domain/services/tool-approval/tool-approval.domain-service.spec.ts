import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import type { ToolHelper } from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const PATH = "search.py";

const approvals = new ToolApprovalDomainService();

function helper(path: string, content = `${path}\n`): ToolHelper {
  return { path, read: { kind: "text", content } };
}

function packages(path: string): ToolHelper {
  return { path, read: { kind: "hidden", why: "packages", sha256: null } };
}

function textOf(content: string, helpers: readonly ToolHelper[]): string {
  return approvals.textOf({ path: PATH, content }, helpers);
}

const CHANGES = { " ": "same", "+": "added", "-": "removed" } as const;

function closedOf(texts: readonly string[]) {
  let before = 0;
  let after = 0;
  const lines = texts.map((line) => {
    const change = CHANGES[line.charAt(0) as keyof typeof CHANGES];
    if (change !== "added") before += 1;
    if (change !== "removed") after += 1;
    return {
      change,
      before: change === "added" ? null : before,
      after: change === "removed" ? null : after,
      text: line.slice(1),
      line,
    };
  });
  return approvals.closed({ lines });
}

function shown(texts: readonly string[]): string[] {
  return closedOf(texts)?.lines.map(({ line }) => line) ?? [];
}

describe("ToolApprovalDomainService", () => {
  it("keeps a trust of its own for a tool, apart from a script of a flow", () => {
    expect(approvals.scriptOf("videos/search")).toBe("tool:videos/search");
  });

  it("reads the name of a tool back from what is trusted, and nothing from a script of a flow", () => {
    expect(approvals.nameOf("tool:videos/search")).toBe("videos/search");
    expect(approvals.nameOf(".verdikt/scripts/context.sh")).toBeNull();
  });

  it("takes the helpers of the folder of a script and of the folders above", () => {
    const helpers = [
      helper("videos/short/_far.py"),
      helper("videos/_client.py"),
      helper("clients/_api.py"),
      helper("_lib/deep/http.py"),
      helper("_root.py"),
      helper("videos/_lib/short/x.py"),
    ];
    const byFolder = approvals.byFolder(helpers);

    expect(
      approvals.helpersOf("videos/search.py", byFolder).map(({ path }) => path),
    ).toEqual([
      "_lib/deep/http.py",
      "_root.py",
      "videos/_client.py",
      "videos/_lib/short/x.py",
    ]);
    expect(
      approvals.helpersOf("stats.py", byFolder).map(({ path }) => path),
    ).toEqual(["_lib/deep/http.py", "_root.py"]);
  });

  it("names the file of the script, which says what runs it", () => {
    expect(textOf("print(1)\n", [])).toBe("--- search.py\nprint(1)\n");
    expect(
      approvals.textOf({ path: "search.sh", content: "print(1)\n" }, []),
    ).toBe("--- search.sh\nprint(1)\n");
  });

  it("reads the script back from its text, and one approved before it named its file", () => {
    const script = "# Search.\nprint(1)\n";

    expect(approvals.scriptIn(textOf(script, []))).toBe(script);
    expect(approvals.scriptIn(textOf("a\n----\n", []))).toBe("a\n----\n");
    expect(approvals.scriptIn(script)).toBe(script);
  });

  it("puts each helper below the script, under its path", () => {
    expect(
      textOf("run()\n", [
        helper("_a.py", "a = 1\n"),
        helper("videos/_b.py", "b = 1"),
      ]),
    ).toBe(
      "--- search.py\nrun()\n\n--- _a.py\na = 1\n\n--- videos/_b.py\nb = 1",
    );
  });

  it("composes for several scripts with the same helpers what it composes for each", () => {
    const helpers = [
      helper("_a.py", "a = 1\n----\n"),
      helper("videos/_b.py", "b = 1"),
    ];
    const withHelpers = approvals.textWith(helpers);

    expect(
      ["run()", "x\n--------\ny", "z\n-----", "run()"].map((script) =>
        withHelpers({ path: PATH, content: script }),
      ),
    ).toEqual([
      "----- search.py\nrun()\n----- _a.py\na = 1\n----\n\n----- videos/_b.py\nb = 1",
      "--------- search.py\nx\n--------\ny\n--------- _a.py\na = 1\n----\n\n--------- videos/_b.py\nb = 1",
      "------ search.py\nz\n-----\n------ _a.py\na = 1\n----\n\n------ videos/_b.py\nb = 1",
      "----- search.py\nrun()\n----- _a.py\na = 1\n----\n\n----- videos/_b.py\nb = 1",
    ]);
    expect(textOf("a\n---\n", [])).toBe("---- search.py\na\n---\n");
    expect(approvals.scriptIn(textOf("--- a\nb\n", []))).toBe("--- a\nb\n");
  });

  it("changes when a helper changes, comes, goes or moves", () => {
    const texts = [
      textOf("run()", [helper("_a.py", "a = 1")]),
      textOf("run()", [helper("_a.py", "a = 2")]),
      textOf("run()", [helper("_b.py", "a = 1")]),
      textOf("run()", [helper("_a.py", "a = 1"), helper("_b.py")]),
      textOf("run()", []),
    ];
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("says what it cannot show, with a digest that follows its content", () => {
    expect(
      textOf("run()", [
        {
          path: "_data.bin",
          read: { kind: "hidden", why: "not-text", sha256: "abc" },
        },
        {
          path: "_out.py",
          read: { kind: "hidden", why: "link", sha256: null },
        },
      ]),
    ).toBe(
      [
        "--- search.py",
        "run()",
        "--- _data.bin",
        "--- not shown: not UTF-8 text, sha256 abc",
        "--- _out.py",
        "--- not shown: a symbolic link out of the tools folder",
      ].join("\n"),
    );
  });

  it("names the folders of packages beside and above a script, which are no helper", () => {
    const found = approvals.helpersOf(
      "videos/search.ts",
      approvals.byFolder([
        packages("node_modules"),
        packages("videos/node_modules"),
        packages("_lib/node_modules"),
        packages("clients/node_modules"),
        packages("videos/short/node_modules"),
        helper("_api.ts"),
      ]),
    );

    expect(found.map(({ path }) => path).toSorted()).toEqual([
      "_api.ts",
      "_lib/node_modules",
      "node_modules",
      "videos/node_modules",
    ]);
    expect(approvals.ownFilesIn(found)).toEqual(["_api.ts"]);
    expect(textOf("run()", [packages("node_modules")])).toBe(
      [
        "--- search.py",
        "run()",
        "--- node_modules",
        "--- not shown: a folder of installed packages, which can change without asking again",
      ].join("\n"),
    );
  });

  it("never gives one text to two sets of files", () => {
    const composed = textOf("run()", [helper("_a.py", "a = 1")]);
    expect(textOf(composed, [])).not.toBe(composed);

    const inScript = textOf("x\n--- _a.py\ny", [helper("_a.py", "z")]);
    const inHelper = textOf("x", [helper("_a.py", "y\n--- _a.py\nz")]);
    expect(inScript).not.toBe(inHelper);
    expect(
      textOf("run()", [
        helper("_a.py", "--- not shown: not UTF-8 text, sha256 abc"),
      ]),
    ).not.toBe(
      textOf("run()", [
        {
          path: "_a.py",
          read: { kind: "hidden", why: "not-text", sha256: "abc" },
        },
      ]),
    );
  });

  it.each([
    { path: "search.py", content: "import json", loads: false },
    { path: "search.py", content: "open('../data.json')", loads: true },
    { path: "videos/search.py", content: "open('../data.json')", loads: false },
    { path: "videos/search.py", content: "cd ../..", loads: true },
    { path: "videos/search.py", content: "cd ../../lib", loads: true },
    { path: "videos/search.py", content: "print('.../a')", loads: false },
    {
      path: "videos/search.py",
      content: "import a from '../a'; import b from '../b'",
      loads: false,
    },
  ])(
    "tells whether $path with $content loads from out of the tools",
    ({ path, content, loads }) => {
      expect(
        approvals.reachOf({ path, real: path, content, helpers: [] }),
      ).toEqual({ holdsMore: false, loadsOutside: loads });
    },
  );

  it("tells that a helper, or the real folder of a linked script, leads out of the tools", () => {
    const climbs = "../lib/x";
    expect(
      approvals.reachOf({
        path: "videos/search.py",
        real: "search.py",
        content: climbs,
        helpers: [],
      }),
    ).toEqual({ holdsMore: false, loadsOutside: true });
    expect(
      approvals.reachOf({
        path: "videos/search.py",
        real: "videos/search.py",
        content: "",
        helpers: [helper("videos/_a.py", climbs), helper("_b.py", climbs)],
      }),
    ).toEqual({ holdsMore: true, loadsOutside: true });
  });

  it("writes a path that holds a line break on one line", () => {
    expect(textOf("run()", [helper("_a\n--- _b.py", "")])).toBe(
      "--- search.py\nrun()\n--- _a\\n--- _b.py\n",
    );
  });

  it("numbers what changed from the first line of the script, without the line that names it", () => {
    const lines = [
      { change: "same", before: 1, after: 1, text: "--- search.py" },
      { change: "removed", before: 2, after: null, text: "one()" },
      { change: "added", before: null, after: 2, text: "two()" },
      { change: "same", before: 3, after: 3, text: "end()" },
    ] as const;

    expect(approvals.closed({ added: 1, lines: [...lines] })).toEqual({
      added: 1,
      lines: [
        { change: "removed", before: 1, after: null, text: "one()" },
        { change: "added", before: null, after: 1, text: "two()" },
        { change: "same", before: 2, after: 2, text: "end()" },
      ],
      files: ["search.py"],
    });
  });

  it("keeps in what changed the line that names a script when its name changed", () => {
    const lines = [
      { change: "removed", before: 1, after: null, text: "--- search.py" },
      { change: "added", before: null, after: 1, text: "--- search.ts" },
      { change: "same", before: 2, after: 2, text: "run()" },
    ] as const;

    expect(approvals.closed({ lines: [...lines] })).toEqual({
      lines,
      files: ["search.ts", "search.py"],
    });
    expect(approvals.closed(null)).toBeNull();
  });

  it("shows of what changed the files that changed, without the empty lines between them", () => {
    expect(
      shown([
        " --- search.py",
        "-one()",
        "+two()",
        " ",
        " --- _a.py",
        " a = 1",
        " ",
        " --- _b.py",
        "-b = 1",
        "+b = 2",
      ]),
    ).toEqual(["-one()", "+two()", " --- _b.py", "-b = 1", "+b = 2"]);
  });

  it("names the helper that changed when the script did not", () => {
    expect(
      shown([
        " --- search.py",
        " run()",
        " --- _data.bin",
        "---- not shown: not UTF-8 text, sha256 a",
        "+--- not shown: not UTF-8 text, sha256 b",
      ]),
    ).toEqual([
      " --- _data.bin",
      "---- not shown: not UTF-8 text, sha256 a",
      "+--- not shown: not UTF-8 text, sha256 b",
    ]);
  });

  it("keeps in what changed an empty line of the script, at its end or above dashes of its own", () => {
    expect(
      shown([
        " ---- search.py",
        "-one()",
        "+two()",
        " ",
        " --- a title",
        " run()",
        " ",
        " ",
        " ---- _a.py",
      ]),
    ).toEqual(["-one()", "+two()", " ", " --- a title", " run()", " "]);
  });

  it("keeps in what changed an empty line that came or went, and a helper that came", () => {
    const title = " --- search.py";

    expect(shown([title, " run()", "+", " --- _a.py"])).toEqual([
      " run()",
      "+",
    ]);
    expect(shown([title, " run()", "-", " --- _a.py"])).toEqual([
      " run()",
      "-",
    ]);
    expect(shown([title, " run()", " ", "+--- _a.py", "+a = 1"])).toEqual([
      " run()",
      " ",
      "+--- _a.py",
      "+a = 1",
    ]);
  });

  it.each([
    {
      name: "the script only",
      lines: [" --- search.py", "-one()", "+two()", " ", " --- _a.py", " a"],
      files: ["search.py"],
    },
    {
      name: "one helper only",
      lines: [
        " --- search.py",
        " run()",
        " ",
        " --- _a.py",
        "-a",
        "+b",
        " ",
        " --- _b.py",
        " b",
      ],
      files: ["_a.py"],
    },
    {
      name: "the script and a helper",
      lines: [" --- search.py", "-one()", "+two()", " --- _a.py", "-a", "+b"],
      files: ["search.py", "_a.py"],
    },
    {
      name: "a helper that was removed",
      lines: [" --- search.py", " run()", "-", "---- _a.py", "-a"],
      files: ["_a.py"],
    },
    {
      name: "a helper that came between two others",
      lines: [
        " --- search.py",
        " run()",
        "+",
        "+--- _a.py",
        "+a",
        " ",
        " --- _b.py",
        " b",
      ],
      files: ["_a.py"],
    },
    {
      name: "a helper that was renamed",
      lines: [
        " --- search.py",
        " run()",
        " ",
        "---- _a.py",
        "+--- _b.py",
        " a",
      ],
      files: ["_b.py", "_a.py"],
    },
    {
      name: "a script whose longer dashes change the line that names each file",
      lines: [
        "---- search.py",
        "+---- search.py",
        "+--- a title",
        " run()",
        "---- _a.bin",
        "---- not shown: not UTF-8 text, sha256 a",
        "+---- _a.bin",
        "+---- not shown: not UTF-8 text, sha256 a",
      ],
      files: ["search.py"],
    },
    {
      name: "an empty line at the end of a script above a helper",
      lines: [" --- search.py", " run()", "+", " --- _a.py", " a"],
      files: ["search.py"],
    },
  ])("names the files that changed: $name", ({ lines, files }) => {
    expect(closedOf(lines)?.files).toEqual(files);
  });
});
