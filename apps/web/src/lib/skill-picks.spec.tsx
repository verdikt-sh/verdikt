import type { FlowInput } from "@repo/sdk";
import { expect, it } from "vitest";

import { goneSkillsOf } from "~/lib/skill-picks";

const INPUT: FlowInput = {
  name: "skill",
  types: ["skill"],
  required: true,
  default: null,
  label: null,
  description: null,
  options: [],
  many: false,
  min: null,
  max: null,
  suggests: false,
  strict: false,
  secret: false,
  items: null,
  budget: null,
};
const OFFERED = {
  skills: [{ name: "retitle", description: null, level: "project" as const }],
  outranked: [],
  folders: { project: [], personal: [] },
  loading: false,
  failed: false,
  reread: () => {},
};

function goneFor(value: string, offered = {}) {
  return goneSkillsOf([INPUT], {
    values: { skill: value },
    skills: { ...OFFERED, ...offered },
  });
}

it("refuses a picked skill the start branch no longer offers", () => {
  expect(goneFor("project/retitle")).toEqual({});
  expect(goneFor("project/judge")).toEqual({
    skill: "/judge is not offered here any more. Choose another skill.",
  });
  expect(goneFor("personal/retitle")).toHaveProperty("skill");
});

it("leaves the pick alone while the skills are not known", () => {
  expect(goneFor("project/judge", { skills: [], loading: true })).toEqual({});
  expect(goneFor("project/judge", { skills: [], failed: true })).toEqual({});
});

it("leaves the default of the flow to the flow's own check", () => {
  expect(goneFor("judge")).toEqual({});
});
