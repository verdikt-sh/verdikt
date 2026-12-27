import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import { describe, expect, it } from "vitest";

const names = new ToolNameDomainService();

describe("ToolNameDomainService", () => {
  it.each([
    ["videos/search.py", "videos/search"],
    ["stats.sh", "stats"],
    ["Reports/Publish_All.mjs", "Reports/Publish_All"],
    ["videos/v1.2.ts", "videos/v1.2"],
    ["clients/find", "clients/find"],
  ])("names %s by its path", (path, name) => {
    expect(names.nameOf(path)).toBe(name);
  });

  it.each([
    ["videos/search.py", "script"],
    ["videos/search.mjs", "script"],
    ["videos/search.PY", "script"],
    ["videos/search", "maybe-script"],
    ["README.md", "maybe-script"],
    ["videos/common.cjs", "module"],
    ["videos/common.bash", "module"],
    ["videos/fast.cpython-314-darwin.so", "module"],
    ["videos/_client.py", "helper"],
    ["_lib/http.py", "helper"],
    ["_lib/deep/data.json", "helper"],
    ["_lib/.settings", "helper"],
    [".git/hook.sh", "ignored"],
    ["videos/.draft.py", "ignored"],
    ["node_modules", "packages"],
    ["videos/node_modules", "packages"],
    ["_lib/node_modules", "packages"],
    ["Node_Modules", "packages"],
    ["node_modules/left-pad/index.js", "ignored"],
    ["node_modules/a/node_modules", "ignored"],
    [".cache/node_modules", "ignored"],
    ["_lib/__pycache__/http.cpython-313.pyc", "ignored"],
    ["_lib/.DS_Store", "ignored"],
  ])("reads %s as %s", (path, kind) => {
    expect(names.kindOf(path)).toBe(kind);
  });

  it("finds the names two files share", () => {
    expect(
      names.sharedNames(["a/x.py", "a/x.sh", "a/y.py", "b/x.py", "a/x"]),
    ).toEqual(new Map([["a/x", ["a/x", "a/x.py", "a/x.sh"]]]));
  });

  it.each([
    ["new/client", true],
    ["edit", true],
    ["news/today", false],
    ["clients/new", false],
  ])("tells whether %s takes the address of a page", (name, reserved) => {
    expect(names.isReserved(name)).toBe(reserved);
  });

  it.each([
    ["clients/search", true],
    ["clients/eu/search-2", true],
    ["search", false],
    ["Clients/Search", false],
    ["clients/two words", false],
    ["clients/search.py", false],
    ["clients/_helper", false],
    ["clients/-x", false],
    ["../clients", false],
    ["clients/", false],
    ["news/today", true],
    ["new/client", false],
    ["edit/client", false],
    [`clients/${"a".repeat(56)}`, true],
    [`clients/${"a".repeat(57)}`, false],
  ])("tells whether %s can be the name of a new tool", (name, can) => {
    expect(names.canBeNew(name)).toBe(can);
  });
});
