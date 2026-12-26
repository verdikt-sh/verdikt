import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import {
  DiscardLocalCommand,
  type DiscardLocalProps,
} from "@repo/core/modules/flow/commands/discard-local/discard-local.command";
import {
  FlowFileNotDeletedException,
  FlowLocalNotDiscardedException,
  FlowNotDeletedException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { GetFlowDeletionQuery } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.query";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { LocalFileResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { realFlowDisks } from "@repo/core/test-utils/flow-testing";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import {
  bootTaskCreation,
  realGitAndDisk,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SKILLS = ".claude/skills";
const REVIEW = `${SKILLS}/review/SKILL.md`;
const SHIP = ".verdikt/flows/ship.yaml";
const RUN = "scripts/run.sh";
const SETUP_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: tmpdir(),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const BASE = {
  [SHIP]: "steps:\n  - skill: review\n  - run: ./scripts/run.sh\n",
  [REVIEW]: "---\nname: review\n---\nReview once.\n",
  [`${SKILLS}/polish/SKILL.md`]: "---\nname: polish\n---\nPolish.\n",
  [RUN]: "echo once\n",
  ".gitignore": "node_modules\n*.log\n",
};

function git(cwd: string, ...args: string[]): void {
  const ran = spawnSync("git", args, { cwd, env: SETUP_ENV });
  if (ran.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${String(ran.stderr)}`);
  }
}

describe("the local changes of a flow, in a real repo", () => {
  let top: string;
  let root: string;
  let id: string;
  let repoId: string;
  let processes: RealProcessBed;
  let bed: TaskCreationBed;

  async function put(path: string, text: string): Promise<void> {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }

  function shared(): void {
    git(root, "add", "--all");
    git(root, "commit", "--quiet", "-m", "base");
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  }

  async function behind(files: Record<string, string>): Promise<void> {
    git(root, "switch", "--quiet", "-c", "ahead");
    for (const [path, text] of Object.entries(files)) {
      await put(path, text);
    }
    shared();
    git(root, "switch", "--quiet", "main");
  }

  async function listed(): Promise<LocalFileResponseDto[]> {
    const flow = await bed.queries.execute(
      new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
    );
    return flow?.localChanges?.files ?? [];
  }

  async function shown(): Promise<string[]> {
    return (await listed()).map(
      ({ path, change, discarded }) =>
        `${discarded ? "" : "kept "}${change} ${path}`,
    );
  }

  function deletion(of: string) {
    return bed.queries.execute(new GetFlowDeletionQuery({ id: of }));
  }

  function discard(files: DiscardLocalProps["files"]) {
    return bed.commands.execute(new DiscardLocalCommand({ id, files }));
  }

  async function discardListed() {
    return discard((await listed()).filter(({ discarded }) => discarded));
  }

  function textAt(path: string): Promise<string> {
    return readFile(join(root, path), "utf8");
  }

  function gitRefuses(...commands: string[]): void {
    const run = processes.service.run.bind(processes.service);
    vi.spyOn(processes.service, "run").mockImplementation(async (input) => {
      const ran = await run(input);
      return commands.some((command) => input.args.includes(command))
        ? { ...ran, exit: { code: 128, signal: null, error: null } }
        : ran;
    });
  }

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-local-")));
    root = join(top, "platform");
    vi.stubEnv("HOME", join(top, "home"));
    await mkdir(root);
    git(root, "init", "--quiet", "--initial-branch=main");
    for (const [path, text] of Object.entries(BASE)) {
      await put(path, text);
    }
    shared();
    processes = await bootRealProcessService();
    bed = await bootTaskCreation({
      overrides: [
        ...realGitAndDisk({
          processes: processes.service,
          path: SETUP_ENV.PATH,
          keptDocuments: join(top, "archived-documents"),
        }),
        ...realFlowDisks(),
      ],
    });
    ({ id: repoId } = await bed.addRepo({ root }));
    id = `project:${root}:ship`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.module.close();
    await processes.close();
    vi.unstubAllEnvs();
    await rm(top, { recursive: true, force: true });
  });

  it("lists what the user changed of a skill, without the files git ignores, and puts back only that", async () => {
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await put(`${SKILLS}/review/more.md`, "More.\n");
    await put(`${SKILLS}/review/run.log`, "noise\n");
    await put(`${SKILLS}/review/node_modules/a/index.js`, "a\n");

    await expect(shown()).resolves.toEqual([
      `new ${SKILLS}/review/more.md`,
      `changed ${REVIEW}`,
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 1,
      deleted: 1,
      kept: 0,
    });

    await expect(shown()).resolves.toEqual([]);
    await expect(textAt(REVIEW)).resolves.toContain("Review once.");
    expect(existsSync(join(root, SKILLS, "review/run.log"))).toBe(true);
    expect(
      existsSync(join(root, SKILLS, "review/node_modules/a/index.js")),
    ).toBe(true);
  });

  it("asks git which files it ignores only when a skill holds one the base ref lacks", async () => {
    const run = vi.spyOn(processes.service, "run");
    const askedIgnored = () =>
      run.mock.calls.some(([{ args }]) => args.includes("--ignored"));

    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await expect(shown()).resolves.toEqual([`changed ${REVIEW}`]);
    expect(askedIgnored()).toBe(false);

    await put(`${SKILLS}/review/run.log`, "noise\n");
    await expect(shown()).resolves.toEqual([`changed ${REVIEW}`]);
    expect(askedIgnored()).toBe(true);
  });

  it("neither reads nor watches a folder git ignores in a skill", async () => {
    await put(`${SKILLS}/review/lib/run.sh`, "echo\n");
    await put(`${SKILLS}/review/node_modules/a/index.js`, "a\n");

    const { changes, folders } = await bed.module
      .get(SkillService)
      .changedIn({ names: ["review"], root, commit: "HEAD" });

    expect(changes.get("review")).toEqual([
      { path: `${SKILLS}/review/lib/run.sh`, change: "new", discarded: true },
    ]);
    expect(folders).toEqual([
      SKILLS,
      `${SKILLS}/review`,
      `${SKILLS}/review/lib`,
    ]);
  });

  it("lists no new file and touches none while git cannot tell which ones it ignores", async () => {
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await put(`${SKILLS}/review/run.log`, "noise\n");
    gitRefuses("ls-files");

    await expect(shown()).resolves.toEqual([`kept changed ${REVIEW}`]);
    await expect(discardListed()).resolves.toEqual({
      restored: 0,
      deleted: 0,
      kept: 0,
    });
    expect(existsSync(join(root, SKILLS, "review/run.log"))).toBe(true);
  });

  it("leaves the files of a submodule and of a repo inside the repo alone, and still lists the others", async () => {
    const library = join(top, "library");
    await mkdir(library);
    await writeFile(join(library, "SKILL.md"), "---\nname: sub\n---\n");
    git(library, "init", "--quiet", "--initial-branch=main");
    git(library, "add", "--all");
    git(library, "commit", "--quiet", "-m", "library");
    git(
      root,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "--quiet",
      "add",
      library,
      `${SKILLS}/sub`,
    );
    await put(
      SHIP,
      "steps:\n  - skill: sub\n  - skill: review\n  - skill: nested\n",
    );
    shared();
    await put(`${SKILLS}/sub/mine.md`, "Mine.\n");
    await put(`${SKILLS}/nested/SKILL.md`, "---\nname: nested\n---\n");
    git(join(root, SKILLS, "nested"), "init", "--quiet");
    await put(`${SKILLS}/review/more.md`, "More.\n");

    await expect(shown()).resolves.toEqual([`new ${SKILLS}/review/more.md`]);
  });

  it("puts back a file whose name reads as a pattern, and no other", async () => {
    await put(`${SKILLS}/review/p[1].md`, "one\n");
    await put(`${SKILLS}/review/p1.md`, "one\n");
    shared();
    await put(`${SKILLS}/review/p[1].md`, "mine\n");
    const files = await listed();
    await put(`${SKILLS}/review/p1.md`, "mine\n");

    await expect(discard(files)).resolves.toEqual({
      restored: 1,
      deleted: 0,
      kept: 0,
    });

    await expect(textAt(`${SKILLS}/review/p[1].md`)).resolves.toBe("one\n");
    await expect(textAt(`${SKILLS}/review/p1.md`)).resolves.toBe("mine\n");
  });

  it("says a moved skill is deleted there and new here, and moves it back", async () => {
    await rename(join(root, SKILLS, "review"), join(root, SKILLS, "reviewing"));
    await put(
      `${SKILLS}/reviewing/SKILL.md`,
      "---\nname: review\n---\nReview twice.\n",
    );

    await expect(shown()).resolves.toEqual([
      `deleted ${REVIEW}`,
      `new ${SKILLS}/reviewing/SKILL.md`,
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 1,
      deleted: 1,
      kept: 0,
    });
    await expect(shown()).resolves.toEqual([]);
    await expect(textAt(REVIEW)).resolves.toBe(BASE[REVIEW]);
  });

  it("never touches what a link in place of a file leads to", async () => {
    await put("notes/mine.md", "Mine.\n");
    await put(`${SKILLS}/review/notes.md`, "Notes.\n");
    git(root, "add", `${SKILLS}/review/notes.md`);
    git(root, "commit", "--quiet", "-m", "notes");
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    await rm(join(root, SKILLS, "review/notes.md"));
    await symlink(
      "../../../notes/mine.md",
      join(root, SKILLS, "review/notes.md"),
    );

    await expect(shown()).resolves.toEqual([
      `deleted ${SKILLS}/review/notes.md`,
      "kept new notes/mine.md",
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 1,
      deleted: 0,
      kept: 0,
    });
    await expect(textAt(`${SKILLS}/review/notes.md`)).resolves.toBe("Notes.\n");
    await expect(textAt("notes/mine.md")).resolves.toBe("Mine.\n");
  });

  it("follows a skill the repo links to where git holds it, and keeps the files of a link made here", async () => {
    await put(
      ".agents/skills/linked/SKILL.md",
      "---\nname: linked\n---\nOnce.\n",
    );
    await put("notes/own/SKILL.md", "---\nname: own\n---\nMine.\n");
    await symlink("../../.agents/skills/linked", join(root, SKILLS, "linked"));
    await put(SHIP, "steps:\n  - skill: linked\n  - skill: own\n");
    shared();
    await put(".agents/skills/linked/more.md", "More.\n");
    await symlink("../../notes/own", join(root, SKILLS, "own"));
    await put("notes/own/more.md", "More.\n");

    await expect(shown()).resolves.toEqual([
      "new .agents/skills/linked/more.md",
      "kept new notes/own/more.md",
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 0,
      deleted: 1,
      kept: 0,
    });
  });

  it("puts back a skill renamed in place, and deletes no file the base ref holds", async () => {
    await put(`${SKILLS}/review/more.md`, "More.\n");
    shared();
    await put(REVIEW, "---\nname: check\n---\nReview once.\n");
    await put(SHIP, "steps:\n  - skill: check\n  - run: ./scripts/run.sh\n");

    await expect(shown()).resolves.toEqual([
      `changed ${SHIP}`,
      `changed ${REVIEW}`,
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 2,
      deleted: 0,
      kept: 0,
    });
    await expect(textAt(`${SKILLS}/review/more.md`)).resolves.toBe("More.\n");
    await expect(textAt(REVIEW)).resolves.toBe(BASE[REVIEW]);
  });

  it("leaves a listed file edited, made again or rewritten since, and says how many", async () => {
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await put(`${SKILLS}/review/more.md`, "More.\n");
    await rm(join(root, RUN));
    const files = await listed();
    await put(REVIEW, "---\nname: review\n---\nReview thrice.\n");
    await put(`${SKILLS}/review/more.md`, "Even more.\n");
    await put(RUN, "echo mine\n");

    await expect(discard(files)).resolves.toEqual({
      restored: 0,
      deleted: 0,
      kept: 3,
    });

    await expect(textAt(REVIEW)).resolves.toContain("Review thrice.");
    await expect(textAt(`${SKILLS}/review/more.md`)).resolves.toBe(
      "Even more.\n",
    );
    await expect(textAt(RUN)).resolves.toBe("echo mine\n");
  });

  it("never deletes a file the base ref holds under a name in another case", async () => {
    git(root, "mv", RUN, "scripts/Run.sh");
    git(root, "mv", `${SKILLS}/review`, `${SKILLS}/moving`);
    git(root, "mv", `${SKILLS}/moving`, `${SKILLS}/Review`);
    await put(SHIP, "steps:\n  - skill: review\n  - run: ./scripts/Run.sh\n");

    const files = (await listed()).filter(({ discarded }) => discarded);

    expect(files.filter(({ change }) => change === "new")).toEqual([]);
    await discard(files);
    await expect(textAt("scripts/Run.sh")).resolves.toBe(BASE[RUN]);
    await expect(textAt(`${SKILLS}/Review/SKILL.md`)).resolves.toBe(
      BASE[REVIEW],
    );
  });

  it("never puts a file back over one the disk holds under a name in another case", async () => {
    git(root, "mv", `${SKILLS}/review`, `${SKILLS}/moving`);
    git(root, "mv", `${SKILLS}/moving`, `${SKILLS}/Review`);
    const mine = "---\nname: review\n---\nReview twice.\n";
    await put(`${SKILLS}/Review/SKILL.md`, mine);
    const oneFile = existsSync(join(root, REVIEW));

    const files = (await listed()).filter(({ discarded }) => discarded);

    expect(files.map(({ path }) => path)).toEqual(oneFile ? [] : [REVIEW]);
    await expect(textAt(`${SKILLS}/Review/SKILL.md`)).resolves.toBe(mine);
  });

  it("touches nothing of a new flow whose file is a link", async () => {
    const created = await bed.commands.execute(
      new CreateFlowFileCommand({ repoId, level: "project", name: "release" }),
    );
    await rm(join(root, ".verdikt/flows/release.yaml"));
    await put("kept/release.yaml", "steps:\n  - run: ./scripts/new.sh\n");
    await put("scripts/new.sh", "echo new\n");
    await symlink(
      "../../kept/release.yaml",
      join(root, ".verdikt/flows/release.yaml"),
    );
    const files = (await deletion(created.id)) ?? [];

    await expect(
      bed.commands.execute(new DeleteFlowCommand({ id: created.id, files })),
    ).rejects.toThrow(FlowFileNotDeletedException);

    await expect(textAt("scripts/new.sh")).resolves.toBe("echo new\n");
  });

  it("never deletes a flow the base ref has got since the list", async () => {
    const release = ".verdikt/flows/release.yaml";
    const created = await bed.commands.execute(
      new CreateFlowFileCommand({ repoId, level: "project", name: "release" }),
    );
    await put(release, "steps:\n  - run: ./scripts/new.sh\n");
    await put("scripts/new.sh", "echo new\n");
    const files = (await deletion(created.id)) ?? [];
    expect(files.map(({ path }) => path)).toEqual([release, "scripts/new.sh"]);
    shared();
    await behind({
      [release]: "steps:\n  - run: ./scripts/new.sh\n  - ask: Go?\n",
    });
    await put("scripts/new.sh", "echo mine\n");

    await expect(deletion(created.id)).resolves.toBeNull();
    await expect(
      bed.commands.execute(new DeleteFlowCommand({ id: created.id, files })),
    ).rejects.toThrow(FlowNotDeletedException);
    await expect(textAt("scripts/new.sh")).resolves.toBe("echo mine\n");
  });

  it("never deletes a new flow committed here while git cannot name the base ref", async () => {
    const release = ".verdikt/flows/release.yaml";
    const created = await bed.commands.execute(
      new CreateFlowFileCommand({ repoId, level: "project", name: "release" }),
    );
    await put(release, "steps:\n  - ask: Go?\n");
    shared();
    gitRefuses("symbolic-ref", "for-each-ref");

    await expect(deletion(created.id)).resolves.toBeNull();
    await expect(
      bed.commands.execute(
        new DeleteFlowCommand({ id: created.id, files: [] }),
      ),
    ).rejects.toThrow(FlowNotDeletedException);
    await expect(textAt(release)).resolves.toContain("Go?");
  });

  it("deletes a new flow of a repo with no remote", async () => {
    git(root, "update-ref", "-d", "refs/remotes/origin/main");
    const created = await bed.commands.execute(
      new CreateFlowFileCommand({ repoId, level: "project", name: "release" }),
    );

    const files = (await deletion(created.id)) ?? [];
    await expect(
      bed.commands.execute(new DeleteFlowCommand({ id: created.id, files })),
    ).resolves.toEqual({ restored: 0, deleted: 1, kept: 0 });
  });

  it("knows a file whose accents the disk writes in another form", async () => {
    const composed = `${SKILLS}/review/\u00e9t\u00e9.md`;
    const decomposed = composed.normalize("NFD");
    await put(decomposed, "one\n");
    git(root, "-c", "core.precomposeunicode=true", "add", "--all");
    shared();
    if (!existsSync(join(root, composed))) {
      return;
    }

    await expect(shown()).resolves.toEqual([]);
    await put(decomposed, "two\n");
    await expect(shown()).resolves.toEqual([`changed ${composed}`]);
    await discardListed();
    await expect(textAt(decomposed)).resolves.toBe("one\n");
  });

  it("keeps the files a link the repo holds leads to, changed or deleted", async () => {
    await put("packages/lib/api.ts", "one\n");
    await put("packages/lib/old.ts", "old\n");
    await put(".gitignore", "node_modules\n");
    await symlink("../../../packages/lib", join(root, SKILLS, "review/lib"));
    shared();
    await put("packages/lib/api.ts", "two\n");
    await rm(join(root, "packages/lib/old.ts"));
    await put("packages/lib/node_modules/z/index.js", "z\n");

    await expect(shown()).resolves.toEqual([
      "kept changed packages/lib/api.ts",
      "kept deleted packages/lib/old.ts",
    ]);
    const { folders } = await bed.module
      .get(SkillService)
      .changedIn({ names: ["review"], root, commit: "HEAD" });
    expect(folders).not.toContain("packages/lib/node_modules/z");
  });

  it("finds at the base ref a script whose name starts with a colon", async () => {
    await put(SHIP, "steps:\n  - run: ./:x.sh\n");
    await put(":x.sh", "echo x\n");
    shared();

    await expect(shown()).resolves.toEqual([]);
  });

  it("says an edit git was told to look past, and leaves it", async () => {
    git(root, "update-index", "--skip-worktree", RUN);
    await put(RUN, "echo mine\n");

    await expect(shown()).resolves.toEqual([`kept changed ${RUN}`]);
  });

  it("puts back a script the flow names in a skill it only may run", async () => {
    const inSkill = `${SKILLS}/polish/run.sh`;
    await put(inSkill, "echo once\n");
    await put(
      SHIP,
      `inputs:\n  parts:\n    type: list\nsteps:\n  - run: ./${inSkill}\n  - skill: review\n    foreach: \${{ inputs.parts }}\n`,
    );
    shared();
    await put(inSkill, "echo mine\n");

    await expect(shown()).resolves.toEqual([`changed ${inSkill}`]);
  });

  it("sees no change in a large script Git LFS holds", async () => {
    const large = Buffer.alloc(300 * 1024, "a");
    const oid = createHash("sha256").update(large).digest("hex");
    await put(
      RUN,
      `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${String(large.length)}\n`,
    );
    shared();
    await writeFile(join(root, RUN), large);

    await expect(shown()).resolves.toEqual([]);
  });

  it("deletes nothing when git could not put the changed files back", async () => {
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await put(`${SKILLS}/review/more.md`, "More.\n");
    const files = await listed();
    gitRefuses("restore");

    await expect(discard(files)).rejects.toThrow(
      FlowLocalNotDiscardedException,
    );
    await expect(textAt(`${SKILLS}/review/more.md`)).resolves.toBe("More.\n");
  });

  it("touches no file that changed after the list was shown", async () => {
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    const files = await listed();
    await put(`${SKILLS}/review/more.md`, "More.\n");
    await put(RUN, "echo mine\n");

    await expect(discard(files)).resolves.toEqual({
      restored: 1,
      deleted: 0,
      kept: 0,
    });

    await expect(textAt(`${SKILLS}/review/more.md`)).resolves.toBe("More.\n");
    await expect(textAt(RUN)).resolves.toBe("echo mine\n");
  });

  it("says nothing changed of a script git could not read at the base ref, and never deletes it", async () => {
    await put(RUN, "echo mine\n");
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await bed.queries.execute(
      new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
    );
    gitRefuses("ls-tree");
    await put("scripts/other.sh", "echo other\n");
    await put(SHIP, `${BASE[SHIP]}  - run: ./scripts/other.sh\n`);

    expect((await shown()).filter((file) => file.includes("scripts/"))).toEqual(
      [`changed ${RUN}`],
    );
  });

  it("keeps a script git ignores, though the flow runs it", async () => {
    await put(SHIP, `${BASE[SHIP]}  - run: ./scripts/made.log\n`);
    await put("scripts/made.log", "echo made\n");

    await expect(shown()).resolves.toEqual([
      `changed ${SHIP}`,
      "kept new scripts/made.log",
    ]);
  });

  it("announces the skills an item of a foreach may name, and keeps them", async () => {
    await put(
      SHIP,
      "inputs:\n  parts:\n    type: list\nsteps:\n  - skill: review\n    foreach: ${{ inputs.parts }}\n",
    );
    shared();
    await put(REVIEW, "---\nname: review\n---\nReview twice.\n");
    await put(
      `${SKILLS}/polish/SKILL.md`,
      "---\nname: polish\n---\nPolish twice.\n",
    );

    await expect(shown()).resolves.toEqual([
      `changed ${REVIEW}`,
      `kept changed ${SKILLS}/polish/SKILL.md`,
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 1,
      deleted: 0,
      kept: 0,
    });
    await expect(textAt(`${SKILLS}/polish/SKILL.md`)).resolves.toContain(
      "Polish twice.",
    );
  });

  it("says a skill deleted here is deleted, and puts it back whole", async () => {
    await put(`${SKILLS}/review/more.md`, "More.\n");
    shared();
    await rm(join(root, SKILLS, "review"), { recursive: true });

    await expect(shown()).resolves.toEqual([
      `deleted ${SKILLS}/review/more.md`,
      `deleted ${REVIEW}`,
    ]);
    await expect(discardListed()).resolves.toEqual({
      restored: 2,
      deleted: 0,
      kept: 0,
    });
    await expect(textAt(REVIEW)).resolves.toBe(BASE[REVIEW]);
  });

  it("keeps the folder that took the place of a file, with what it holds", async () => {
    await rm(join(root, RUN));
    await put(`${RUN}/mine.txt`, "Mine.\n");

    await expect(shown()).resolves.toEqual([`kept changed ${RUN}`]);
    await expect(
      discard([{ path: RUN, change: "changed", digest: null }]),
    ).resolves.toEqual({
      restored: 0,
      deleted: 0,
      kept: 1,
    });
    await expect(textAt(`${RUN}/mine.txt`)).resolves.toBe("Mine.\n");
  });

  describe("in a checkout behind the base ref", () => {
    it("lists no local change of a flow only the base ref changed", async () => {
      await behind({
        [SHIP]: `${BASE[SHIP]}  - skill: polish\n`,
        [REVIEW]: "---\nname: review\n---\nReview on main.\n",
        [RUN]: "echo main\n",
        [`${SKILLS}/review/added.md`]: "Added.\n",
      });

      await expect(shown()).resolves.toEqual([]);
    });

    it("keeps the files only the base ref changed when another is changed here", async () => {
      await behind({
        [REVIEW]: "---\nname: review\n---\nReview on main.\n",
        [RUN]: "echo main\n",
      });
      await put(RUN, "echo mine\n");

      await expect(shown()).resolves.toEqual([
        `changed ${RUN}`,
        `kept changed ${REVIEW}`,
      ]);
      await expect(discard(await listed())).resolves.toEqual({
        restored: 1,
        deleted: 0,
        kept: 1,
      });
      await expect(textAt(REVIEW)).resolves.toBe(BASE[REVIEW]);
    });

    it("lists no change of a file git was told to look past, when only the base ref changed it", async () => {
      await behind({ [RUN]: "echo main\n" });
      git(root, "update-index", "--skip-worktree", RUN);

      await expect(shown()).resolves.toEqual([]);
      await put(RUN, "echo mine\n");
      await expect(shown()).resolves.toEqual([`kept changed ${RUN}`]);
    });

    it("discards nothing while git cannot tell which side changed a file", async () => {
      await behind({ [RUN]: "echo main\n" });
      gitRefuses("merge-base");

      await expect(shown()).resolves.toEqual([`kept changed ${RUN}`]);
    });
  });

  it("sees no change where git sees none: line ends it converts, and files Git LFS holds", async () => {
    const pointer =
      "version https://git-lfs.github.com/spec/v1\noid sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824\nsize 5\n";
    await put(`${SKILLS}/review/picture.png`, pointer);
    shared();
    await put(".gitattributes", "*.sh text eol=crlf\n*.png filter=lfs -text\n");
    await put(RUN, "echo once\r\n");
    await put(`${SKILLS}/review/picture.png`, "hello");

    await expect(shown()).resolves.toEqual([]);
    await put(RUN, "echo twice\r\n");
    await put(`${SKILLS}/review/picture.png`, "hullo");
    await expect(shown()).resolves.toEqual([
      `changed ${RUN}`,
      `changed ${SKILLS}/review/picture.png`,
    ]);
  });
});
