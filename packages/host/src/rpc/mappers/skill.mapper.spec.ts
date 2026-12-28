import { ListSkillsQuery } from "@repo/core/modules/skill/queries/list-skills/list-skills.query";
import type { ListSkillsResponseDto } from "@repo/core/modules/skill/queries/list-skills/list-skills.response.dto";
import {
  toListSkillsQuery,
  toSkillList,
} from "@repo/host/rpc/mappers/skill.mapper";
import type { SkillList } from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

const REPO_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";

it("describes a list of skills the same way in core and in the contract", () => {
  expectTypeOf<SkillList>().toEqualTypeOf<ListSkillsResponseDto>();
});

it("asks for the skills of the repo the page chose", () => {
  const query = toListSkillsQuery({
    repoId: REPO_ID,
    agent: "codex",
    startRef: "refs/remotes/origin/next",
    taskId: null,
  });

  expect(query).toBeInstanceOf(ListSkillsQuery);
  expect(query.props).toEqual({
    repoId: REPO_ID,
    agent: "codex",
    startRef: "refs/remotes/origin/next",
    taskId: null,
  });
});

it("passes each skill through, described or not", () => {
  expect(
    toSkillList({
      skills: [
        {
          name: "create-plan",
          description: "Write a phased plan.",
          level: "project",
        },
        { name: "tdd", description: null, level: "personal" },
      ],
      outranked: [{ name: "tdd", description: "Red.", level: "project" }],
      folders: { project: [".codex/skills"], personal: ["~/.agents/skills"] },
    }),
  ).toEqual({
    skills: [
      {
        name: "create-plan",
        description: "Write a phased plan.",
        level: "project",
      },
      { name: "tdd", description: null, level: "personal" },
    ],
    outranked: [{ name: "tdd", description: "Red.", level: "project" }],
    folders: { project: [".codex/skills"], personal: ["~/.agents/skills"] },
  });
});
