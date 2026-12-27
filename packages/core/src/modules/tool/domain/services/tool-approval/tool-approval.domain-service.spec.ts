import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import type { ToolHelper } from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const approvals = new ToolApprovalDomainService();

function helper(path: string, content = `${path}\n`): ToolHelper {
  return { path, read: { kind: "text", content } };
}

describe("ToolApprovalDomainService", () => {
  it("keeps a trust of its own for a tool, apart from a script of a flow", () => {
    expect(approvals.scriptOf("videos/search")).toBe("tool:videos/search");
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

  it("is the script alone when it has no helper", () => {
    expect(approvals.textOf("print(1)\n", [])).toBe("print(1)\n");
  });

  it("puts each helper below the script, under its path", () => {
    expect(
      approvals.textOf("run()\n", [
        helper("_a.py", "a = 1\n"),
        helper("videos/_b.py", "b = 1"),
      ]),
    ).toBe("run()\n\n--- _a.py\na = 1\n\n--- videos/_b.py\nb = 1");
  });

  it("composes for several scripts with the same helpers what it composes for each", () => {
    const helpers = [
      helper("_a.py", "a = 1\n----\n"),
      helper("videos/_b.py", "b = 1"),
    ];
    const textOf = approvals.textWith(helpers);

    expect(
      ["run()", "x\n--------\ny", "z\n-----", "run()"].map((script) =>
        textOf(script),
      ),
    ).toEqual([
      "run()\n----- _a.py\na = 1\n----\n\n----- videos/_b.py\nb = 1",
      "x\n--------\ny\n--------- _a.py\na = 1\n----\n\n--------- videos/_b.py\nb = 1",
      "z\n-----\n------ _a.py\na = 1\n----\n\n------ videos/_b.py\nb = 1",
      "run()\n----- _a.py\na = 1\n----\n\n----- videos/_b.py\nb = 1",
    ]);
    expect(approvals.textWith([])("a\n---\n")).toBe("a\n---\n\n----");
  });

  it("changes when a helper changes, comes, goes or moves", () => {
    const texts = [
      approvals.textOf("run()", [helper("_a.py", "a = 1")]),
      approvals.textOf("run()", [helper("_a.py", "a = 2")]),
      approvals.textOf("run()", [helper("_b.py", "a = 1")]),
      approvals.textOf("run()", [helper("_a.py", "a = 1"), helper("_b.py")]),
      approvals.textOf("run()", []),
    ];
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("says what it cannot show, with a digest that follows its content", () => {
    expect(
      approvals.textOf("run()", [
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
        "run()",
        "--- _data.bin",
        "--- not shown: not UTF-8 text, sha256 abc",
        "--- _out.py",
        "--- not shown: a symbolic link out of the tools folder",
      ].join("\n"),
    );
  });

  it("never gives one text to two sets of files", () => {
    const composed = approvals.textOf("run()", [helper("_a.py", "a = 1")]);
    expect(approvals.textOf(composed, [])).not.toBe(composed);

    const inScript = approvals.textOf("x\n--- _a.py\ny", [
      helper("_a.py", "z"),
    ]);
    const inHelper = approvals.textOf("x", [
      helper("_a.py", "y\n--- _a.py\nz"),
    ]);
    expect(inScript).not.toBe(inHelper);
    expect(
      approvals.textOf("run()", [
        helper("_a.py", "--- not shown: not UTF-8 text, sha256 abc"),
      ]),
    ).not.toBe(
      approvals.textOf("run()", [
        {
          path: "_a.py",
          read: { kind: "hidden", why: "not-text", sha256: "abc" },
        },
      ]),
    );
  });

  it("writes a path that holds a line break on one line", () => {
    expect(approvals.textOf("run()", [helper("_a\n--- _b.py", "")])).toBe(
      "run()\n--- _a\\n--- _b.py\n",
    );
  });
});
