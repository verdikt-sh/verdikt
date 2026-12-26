import { McpApprovalDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-approval/mcp-approval.domain-service";
import { describe, expect, it } from "vitest";

const approvals = new McpApprovalDomainService();
const CHECKOUT = "/code/platform";
const PROJECT = { origin: "project", root: CHECKOUT } as const;
const PERSONAL = { origin: "personal", root: "/home/ada" } as const;

function pathsOf(command: string, args: string[]): string[] {
  return approvals
    .codePathsOf({ command, args, ...PROJECT }, CHECKOUT)
    .map(({ path }) => path);
}

function loadedFor(command: string, args: string[]): string[] {
  return approvals
    .codePathsOf({ command, args, ...PROJECT }, CHECKOUT)
    .flatMap(({ loadedAs }) => loadedAs);
}

describe("McpApprovalDomainService", () => {
  it("names once each path of the worktree the command and its args hold, an option's value included", () => {
    expect(
      pathsOf("./tools/run.sh", [
        "--config=./tools/mcp.json",
        "-r./tools/hook.js",
        "server.mjs",
        "tools/run.sh",
      ]),
    ).toEqual([
      "tools/run.sh",
      "tools/mcp.json",
      "tools/hook.js",
      "server.mjs",
    ]);
  });

  it("names a bare command, for a file of its name, but no option, no address and no path outside the repo", () => {
    expect(
      pathsOf("node", [
        "--quiet",
        "-e",
        "/opt/mcp.js",
        "../mcp.js",
        "https://example.com/mcp.js",
        "",
      ]),
    ).toEqual(["node"]);
  });

  it("names every path of the device a personal server's command and args hold, the data ones only for what an interpreter loads", () => {
    const paths = approvals.codePathsOf(
      {
        command: "/opt/homebrew/bin/node",
        args: [
          "/opt/mcp.js",
          "/home/ada/bin/notes",
          "/home/ada/notes.json",
          "/home/ada/.env",
          `${CHECKOUT}/tools/run.mjs`,
        ],
        ...PERSONAL,
      },
      CHECKOUT,
    );

    expect(
      paths.map(({ path, isEnvironment, isExact }) => ({
        path,
        isEnvironment,
        isExact,
      })),
    ).toEqual([
      { path: "/opt/homebrew/bin/node", isEnvironment: false, isExact: true },
      { path: "/opt/mcp.js", isEnvironment: false, isExact: true },
      { path: "/home/ada/bin/notes", isEnvironment: false, isExact: true },
      { path: "/home/ada/notes.json", isEnvironment: false, isExact: false },
      { path: "/home/ada/.env", isEnvironment: true, isExact: true },
      { path: "tools/run.mjs", isEnvironment: false, isExact: true },
    ]);
  });

  it("names the paths inside a shell line or a code text", () => {
    expect(
      pathsOf("bash", ["-c", 'node "./tools/issues.mjs" && ./tools/end.sh']),
    ).toEqual(
      expect.arrayContaining(["tools/issues.mjs", "tools/end.sh"]) as string[],
    );
  });

  it("names what an interpreter may load for a word of a shell line, and for a path with a dot", () => {
    expect(loadedFor("bash", ["-c", "node server"])).toContain("server.js");
    expect(loadedFor("node", ["./tools/issues.v2"])).toContain(
      "tools/issues.v2.js",
    );
  });

  it("names a path with no extension with the files an interpreter loads for it, and an absolute one in the checkout", () => {
    expect(
      approvals.codePathsOf(
        {
          command: "node",
          args: ["./tools/issues", `${CHECKOUT}/tools/run.mjs`],
          ...PROJECT,
        },
        CHECKOUT,
      ),
    ).toEqual([
      {
        path: "node",
        place: "worktree",
        isEnvironment: false,
        isExact: true,
        loadedAs: [],
      },
      {
        path: "tools/issues",
        place: "worktree",
        isEnvironment: false,
        isExact: true,
        loadedAs: [
          "tools/issues.js",
          "tools/issues.node",
          "tools/issues.ts",
          "tools/issues/index.js",
          "tools/issues/index.ts",
          "tools/issues/__main__.py",
        ],
      },
      {
        path: "tools/run.mjs",
        place: "checkout",
        isEnvironment: false,
        isExact: true,
        loadedAs: expect.arrayContaining(["tools/run.mjs.js"]) as string[],
      },
    ]);
  });
});
