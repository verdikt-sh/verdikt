import {
  absoluteEntries,
  cleanLaunchEnvironment,
  cleanShellEnvironment,
  knownPaths,
  mergePaths,
  withoutAgentSession,
} from "@repo/core/libs/process/shell-environment";
import { describe, expect, it } from "vitest";

describe("mergePaths", () => {
  it("keeps the first place of each entry and drops empty ones", () => {
    expect(mergePaths("/a:/b::", undefined, "/b:/c:/a")).toBe("/a:/b:/c");
  });
});

describe("absoluteEntries", () => {
  it("drops the entries that depend on the folder a program starts in", () => {
    expect(absoluteEntries("./bin:/a::node_modules/.bin:.:/b:")).toBe("/a:/b");
    expect(absoluteEntries(undefined)).toBe("");
  });
});

describe("knownPaths", () => {
  it("covers Homebrew and the home folder", () => {
    const paths = knownPaths("/home/me").split(":");

    expect(paths).toContain("/opt/homebrew/bin");
    expect(paths).toContain("/home/me/.local/bin");
  });
});

describe("cleanLaunchEnvironment", () => {
  it("drops the exact names and the prefixes of what launched the app", () => {
    expect(
      cleanLaunchEnvironment({
        INIT_CWD: "x",
        TERM_PROGRAM: "x",
        GIT_INDEX_FILE: "x",
        ELECTRON_NO_ATTACH_CONSOLE: "x",
        VERDIKT_RUN_ID: "x",
        VSCODE_PID: "x",
        npm_lifecycle_event: "x",
        PNPM_SCRIPT_SRC_DIR: "x",
        GIT_AUTHOR_NAME: "kept",
        NODE_EXTRA_CA_CERTS: "kept",
      }),
    ).toEqual({ GIT_AUTHOR_NAME: "kept", NODE_EXTRA_CA_CERTS: "kept" });
  });
});

it.each([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_PREFIX",
])("never lets %s point git at the repo that launched the app", (name) => {
  expect(cleanLaunchEnvironment({ [name]: "/other/.git" })).toEqual({});
});

describe("withoutAgentSession", () => {
  it("drops the markers of a parent session", () => {
    expect(
      withoutAgentSession({
        CLAUDECODE: "1",
        CLAUDE_CODE_SESSION_ID: "x",
        CLAUDE_CODE_ENTRYPOINT: "x",
        CLAUDE_EFFORT: "x",
        AI_AGENT: "x",
      }),
    ).toEqual({});
  });

  it("never goes by prefix, so the login and the routing stay", () => {
    const kept = {
      CLAUDE_CODE_OAUTH_TOKEN: "x",
      CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDE_CONFIG_DIR: "/config",
      ANTHROPIC_API_KEY: "x",
      HTTP_PROXY: "x",
      HTTPS_PROXY: "x",
      NO_PROXY: "x",
      NODE_EXTRA_CA_CERTS: "/ca.pem",
    };

    expect(withoutAgentSession(kept)).toEqual(kept);
  });
});

function noFile(): boolean {
  return false;
}

describe("cleanShellEnvironment", () => {
  it("keeps every variable of the user", () => {
    expect(
      cleanShellEnvironment(
        { CLAUDE_CODE_OAUTH_TOKEN: "t", ANYTHING: "x", PATH: "/a" },
        noFile,
      ),
    ).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: "t", ANYTHING: "x", PATH: "/a" });
  });

  it("refuses PATH entries that cannot be folders", () => {
    const long = `/${"x".repeat(2000)}`;

    expect(
      cleanShellEnvironment(
        { PATH: `/ok:relative:/two\nlines:${long}:/file:/ok` },
        (path) => path === "/file",
      ).PATH,
    ).toBe("/ok");
  });

  it("drops what belongs to the shell that was read, and what names a process of Verdikt", () => {
    expect(
      cleanShellEnvironment(
        {
          SHLVL: "2",
          PWD: "/",
          OLDPWD: "/",
          _: "/usr/bin/env",
          XDG_RUNTIME_DIR: "/run/user/0",
          DISABLE_AUTO_UPDATE: "true",
          VERDIKT_PROCESS_ID: "another",
          ELECTRON_RUN_AS_NODE: "1",
          EDITOR: "vim",
        },
        noFile,
      ),
    ).toEqual({ EDITOR: "vim" });
  });
});
