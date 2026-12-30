import {
  DEFAULT_APP,
  LINUX_CATALOG,
  MACOS_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import {
  OpenInAppMissingException,
  OpenInCommandFailedException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import type {
  CustomCommandItem,
  LaunchOutcome,
  LaunchTarget,
  OpenInApp,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInLaunchDomainService } from "@repo/core/modules/open-in/domain/services/open-in-launch/open-in-launch.domain-service";
import { describe, expect, it } from "vitest";

const WORKTREE = "/Users/someone/Verdikt/worktrees/platform/fix-login";
const ZED: OpenInApp = {
  id: "zed",
  name: "Zed",
  kind: "editor",
  bundleId: "dev.zed.Zed",
  command: null,
};
const FINDER: OpenInApp = {
  id: "finder",
  name: "Finder",
  kind: "finder",
  bundleId: "com.apple.finder",
  command: null,
};

function command(text: string): CustomCommandItem {
  return { id: "c1", kind: "command", name: "tmux window", command: text };
}

describe("OpenInLaunchDomainService", () => {
  const launch = new OpenInLaunchDomainService(MACOS_CATALOG);

  describe("plan", () => {
    it("opens an app of the catalog by its bundle identifier, from the root folder", () => {
      expect(
        launch.plan({ target: ZED, path: WORKTREE, worktree: WORKTREE }),
      ).toEqual({
        itemId: "zed",
        program: "open",
        args: ["-b", "dev.zed.Zed", WORKTREE],
        cwd: "/",
        env: {},
      });
    });

    it("opens Finder on the path alone", () => {
      expect(
        launch.plan({ target: FINDER, path: WORKTREE, worktree: WORKTREE }),
      ).toEqual({
        itemId: "finder",
        program: "open",
        args: [WORKTREE],
        cwd: "/",
        env: {},
      });
    });

    it("runs a custom command in the shell, in the worktree, with the path in the environment only", () => {
      const file = `${WORKTREE}/a $(touch x).md`;

      expect(
        launch.plan({
          target: command("code -n {path}"),
          path: file,
          worktree: WORKTREE,
        }),
      ).toEqual({
        itemId: "c1",
        program: "shell",
        args: ['code -n "$VERDIKT_OPEN_PATH"'],
        cwd: WORKTREE,
        env: { VERDIKT_OPEN_PATH: file },
      });
    });
  });

  describe("revealPlan", () => {
    it("shows the file selected in its Finder folder, from the root folder", () => {
      const file = "/Users/someone/Downloads/verdikt-export-2026-11-13.zip";

      expect(launch.revealPlan(file)).toEqual({
        itemId: "finder",
        program: "open",
        args: ["-R", file],
        cwd: "/",
        env: {},
      });
    });
  });

  describe("the text the shell reads", () => {
    it.each([
      ["code -n {path}", 'code -n "$VERDIKT_OPEN_PATH"'],
      ["zed --folder={path}", 'zed --folder="$VERDIKT_OPEN_PATH"'],
      ['cd "{path}" && lazygit', 'cd "$VERDIKT_OPEN_PATH" && lazygit'],
      ["cd '{path}' && lazygit", "cd ''\"$VERDIKT_OPEN_PATH\"'' && lazygit"],
      ["echo 'it''s {path}'", "echo 'it''s '\"$VERDIKT_OPEN_PATH\"''"],
      ['echo "a\\"{path}"', 'echo "a\\"$VERDIKT_OPEN_PATH"'],
      ["echo \\{path}", "echo \\{path}"],
      [
        "tmux new-window -c {path} && echo {path}",
        'tmux new-window -c "$VERDIKT_OPEN_PATH" && echo "$VERDIKT_OPEN_PATH"',
      ],
      ["lazygit", "lazygit"],
      ["echo '$(' {path}", "echo '$(' \"$VERDIKT_OPEN_PATH\""],
      ["echo 'a\\' {path}", "echo 'a\\' \"$VERDIKT_OPEN_PATH\""],
      [
        'echo "$( (ls); basename {path}) {path}"',
        'echo "$( (ls); basename "$VERDIKT_OPEN_PATH") $VERDIKT_OPEN_PATH"',
      ],
      ['open "{path}_old"', 'open """$VERDIKT_OPEN_PATH""_old"'],
      ['code -g "{path}:12"', 'code -g """$VERDIKT_OPEN_PATH"":12"'],
      ['echo "{path}[1]"', 'echo """$VERDIKT_OPEN_PATH""[1]"'],
      [
        'tmux new-window -n "$(basename {path})" -c {path}',
        'tmux new-window -n "$(basename "$VERDIKT_OPEN_PATH")" -c "$VERDIKT_OPEN_PATH"',
      ],
      [
        'tmux new-window -n "$(basename "{path}")"',
        'tmux new-window -n "$(basename "$VERDIKT_OPEN_PATH")"',
      ],
      [
        "(cd {path}; ls) {path}",
        '(cd "$VERDIKT_OPEN_PATH"; ls) "$VERDIKT_OPEN_PATH"',
      ],
      [
        'open "`basename \\"{path}\\"`"',
        'open "`basename \\"$VERDIKT_OPEN_PATH\\"`"',
      ],
      [
        "open `basename {path}` {path}",
        'open `basename "$VERDIKT_OPEN_PATH"` "$VERDIKT_OPEN_PATH"',
      ],
      [
        'echo "$(ls # it\'s )\n)" {path}',
        'echo "$(ls # it\'s )\n)" "$VERDIKT_OPEN_PATH"',
      ],
      ["ls # it's\nopen {path}", 'ls # it\'s\nopen "$VERDIKT_OPEN_PATH"'],
      ["open a#'{path}'", "open a#''\"$VERDIKT_OPEN_PATH\"''"],
      ["open {path} # not {path}", 'open "$VERDIKT_OPEN_PATH" # not {path}'],
      [
        'open "`basename {path}`"',
        'open "`basename \\"$VERDIKT_OPEN_PATH\\"`"',
      ],
      [
        'open `basename \\"{path}\\"`',
        'open `basename \\""$VERDIKT_OPEN_PATH"\\"`',
      ],
      [
        "open `basename \\'{path}\\'`",
        "open `basename \\'\"$VERDIKT_OPEN_PATH\"\\'`",
      ],
      ["echo '`' {path}", "echo '`' \"$VERDIKT_OPEN_PATH\""],
      ["echo `ls`#'{path}'", "echo `ls`#''\"$VERDIKT_OPEN_PATH\"''"],
      [
        "open {path}#'{path}'",
        "open \"$VERDIKT_OPEN_PATH\"#''\"$VERDIKT_OPEN_PATH\"''",
      ],
      ["open \\ #'{path}'", "open \\ #''\"$VERDIKT_OPEN_PATH\"''"],
      ["({path})", '("$VERDIKT_OPEN_PATH")'],
      ["echo $({path})", 'echo $("$VERDIKT_OPEN_PATH")'],
      [
        "echo $(# it's\necho {path})",
        'echo $(# it\'s\necho "$VERDIKT_OPEN_PATH")',
      ],
      ["# it's\nopen {path}", '# it\'s\nopen "$VERDIKT_OPEN_PATH"'],
      ["echo `ls\\", "echo `ls\\"],
    ])("turns %s into %s", (written, read) => {
      expect(
        launch.plan({
          target: command(written),
          path: WORKTREE,
          worktree: WORKTREE,
        }).args,
      ).toEqual([read]);
    });
  });

  describe("shown", () => {
    it("shows the path for an app or Finder", () => {
      expect(launch.shown(ZED, "~/Verdikt/worktrees/platform/fix-login")).toBe(
        "~/Verdikt/worktrees/platform/fix-login",
      );
      expect(launch.shown(FINDER, "~/x")).toBe("~/x");
    });

    it("shows a custom command with the path in place of {path}", () => {
      expect(
        launch.shown(
          command("cd '{path}' && tmux new-window -c {path}"),
          "~/x",
        ),
      ).toBe("cd '~/x' && tmux new-window -c ~/x");
    });
  });

  it("shows a path's dollar signs as they are, never as replacement patterns", () => {
    expect(launch.shown(command("code {path}"), "~/a$&b$$c$`d")).toBe(
      "code ~/a$&b$$c$`d",
    );
  });

  it("opens a file in its default app, from the root folder", () => {
    expect(
      launch.plan({
        target: DEFAULT_APP,
        path: `${WORKTREE}/page.html`,
        worktree: WORKTREE,
      }),
    ).toEqual({
      itemId: DEFAULT_APP.id,
      program: "open",
      args: [`${WORKTREE}/page.html`],
      cwd: "/",
      env: {},
    });
  });

  describe("settle", () => {
    const SHELL = command("lazygit");

    it.each<{ name: string; target: LaunchTarget; outcome: LaunchOutcome }>([
      {
        name: "an app still running",
        target: ZED,
        outcome: { state: "running" },
      },
      {
        name: "an app whose open exited 0",
        target: ZED,
        outcome: { state: "exited", code: 0 },
      },
      {
        name: "a command still running",
        target: SHELL,
        outcome: { state: "running" },
      },
      {
        name: "a command that exited 0",
        target: SHELL,
        outcome: { state: "exited", code: 0 },
      },
    ])("accepts $name", ({ target, outcome }) => {
      expect(() => {
        launch.settle(target, outcome);
      }).not.toThrow();
    });

    it.each<{ name: string; target: LaunchTarget; outcome: LaunchOutcome }>([
      {
        name: "a program that could not start",
        target: ZED,
        outcome: { state: "missing" },
      },
      {
        name: "a shell that could not start",
        target: SHELL,
        outcome: { state: "missing" },
      },
      {
        name: "an open that exited in error",
        target: FINDER,
        outcome: { state: "exited", code: 1 },
      },
      {
        name: "a command not found",
        target: SHELL,
        outcome: { state: "exited", code: 127 },
      },
    ])("says the app is missing for $name", ({ target, outcome }) => {
      expect(() => {
        launch.settle(target, outcome);
      }).toThrow(OpenInAppMissingException);
    });

    it.each<[string, LaunchOutcome]>([
      ["exits 3", { state: "exited", code: 3 }],
      ["is stopped by a signal", { state: "exited", code: null }],
    ])("says a command failed when it %s", (_case, outcome) => {
      expect(() => {
        launch.settle(SHELL, outcome);
      }).toThrow(OpenInCommandFailedException);
    });
  });

  describe("on Linux", () => {
    const linux = new OpenInLaunchDomainService(LINUX_CATALOG);
    const code = LINUX_CATALOG.apps.find((app) => app.id === "vscode");

    it("runs an app's program itself, with the path as one argument whatever it holds", () => {
      if (code === undefined) throw new Error("no vscode in the catalog");
      const odd = `${WORKTREE}/it's "odd" $(here)`;

      expect(
        linux.plan({ target: code, path: odd, worktree: WORKTREE }),
      ).toEqual({
        itemId: "vscode",
        program: "app",
        args: ["code", odd],
        cwd: WORKTREE,
        env: {},
      });
    });

    it("puts the path inside the argument that names it", () => {
      const terminal = LINUX_CATALOG.apps.find((app) => app.id === "terminal");
      if (terminal === undefined) throw new Error("no terminal in the catalog");

      expect(
        linux.plan({ target: terminal, path: WORKTREE, worktree: WORKTREE })
          .args,
      ).toEqual(["ptyxis", "--new-window", `--working-directory=${WORKTREE}`]);
    });

    it("keeps a path's dollar signs as they are, never as replacement patterns", () => {
      const terminal = LINUX_CATALOG.apps.find((app) => app.id === "terminal");
      if (terminal === undefined) throw new Error("no terminal in the catalog");
      const dollars = `${WORKTREE}/a$&b$$c$\`d`;

      expect(
        linux.plan({ target: terminal, path: dollars, worktree: WORKTREE })
          .args,
      ).toEqual(["ptyxis", "--new-window", `--working-directory=${dollars}`]);
    });

    it("opens Files on the folder through the opener", () => {
      expect(
        linux.plan({
          target: LINUX_CATALOG.fileManager,
          path: WORKTREE,
          worktree: WORKTREE,
        }),
      ).toMatchObject({ program: "open", args: [WORKTREE] });
    });

    it("reveals a file by opening the folder that holds it", () => {
      expect(linux.revealPlan(`${WORKTREE}/notes/plan.md`)).toEqual({
        itemId: "finder",
        program: "open",
        args: [`${WORKTREE}/notes`],
        cwd: "/",
        env: {},
      });
    });
  });
});
