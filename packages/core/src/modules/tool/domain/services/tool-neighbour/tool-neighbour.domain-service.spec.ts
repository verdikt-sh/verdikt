import { ToolNeighbourDomainService } from "@repo/core/modules/tool/domain/services/tool-neighbour/tool-neighbour.domain-service";
import type { ToolHelper } from "@repo/core/modules/tool/domain/tool/tool.types";
import { describe, expect, it } from "vitest";

const neighbours = new ToolNeighbourDomainService();

function file(path: string, content = ""): ToolHelper {
  return { path, read: { kind: "text", content } };
}

function mentioned(
  content: string,
  {
    files,
    helpers = [],
    path = "videos/search.py",
    folders = ["videos"],
  }: {
    files: ToolHelper[];
    helpers?: ToolHelper[];
    path?: string;
    folders?: string[];
  },
): string[] {
  return neighbours
    .among(files)({ script: { path, content }, helpers, folders })
    .map((found) => found.path);
}

describe("ToolNeighbourDomainService", () => {
  it.each([
    ["import json", "videos/json.py"],
    ["from common import run", "videos/common.py"],
    [". ./common", "videos/common"],
    ['source "$here/add-client.sh"', "videos/add-client.sh"],
    ['import { run } from "./common.mjs"', "videos/common.mjs"],
    ["import fast", "videos/fast.cpython-314-darwin.so"],
    ["import café", "videos/cafe\u0301.py"],
  ])("takes the file that %s loads", (content, path) => {
    expect(mentioned(content, { files: [file(path)] })).toEqual([path]);
  });

  it("leaves a neighbour whose name is no word of the script", () => {
    expect(
      mentioned("import json_tools\nadd-client-now\nJSON", {
        files: [file("videos/json.py"), file("videos/add-client.sh")],
      }),
    ).toEqual([]);
  });

  it("leaves the files of other folders, and the script itself", () => {
    expect(
      mentioned("search json", {
        files: [
          file("json.py"),
          file("clients/json.py"),
          file("videos/short/json.py"),
          file("videos/search.py"),
        ],
      }),
    ).toEqual([]);
  });

  it("follows what a helper and a neighbour mention in turn", () => {
    expect(
      mentioned("import _api", {
        helpers: [file("videos/_api.py", "import one")],
        files: [
          file("videos/one.py", "import two"),
          file("videos/two.py", "import one"),
          file("videos/three.py"),
        ],
      }),
    ).toEqual(["videos/one.py", "videos/two.py"]);
  });

  it("takes a whole Python package, though its name is a folder", () => {
    expect(
      mentioned("import json", {
        files: [
          file("videos/json/__init__.py"),
          file("videos/json/deep/decoder.py"),
          file("videos/plain/decoder.py"),
        ],
      }),
    ).toEqual(["videos/json/__init__.py", "videos/json/deep/decoder.py"]);
  });

  it("looks in the folder a linked script is really in", () => {
    expect(
      mentioned("import common", {
        path: "find.py",
        folders: [".", "videos"],
        files: [file("videos/common.py"), file("clients/common.py")],
      }),
    ).toEqual(["videos/common.py"]);
  });
});
