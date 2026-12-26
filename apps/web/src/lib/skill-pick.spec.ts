import { expect, it } from "vitest";

import { skillPickIn, skillPickText } from "~/lib/skill-pick";

it.each(["project", "personal"] as const)(
  "reads back the %s skill it wrote",
  (level) => {
    const pick = { skill: "acme:retitle", level };

    expect(skillPickIn(skillPickText(pick))).toEqual(pick);
  },
);

it.each(["retitle", "/retitle", " retitle "])(
  "reads %j as a name with no level",
  (text) => {
    expect(skillPickIn(text)).toEqual({ skill: "retitle", level: null });
  },
);

it.each(["", "two words", "/"])("reads no skill in %j", (text) => {
  expect(skillPickIn(text)).toBeNull();
});
