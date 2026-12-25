import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import {
  PLUGIN_CLONE,
  PLUGIN_REPOSITORY,
} from "@repo/core/test-utils/organisation-plugin-testing";
import {
  bootSkills,
  enableClaudePlugins,
  IN_MEMORY_HOME,
  installClaudePlugins,
  keepPlugin,
  SKILL_BED_ROOT,
  type SkillBed,
} from "@repo/core/test-utils/skill-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const UNKNOWN_REPO = "0190a3c2-7b1e-7c00-8000-0000000000ff";

describe("SkillService", () => {
  let bed: SkillBed;

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the skills of the repo's root and of the user's Claude Code folder", async () => {
    bed = await bootSkills();
    bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
      { folder: "deploy", text: "Ship it.\n" },
      { folder: "tdd", text: "Project TDD.\n" },
    ]);
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "tdd", text: "Personal TDD.\n" },
    ]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([
      { name: "deploy", description: "Ship it." },
      { name: "tdd", description: "Personal TDD." },
    ]);
  });

  it("reads the personal skills from CLAUDE_CONFIG_DIR when the agent environment sets it", async () => {
    bed = await bootSkills({
      launchEnv: { CLAUDE_CONFIG_DIR: "/config/claude" },
    });
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "ignored", text: "" },
    ]);
    bed.disk.put("/config/claude/skills", [{ folder: "research", text: "" }]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([{ name: "research", description: null }]);
  });

  it("lists the skills of the organisation plugin under its namespace", async () => {
    bed = await bootSkills({ plugin: { namespace: "northwind" } });
    bed.disk.put(`${PLUGIN_CLONE}/skills`, [
      { folder: "review", text: "Review like Northwind.\n" },
    ]);
    bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "Project review.\n" },
    ]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([
      { name: "northwind:review", description: "Review like Northwind." },
      { name: "review", description: "Project review." },
    ]);
  });

  it("gives the organisation plugin's skills alone", async () => {
    bed = await bootSkills({ plugin: { namespace: "northwind" } });
    bed.disk.put(`${PLUGIN_CLONE}/skills`, [{ folder: "review", text: "" }]);
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "tdd", text: "" },
    ]);

    await expect(bed.module.get(SkillService).organisation()).resolves.toEqual([
      { name: "northwind:review", description: null },
    ]);
  });

  it("gives the personal skills alone, and one skill per name among several lists, by name", async () => {
    bed = await bootSkills();
    bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
      { folder: "deploy", text: "" },
    ]);
    bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
      { folder: "tdd", text: "Personal TDD.\n" },
    ]);
    const skills = bed.module.get(SkillService);

    const personal = await skills.personal();

    expect(personal).toEqual([{ name: "tdd", description: "Personal TDD." }]);
    expect(
      skills.unique([
        { name: "tdd", description: "Project TDD." },
        { name: "deploy", description: null },
        ...personal,
      ]),
    ).toEqual([
      { name: "deploy", description: null },
      { name: "tdd", description: "Personal TDD." },
    ]);
  });

  it("lists no organisation skill while the plugin is not cloned", async () => {
    bed = await bootSkills();
    bed.disk.put(`${PLUGIN_CLONE}/skills`, [{ folder: "review", text: "" }]);

    await expect(
      bed.module.get(SkillService).list(bed.repoId),
    ).resolves.toEqual([]);
  });

  describe("the file of a skill called by name", () => {
    const WORK_TREE = "/worktrees/fix-login";

    it("finds a project skill in the task's worktree, by the name its frontmatter gives", async () => {
      bed = await bootSkills();
      bed.disk.put(`${WORK_TREE}/.claude/skills`, [
        { folder: "code-review", text: "---\nname: review\n---\nReview.\n" },
      ]);

      await expect(
        bed.module.get(SkillService).fileOf("review", WORK_TREE),
      ).resolves.toBe(`${WORK_TREE}/.claude/skills/code-review/SKILL.md`);
    });

    it("finds a personal skill, which wins over a project skill of the same name", async () => {
      bed = await bootSkills();
      bed.disk.put(`${WORK_TREE}/.claude/skills`, [
        { folder: "tdd", text: "Project TDD.\n" },
      ]);
      bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
        { folder: "tdd", text: "Personal TDD.\n" },
      ]);

      await expect(
        bed.module.get(SkillService).fileOf("tdd", WORK_TREE),
      ).resolves.toBe(`${IN_MEMORY_HOME}/.claude/skills/tdd/SKILL.md`);
    });

    it("finds an organisation skill under the plugin's namespace", async () => {
      bed = await bootSkills({ plugin: { namespace: "northwind" } });
      bed.disk.put(`${PLUGIN_CLONE}/skills`, [{ folder: "review", text: "" }]);

      await expect(
        bed.module.get(SkillService).fileOf("northwind:review", null),
      ).resolves.toBe(`${PLUGIN_CLONE}/skills/review/SKILL.md`);
    });

    it("finds no file for a skill it does not know, nor for a project skill without a worktree", async () => {
      bed = await bootSkills();
      bed.disk.put(`${WORK_TREE}/.claude/skills`, [
        { folder: "deploy", text: "" },
      ]);
      const skills = bed.module.get(SkillService);

      await expect(skills.fileOf("research", WORK_TREE)).resolves.toBeNull();
      await expect(skills.fileOf("deploy", null)).resolves.toBeNull();
    });
  });

  describe("a skill an older run calls that is no longer here", () => {
    const WORK_TREE = "/worktrees/fix-login";
    const CLONE = "/data/organisation-plugins/northwind/agent-skills";
    const MIGRATE = [
      { folder: "migrate", text: "---\nname: db:migrate\n---\nMigrate.\n" },
    ];

    function hasLeft(name: string): Promise<boolean> {
      return bed.module
        .get(SkillService)
        .hasLeft(name, { path: WORK_TREE, repoId: bed.repoId });
    }

    it.each([
      ["the task's worktree", `${WORK_TREE}/.claude/skills`],
      ["the base of the repo", `${SKILL_BED_ROOT}/.claude/skills`],
      ["the personal skills", `${IN_MEMORY_HOME}/.claude/skills`],
    ])("is none whose name holds a colon in %s", async (_case, folder) => {
      bed = await bootSkills();
      bed.disk.put(folder, MIGRATE);

      await expect(hasLeft("db:migrate")).resolves.toBe(false);
    });

    it("is none of a plugin the user installed in Claude Code", async () => {
      bed = await bootSkills();
      installClaudePlugins(bed.claudePlugins, {
        plugins: [
          {
            key: "tools@local",
            name: "tools",
            githubRepository: null,
            skills: ["lint"],
          },
        ],
      });

      await expect(hasLeft("tools:lint")).resolves.toBe(false);
      await expect(hasLeft("tools:gone")).resolves.toBe(true);
    });

    it("is none the plugin folder an earlier Verdikt left on the device still holds", async () => {
      bed = await bootSkills();
      keepPlugin(bed.module, { namespace: "northwind", folder: CLONE });
      bed.disk.put(`${CLONE}/skills`, [
        { folder: "code-review", text: "---\nname: review\n---\nReview.\n" },
      ]);
      const skills = bed.module.get(SkillService);

      await expect(hasLeft("northwind:review")).resolves.toBe(false);
      await expect(hasLeft("northwind:gone")).resolves.toBe(true);
      await expect(hasLeft("eastwind:review")).resolves.toBe(true);
      await expect(skills.fileOf("northwind:review", null)).resolves.toBe(
        `${CLONE}/skills/code-review/SKILL.md`,
      );
      await expect(skills.list(bed.repoId)).resolves.toEqual([]);
    });

    it("is never one whose name holds no colon", async () => {
      bed = await bootSkills();

      await expect(hasLeft("review")).resolves.toBe(false);
    });
  });

  describe("the project skills of a repo with a base ref", () => {
    const commit = "abc1234def5678abc1234def5678abc1234def56";

    async function bootAtBase(
      tree: Readonly<Record<string, string>> | null,
    ): Promise<SkillService> {
      bed = await bootSkills();
      const repos = bed.module.get(RepoService);
      vi.spyOn(repos, "base").mockResolvedValue({
        ref: "origin/main",
        commit,
        refFile: `${SKILL_BED_ROOT}/.git/refs/remotes/origin/main`,
      });
      vi.spyOn(repos, "baseFiles").mockImplementation((input) =>
        Promise.resolve(
          tree === null || input.commit !== commit
            ? null
            : Object.entries(tree)
                .filter(([path]) => path.startsWith(`${input.folder}/`))
                .map(([path, text]) => ({
                  path: path.slice(input.folder.length + 1),
                  source: `${input.folder}/${path}`,
                  text,
                  bytes: Buffer.from(text),
                  executable: false,
                }))
                .filter(({ path }) => input.keep(path)),
        ),
      );
      bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
        { folder: "draft", text: "On a branch.\n" },
      ]);
      return bed.module.get(SkillService);
    }

    it("are the SKILL.md of each folder at that ref, whatever the working tree holds", async () => {
      const skills = await bootAtBase({
        ".claude/skills/deploy/SKILL.md": "Ship it.\n",
        ".claude/skills/deploy/notes.md": "Not a skill.\n",
        ".claude/skills/deploy/nested/SKILL.md": "Too deep.\n",
        ".claude/skills/SKILL.md": "In no folder.\n",
        "docs/SKILL.md": "Elsewhere.\n",
      });

      await expect(skills.list(bed.repoId)).resolves.toEqual([
        { name: "deploy", description: "Ship it." },
      ]);
      await expect(skills.levelOf(bed.repoId, "deploy")).resolves.toBe(
        "project",
      );
      await expect(skills.levelOf(bed.repoId, "draft")).resolves.toBe(
        "personal",
      );
    });

    it("are those of the working tree when git cannot read the ref", async () => {
      const skills = await bootAtBase(null);

      await expect(skills.list(bed.repoId)).resolves.toEqual([
        { name: "draft", description: "On a branch." },
      ]);
    });
  });

  describe("the level of a skill called by name", () => {
    it("tells a project skill, a personal one, which wins a shared name, and one it does not know", async () => {
      bed = await bootSkills({ plugin: { namespace: "northwind" } });
      bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
        { folder: "deploy", text: "" },
        { folder: "tdd", text: "" },
      ]);
      bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
        { folder: "tdd", text: "" },
      ]);
      const skills = bed.module.get(SkillService);

      await expect(skills.levelOf(bed.repoId, "deploy")).resolves.toBe(
        "project",
      );
      await expect(skills.levelOf(bed.repoId, "tdd")).resolves.toBe("personal");
      await expect(skills.levelOf(bed.repoId, "unknown")).resolves.toBe(
        "personal",
      );
      await expect(skills.levelOf(null, "deploy")).resolves.toBe("personal");
    });

    it("gives a skill under the organisation plugin's namespace the organisation level, and another plugin's the personal one", async () => {
      bed = await bootSkills({ plugin: { namespace: "northwind" } });
      const skills = bed.module.get(SkillService);

      await expect(
        skills.levelOf(bed.repoId, "northwind:review"),
      ).resolves.toBe("organisation");
      await expect(skills.levelOf(bed.repoId, "zp:okapi")).resolves.toBe(
        "personal",
      );
    });

    it("reads the installed plugins and the ones the repo enables", async () => {
      bed = await bootSkills({ plugin: { namespace: "northwind" } });
      bed.disk.put(`${PLUGIN_CLONE}/skills`, [{ folder: "review", text: "" }]);
      installClaudePlugins(bed.claudePlugins, {
        plugins: [
          {
            key: "nw-tools@northwind",
            name: "northwind-tools",
            githubRepository: PLUGIN_REPOSITORY.toUpperCase(),
            skills: ["release"],
          },
          {
            key: "lab@local",
            name: "lab",
            githubRepository: null,
            skills: ["probe", "review"],
          },
          {
            key: "zp@zoo",
            name: "zp",
            githubRepository: "zoo/plugins",
            skills: ["okapi"],
          },
        ],
      });
      enableClaudePlugins(bed.claudePlugins, {
        repoRoot: SKILL_BED_ROOT,
        keys: ["lab@local"],
      });
      const skills = bed.module.get(SkillService);

      await expect(
        skills.levelOf(bed.repoId, "northwind-tools:release"),
      ).resolves.toBe("organisation");
      await expect(skills.levelOf(bed.repoId, "release")).resolves.toBe(
        "organisation",
      );
      await expect(skills.levelOf(bed.repoId, "lab:probe")).resolves.toBe(
        "project",
      );
      await expect(skills.levelOf(bed.repoId, "probe")).resolves.toBe(
        "project",
      );
      await expect(skills.levelOf(null, "probe")).resolves.toBe("personal");
      await expect(skills.levelOf(bed.repoId, "review")).resolves.toBe(
        "personal",
      );
      await expect(skills.levelOf(bed.repoId, "okapi")).resolves.toBe(
        "personal",
      );
    });

    it("tells the level of a skill the user cannot invoke, which an agent may still call", async () => {
      const hidden = "---\nuser-invocable: false\n---\n";
      bed = await bootSkills({ plugin: { namespace: "northwind" } });
      bed.disk.put(`${SKILL_BED_ROOT}/.claude/skills`, [
        { folder: "conventions", text: hidden },
        { folder: "notes", text: "" },
      ]);
      bed.disk.put(`${IN_MEMORY_HOME}/.claude/skills`, [
        { folder: "notes", text: hidden },
        { folder: "triage", text: hidden },
      ]);
      bed.disk.put(`${PLUGIN_CLONE}/skills`, [
        { folder: "triage", text: "" },
        { folder: "style", text: hidden },
      ]);
      const skills = bed.module.get(SkillService);

      await expect(skills.levelOf(bed.repoId, "conventions")).resolves.toBe(
        "project",
      );
      await expect(skills.levelOf(bed.repoId, "notes")).resolves.toBe(
        "personal",
      );
      await expect(skills.levelOf(bed.repoId, "triage")).resolves.toBe(
        "personal",
      );
      await expect(skills.levelOf(bed.repoId, "style")).resolves.toBe(
        "organisation",
      );
    });

    it("reads the installed plugins under the folder CLAUDE_CONFIG_DIR names", async () => {
      bed = await bootSkills({
        plugin: { namespace: "northwind" },
        launchEnv: { CLAUDE_CONFIG_DIR: "/elsewhere/claude" },
      });
      installClaudePlugins(bed.claudePlugins, {
        configFolder: "/elsewhere/claude",
        plugins: [
          {
            key: "nw-tools@northwind",
            name: "northwind-tools",
            githubRepository: PLUGIN_REPOSITORY,
            skills: ["release"],
          },
        ],
      });

      await expect(
        bed.module.get(SkillService).levelOf(bed.repoId, "release"),
      ).resolves.toBe("organisation");
    });

    it("gives every plugin skill the personal level while the organisation plugin is not cloned", async () => {
      bed = await bootSkills();

      await expect(
        bed.module.get(SkillService).levelOf(bed.repoId, "northwind:review"),
      ).resolves.toBe("personal");
    });
  });

  it("says a repo it does not know is gone", async () => {
    bed = await bootSkills();

    await expect(
      bed.module.get(SkillService).list(UNKNOWN_REPO),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });
});
