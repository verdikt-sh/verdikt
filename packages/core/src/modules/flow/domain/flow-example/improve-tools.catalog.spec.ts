import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { IMPROVE_TOOLS_EXAMPLE } from "@repo/core/modules/flow/domain/flow-example/improve-tools.catalog";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FIND = ".verdikt/tools/clients/find.sh";
const OLD = ".verdikt/tools/clients/old name é.sh";
const ADDED = ".verdikt/tools/clients/add.sh";
const CLIENTS = ".verdikt/tools/clients";
const INSIDE_FIND = `${FIND}/part.sh`;
const NOTES = "notes.md";
const BEFORE = "#!/bin/sh\n# Find a client.\n";
const AFTER = "#!/bin/sh\n# Find a client by its exact name.\n";
const SLOW_MS = 30_000;
const COMMAND = `#!/bin/sh
echo "$@" >> "$ASKED"
if [ "$2" = check ] && [ -f broken ]; then exit 1; fi
`;

async function put(
  place: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(place, path)), { recursive: true });
    await writeFile(join(place, path), text);
  }
}

describe(
  "the scripts of the improve-tools example",
  { timeout: SLOW_MS },
  () => {
    let top: string;
    let root: string;

    beforeEach(async () => {
      top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-improve-")));
      root = join(top, "repo");
      await put(root, {
        [FIND]: BEFORE,
        [OLD]: "old\n",
        [NOTES]: "mine\n",
      });
      await put(top, { command: COMMAND, asked: "" });
      run("chmod", "+x", join(top, "command"));
      run("git", "init", "--quiet");
      run("git", "add", "--all");
      run("git", "commit", "--quiet", "-m", "tools");
    });

    afterEach(async () => {
      await rm(top, { recursive: true, force: true });
    });

    function spawned(
      [program = "", ...args]: readonly string[],
      input?: string,
    ) {
      return spawnSync(program, args, {
        cwd: root,
        encoding: "utf8",
        input,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: top,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.invalid",
          VERDIKT_COMMAND: join(top, "command"),
          ASKED: join(top, "asked"),
        },
      });
    }

    function run(program: string, ...args: string[]): string {
      const { status, stdout, stderr } = spawned([program, ...args]);
      if (status !== 0) {
        throw new Error(`${program} ${args.join(" ")} failed: ${stderr}`);
      }
      return stdout;
    }

    function script(name: string) {
      const file = IMPROVE_TOOLS_EXAMPLE.files.find(
        ({ path }) => path === `scripts/${name}`,
      );
      return spawned(["bash", "-s"], file?.text);
    }

    function commit(message: string): void {
      run("git", "add", "--all");
      run("git", "commit", "--quiet", "-m", message);
    }

    const read = (path: string) => readFile(join(root, path), "utf8");
    const remove = (path: string) => rm(join(root, path), { recursive: true });

    async function changedBy(work: () => Promise<void>): Promise<void> {
      expect(script("note-tools.sh").stderr).toBe("");
      await work();
      const checked = script("check-tools.sh");
      expect(checked.stderr).toBe("");
      expect(checked.status).toBe(0);
    }

    const asked = () => readFile(join(top, "asked"), "utf8");
    const status = () =>
      run("git", "-c", "core.quotepath=off", "status", "--porcelain", "-uall");

    it("checks the tools, and says when none changed", async () => {
      await changedBy(() => put(root, { [NOTES]: "yours\n" }));

      await expect(asked()).resolves.toBe(
        "tool check\noutput outcome=nothing\n",
      );
    });

    it("says that none changed in a repository with no tool", async () => {
      run("git", "rm", "--quiet", "-r", ".verdikt");
      run("git", "commit", "--quiet", "-m", "no tool");

      await changedBy(() => Promise.resolve());

      await expect(asked()).resolves.toContain("outcome=nothing");
    });

    it("fails when a tool does not pass, and leaves the index alone", async () => {
      script("note-tools.sh");
      await put(root, { broken: "", [FIND]: AFTER });

      expect(script("check-tools.sh").status).toBe(1);
      await remove("broken");
      expect(script("check-tools.sh").status).toBe(0);

      await expect(asked()).resolves.toBe("tool check\ntool check\n");
      expect(status()).toBe(` M ${FIND}\n`);
    });

    it("asks about the changes Claude committed", async () => {
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER });
        commit("Claude's");
      });

      await expect(asked()).resolves.toBe("tool check\n");
    });

    it("says which new tools it cannot compare, since git ignores them", async () => {
      await put(root, { ".gitignore": "*.local.sh\n" });
      commit("ignore");
      script("note-tools.sh");
      const ignored = ".verdikt/tools/clients/mine.local.sh";
      await put(root, { [ignored]: "new\n" });

      const { stdout } = script("check-tools.sh");

      expect(stdout).toContain("Git ignores these");
      expect(stdout).toContain(ignored);
    });

    it("compares the tools git tracks in a folder it ignores", async () => {
      await put(root, { ".gitignore": ".verdikt/\n" });
      commit("ignore");

      await changedBy(() => put(root, { [FIND]: AFTER }));
      expect(script("drop-tools.sh").status).toBe(0);

      await expect(read(FIND)).resolves.toBe(BEFORE);
    });

    it("checks nothing when the tools were not noted first", async () => {
      await put(root, { [FIND]: AFTER });

      const checked = script("check-tools.sh");

      expect(checked.status).toBe(1);
      expect(checked.stderr).toContain("note-tools.sh did not run");
      await expect(asked()).resolves.not.toContain("outcome=nothing");
    });

    it("puts back the tools changed, added and deleted, and no other file", async () => {
      await changedBy(async () => {
        await put(root, {
          [FIND]: AFTER,
          [ADDED]: "new\n",
          [NOTES]: "yours\n",
        });
        await remove(OLD);
        run("git", "add", "--all");
      });

      const dropped = script("drop-tools.sh");

      expect(dropped.stderr).toBe("");
      expect(dropped.status).toBe(0);
      expect(status()).toBe(`M  ${NOTES}\n`);
      expect(dropped.stdout).not.toContain("stay on the branch");
      await expect(read(FIND)).resolves.toBe(BEFORE);
      const tree = /git show (?<tree>[0-9a-f]+):/u.exec(dropped.stdout);
      expect(run("git", "show", `${tree?.groups?.tree ?? ""}:${FIND}`)).toBe(
        AFTER,
      );
    });

    it("gives back the changes the person had not committed before the flow", async () => {
      await put(root, { [FIND]: "mine, not committed\n", [ADDED]: "mine\n" });
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER });
        await remove(ADDED);
      });

      expect(script("drop-tools.sh").status).toBe(0);

      await expect(read(FIND)).resolves.toBe("mine, not committed\n");
      await expect(read(ADDED)).resolves.toBe("mine\n");
    });

    it("puts back what Claude committed, and leaves its commit", async () => {
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER, [ADDED]: "new\n" });
        commit("Claude's");
      });
      const head = run("git", "rev-parse", "HEAD");

      const dropped = script("drop-tools.sh");

      expect(dropped.status).toBe(0);
      expect(run("git", "rev-parse", "HEAD")).toBe(head);
      expect(status()).toBe(`D  ${ADDED}\nM  ${FIND}\n`);
      await expect(read(FIND)).resolves.toBe(BEFORE);
      expect(dropped.stdout).toContain("stay on the branch");
    });

    it("leaves what git ignored before Claude worked, once Claude stops ignoring it", async () => {
      const ignore = ".verdikt/tools/.gitignore";
      const mine = ".verdikt/tools/my.env";
      await put(root, { [ignore]: "*.env\n" });
      commit("ignore");
      await put(root, { [mine]: "mine\n" });
      await changedBy(() => remove(ignore));

      const dropped = script("drop-tools.sh");

      expect(dropped.status).toBe(0);
      await expect(read(mine)).resolves.toBe("mine\n");
      await expect(read(ignore)).resolves.toBe("*.env\n");
      expect(dropped.stdout).toContain(`${mine}: there before`);
    });

    it("leaves a file that was staged although git ignores it", async () => {
      const ignore = ".verdikt/tools/.gitignore";
      const mine = ".verdikt/tools/my.env";
      await put(root, { [ignore]: "*.env\n" });
      commit("ignore");
      await put(root, { [mine]: "mine\n" });
      run("git", "add", "--force", mine);
      await changedBy(() => remove(ignore));

      expect(script("drop-tools.sh").status).toBe(0);

      await expect(read(mine)).resolves.toBe("mine\n");
      expect(status()).toBe(`A  ${mine}\n`);
    });

    it("gives back what was staged apart from what was on disk", async () => {
      await put(root, { [FIND]: "staged\n", [ADDED]: "staged\n" });
      run("git", "add", "--all");
      await put(root, { [FIND]: "on disk\n", [ADDED]: "on disk\n" });
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER });
        await remove(ADDED);
        run("git", "add", "--all");
      });

      expect(script("drop-tools.sh").status).toBe(0);

      for (const path of [FIND, ADDED]) {
        await expect(read(path)).resolves.toBe("on disk\n");
        expect(run("git", "show", `:${path}`)).toBe("staged\n");
      }
    });

    it("stops before Claude works when a merge is under way", async () => {
      run("git", "checkout", "--quiet", "-b", "other");
      await put(root, { [FIND]: AFTER });
      commit("theirs");
      run("git", "checkout", "--quiet", "-");
      await put(root, { [FIND]: "ours\n" });
      commit("ours");
      expect(spawned(["git", "merge", "other"]).status).toBe(1);

      const noted = script("note-tools.sh");

      expect(noted.status).toBe(1);
      expect(noted.stderr).toContain("finish the merge");
    });

    it("puts back a tool that a stopped Drop them had taken away", async () => {
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER });
        await remove(OLD);
        await put(root, { [`${OLD}/part.sh`]: "part\n" });
      });
      await remove(FIND);
      await remove(`${OLD}/part.sh`);

      expect(script("drop-tools.sh").status).toBe(0);

      expect(status()).toBe("");
    });

    it("touches nothing when a commit came since the check", async () => {
      await changedBy(() => put(root, { [FIND]: AFTER, [ADDED]: "new\n" }));
      commit("while the question was open");

      const dropped = script("drop-tools.sh");

      expect(dropped.status).toBe(1);
      expect(dropped.stderr).toContain("nothing is put back");
      expect(dropped.stdout).toBe("");
      expect(status()).toBe("");
      await expect(read(FIND)).resolves.toBe(AFTER);
    });

    it("leaves a tool edited since the check, even staged", async () => {
      await changedBy(() => put(root, { [FIND]: AFTER, [ADDED]: "new\n" }));
      await put(root, { [FIND]: `${AFTER}# by hand\n` });
      run("git", "add", "--all");

      expect(script("drop-tools.sh").stdout).toContain(
        `${FIND}: edited since the check, left as it is`,
      );

      expect(status()).toBe(`M  ${FIND}\n`);
    });

    it.each([
      { what: "a file", by: () => put(root, { [FIND]: "mine\n" }) },
      { what: "a folder", by: () => put(root, { [INSIDE_FIND]: "mine\n" }) },
      { what: "a dead link", by: () => symlink("nowhere", join(root, FIND)) },
      {
        what: "a file that git ignores",
        by: () =>
          put(root, { ".git/info/exclude": "find.sh\n", [FIND]: "mine\n" }),
      },
    ])(
      "leaves $what the person put where Claude deleted a tool",
      async ({ by }) => {
        run("git", "rm", "--quiet", "--cached", FIND);
        run("git", "commit", "--quiet", "-m", "untracked");
        await changedBy(() => remove(FIND));
        await by();
        const kept = () =>
          readlink(join(root, FIND)).catch(() =>
            read(INSIDE_FIND).catch(() => read(FIND)),
          );
        const mine = await kept();

        const dropped = script("drop-tools.sh");

        expect(dropped.status).toBe(0);
        await expect(kept()).resolves.toBe(mine);
        expect(dropped.stdout).toMatch(/find\.sh: .*left as it is/u);
      },
    );

    it("puts a tool back in the place of the folder Claude made of it", async () => {
      await changedBy(async () => {
        await remove(FIND);
        await put(root, { [INSIDE_FIND]: "part\n" });
      });

      expect(script("drop-tools.sh").status).toBe(0);

      expect(status()).toBe("");
    });

    it("keeps the folder Claude made of a tool when the person added files in it", async () => {
      const mine = `${FIND}/mine.sh`;
      const ignored = `${FIND}/keys.local`;
      await put(root, { ".gitignore": "*.local\n" });
      commit("ignore");
      await changedBy(async () => {
        await remove(FIND);
        await put(root, { [INSIDE_FIND]: "part\n" });
      });
      await put(root, { [mine]: "mine\n", [ignored]: "mine\n" });

      const { stdout } = script("drop-tools.sh");

      await expect(read(mine)).resolves.toBe("mine\n");
      await expect(read(ignored)).resolves.toBe("mine\n");
      expect(stdout).toContain(`${FIND}: `);
      expect(stdout).toContain("left as it is");
    });

    it("keeps that folder when git ignores all the person added in it", async () => {
      const ignored = `${FIND}/keys.local`;
      await put(root, { ".gitignore": "*.local\n" });
      commit("ignore");
      await changedBy(async () => {
        await remove(FIND);
        await put(root, { [INSIDE_FIND]: "part\n" });
      });
      await put(root, { [ignored]: "mine\n" });

      const { stdout } = script("drop-tools.sh");

      await expect(read(ignored)).resolves.toBe("mine\n");
      expect(stdout).toContain(`${FIND}: something else took its place`);
    });

    it("puts a tool back in the place of a link Claude made to a folder", async () => {
      await changedBy(async () => {
        await remove(FIND);
        await symlink("..", join(root, FIND));
      });

      expect(script("drop-tools.sh").status).toBe(0);

      expect(status()).toBe("");
    });

    it("leaves a repository Claude made among the tools", async () => {
      const inside = `${CLIENTS}/vendor`;
      script("note-tools.sh");
      await put(root, { [`${inside}/one.sh`]: "one\n" });
      run("git", "-C", inside, "init", "--quiet");
      run("git", "-C", inside, "add", "--all");
      run("git", "-C", inside, "commit", "--quiet", "-m", "vendor");
      expect(script("check-tools.sh").status).toBe(0);

      const dropped = script("drop-tools.sh");

      expect(dropped.status).toBe(0);
      expect(dropped.stdout).toContain(`${inside}: a repository of its own`);
      await expect(read(`${inside}/one.sh`)).resolves.toBe("one\n");
    });

    it("puts a folder back in the place of the file Claude made of it", async () => {
      await changedBy(async () => {
        await remove(CLIENTS);
        await put(root, { [CLIENTS]: "one file\n" });
      });

      expect(script("drop-tools.sh").status).toBe(0);

      expect(status()).toBe("");
    });

    it("leaves a file the person edited where a folder was", async () => {
      await changedBy(async () => {
        await remove(CLIENTS);
        await put(root, { [CLIENTS]: "one file\n" });
      });
      await put(root, { [CLIENTS]: "mine\n" });

      const dropped = script("drop-tools.sh");

      expect(dropped.status).toBe(0);
      await expect(read(CLIENTS)).resolves.toBe("mine\n");
      expect(dropped.stdout).toContain(`${FIND}: `);
    });

    it("writes nothing through a link the person put in place of a folder", async () => {
      const elsewhere = join(top, "elsewhere");
      await put(top, {
        "elsewhere/find.sh": AFTER,
        "elsewhere/add.sh": "new\n",
      });
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER, [ADDED]: "new\n" });
        await remove(OLD);
      });
      await remove(CLIENTS);
      await symlink(elsewhere, join(root, CLIENTS));

      expect(script("drop-tools.sh").status).toBe(0);

      await expect(readlink(join(root, CLIENTS))).resolves.toBe(elsewhere);
      expect(run("ls", elsewhere)).toBe("add.sh\nfind.sh\n");
      await expect(readFile(join(elsewhere, "find.sh"), "utf8")).resolves.toBe(
        AFTER,
      );
    });

    it.each(['a "quoted".sh', "a\ttab.sh", "a\nline.sh", "[ab].sh", "*.sh"])(
      "reads the name %j as it is",
      async (name) => {
        const odd = `${CLIENTS}/${name}`;
        const a = `${CLIENTS}/a.sh`;
        await put(root, { [a]: "mine\n" });
        await changedBy(() => put(root, { [odd]: "new\n" }));

        const dropped = script("drop-tools.sh");

        expect(dropped.stdout).toContain(`${odd}: removed`);
        expect(existsSync(join(root, odd))).toBe(false);
        await expect(read(a)).resolves.toBe("mine\n");
        await expect(read(FIND)).resolves.toBe(BEFORE);
      },
    );

    it("does not say edited when a second Drop them finds nothing left to do", async () => {
      await changedBy(async () => {
        await put(root, { [FIND]: AFTER, [ADDED]: "new\n" });
        await remove(OLD);
      });
      script("drop-tools.sh");

      const again = script("drop-tools.sh");

      expect(again.status).toBe(0);
      expect(again.stdout).not.toContain("left as it is");
      expect(status()).toBe("");
    });

    it("puts nothing back when the check never ran", async () => {
      await put(root, { [FIND]: AFTER });

      expect(script("drop-tools.sh").status).toBe(1);

      expect(status()).toBe(` M ${FIND}\n`);
    });
  },
);
