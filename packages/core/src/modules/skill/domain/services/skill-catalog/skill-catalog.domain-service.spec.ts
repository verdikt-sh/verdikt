import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";
import { describe, expect, it } from "vitest";

function file(folder: string, text: string): SkillFile {
  return { folder, text };
}

describe("SkillCatalogDomainService", () => {
  const catalog = new SkillCatalogDomainService();

  function listed(
    project: readonly SkillFile[],
    personal: readonly SkillFile[] = [],
  ) {
    return catalog.listed({ project, personal, organisation: null });
  }

  it("names a skill after its frontmatter, and describes it with its description", () => {
    expect(
      listed([
        file(
          "planning",
          "---\nname: create-plan\ndescription: Write a phased plan.\n---\n# Plan\n",
        ),
      ]),
    ).toEqual([{ name: "create-plan", description: "Write a phased plan." }]);
  });

  it("names a skill after its folder when the frontmatter gives no name, or there is none", () => {
    expect(
      listed([
        file("tdd", "---\ndescription: Red, then green.\n---\n"),
        file("write-docs", "Write the docs.\n"),
        file("blank-name", "---\nname: '  '\n---\n"),
      ]),
    ).toEqual([
      { name: "blank-name", description: null },
      { name: "tdd", description: "Red, then green." },
      { name: "write-docs", description: "Write the docs." },
    ]);
  });

  it("describes a skill with the first line of its body when the frontmatter gives no description", () => {
    expect(
      listed([
        file(
          "review",
          "---\nname: code-review\n---\n\n  \n  # Review a branch  \nMore.\n",
        ),
      ]),
    ).toEqual([{ name: "code-review", description: "# Review a branch" }]);
  });

  it("gives no description to a skill whose body is empty", () => {
    expect(listed([file("empty", "---\nname: empty\n---\n\n")])).toEqual([
      { name: "empty", description: null },
    ]);
  });

  it("cuts a description at 1,536 characters", () => {
    const [skill] = listed([
      file("long", `---\ndescription: ${"a".repeat(2000)}\n---\n`),
    ]);

    expect(skill?.description).toBe("a".repeat(1536));
  });

  it.each([
    ["a blank", "two words"],
    ["a control character", "bell\u0007"],
    ["over 64 characters", "a".repeat(65)],
  ])("leaves out a skill whose name holds %s", (_case, name) => {
    expect(
      listed([
        file("kept", "Kept.\n"),
        file("refused", `---\nname: "${name}"\n---\n`),
      ]),
    ).toEqual([{ name: "kept", description: "Kept." }]);
  });

  it("keeps a name of 64 characters, with a colon or a dot", () => {
    const name = `${"a".repeat(60)}:b.c`;

    expect(listed([file("x", `---\nname: ${name}\n---\n`)])).toEqual([
      { name, description: null },
    ]);
  });

  it("leaves out a skill the user cannot invoke", () => {
    expect(
      listed([
        file("hidden", "---\nuser-invocable: false\n---\n"),
        file("hidden-too", "---\nuser-invocable: False\n---\n"),
        file("shown", "---\nuser-invocable: true\n---\n"),
      ]),
    ).toEqual([{ name: "shown", description: null }]);
  });

  it("lets a personal skill win over a project skill of the same name", () => {
    expect(
      listed(
        [file("tdd", "Project.\n"), file("deploy", "Project deploy.\n")],
        [file("tdd", "Personal.\n")],
      ),
    ).toEqual([
      { name: "deploy", description: "Project deploy." },
      { name: "tdd", description: "Personal." },
    ]);
  });

  it("lets the last folder by name win when two folders of one source give the same name, whatever order they come in", () => {
    const alpha = file("alpha", "---\nname: deploy\n---\nAlpha.\n");
    const beta = file("beta", "---\nname: deploy\n---\nBeta.\n");
    const expected = [{ name: "deploy", description: "Beta." }];

    expect(listed([alpha, beta])).toEqual(expected);
    expect(listed([beta, alpha])).toEqual(expected);
    expect(listed([], [beta, alpha])).toEqual(expected);
  });

  it("sorts the skills by name", () => {
    expect(
      listed(
        [file("write-docs", ""), file("Code-review", "")],
        [file("create-plan", ""), file("research", "")],
      ).map((skill) => skill.name),
    ).toEqual(["Code-review", "create-plan", "research", "write-docs"]);
  });

  it("names an organisation skill after the plugin's namespace, beside a project skill of the same name", () => {
    expect(
      catalog.listed({
        project: [file("review", "Project review.\n")],
        personal: [],
        organisation: {
          namespace: "northwind",
          files: [
            file("review", "Northwind review.\n"),
            file("hidden", "---\nuser-invocable: false\n---\n"),
          ],
        },
      }),
    ).toEqual([
      { name: "northwind:review", description: "Northwind review." },
      { name: "review", description: "Project review." },
    ]);
  });

  it("places a skill in the source and folder the listing keeps for its name", () => {
    const sources = {
      project: [file("tdd", "Project TDD.\n"), file("deploy", "Deploy.\n")],
      personal: [file("test-first", "---\nname: tdd\n---\n")],
      organisation: {
        namespace: "northwind",
        files: [file("review", "Northwind review.\n")],
      },
    };

    expect(catalog.placeOf(sources, "tdd")).toEqual({
      source: "personal",
      folder: "test-first",
    });
    expect(catalog.placeOf(sources, "deploy")).toEqual({
      source: "project",
      folder: "deploy",
    });
    expect(catalog.placeOf(sources, "northwind:review")).toEqual({
      source: "organisation",
      folder: "review",
    });
    expect(catalog.placeOf(sources, "review")).toBeNull();
  });

  it("describes a skill whose quoted description starts below its key", () => {
    expect(
      listed([
        file(
          "olympiad",
          "---\nname: olympiad\ndescription:\n  \"Solve problems (IMO, Putnam)\n  with 'proofs'.\"\n---\n# Olympiad\n",
        ),
      ]),
    ).toEqual([
      {
        name: "olympiad",
        description: "Solve problems (IMO, Putnam) with 'proofs'.",
      },
    ]);
  });

  it("reads the frontmatter of a file saved with a byte order mark", () => {
    expect(
      listed([
        file("hidden", "\uFEFF---\nuser-invocable: false\n---\nHidden.\n"),
        file("shown", "\uFEFF---\nname: deploy\n---\nDeploy.\n"),
      ]),
    ).toEqual([{ name: "deploy", description: "Deploy." }]);
  });
});
