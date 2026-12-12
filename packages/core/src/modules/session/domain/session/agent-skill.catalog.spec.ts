import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  REPORT_ISSUE_SKILL,
  REPORT_ISSUE_SKILL_NAME,
} from "@repo/core/modules/session/domain/session/agent-skill.catalog";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../../../../../../", import.meta.url);

function written(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, ROOT)), "utf8");
}

describe("the agent skill catalog", () => {
  it("is the skill of this repository, byte for byte", () => {
    expect(REPORT_ISSUE_SKILL).toBe(
      written(`.claude/skills/${REPORT_ISSUE_SKILL_NAME}/SKILL.md`),
    );
  });

  it("names the skill as its folder and as its file do", () => {
    expect(REPORT_ISSUE_SKILL).toContain(
      `---\nname: ${REPORT_ISSUE_SKILL_NAME}\n`,
    );
  });
});
