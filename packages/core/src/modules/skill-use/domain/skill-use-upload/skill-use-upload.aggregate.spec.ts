import { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const AT = new Date("2026-12-01T10:00:00.000Z");
const LATER = new Date("2026-12-01T11:00:00.000Z");

describe("SkillUseUploadAggregate", () => {
  it("starts at the head of the file, under the organisation's id", () => {
    const upload = SkillUseUploadAggregate.start({ orgId: ORG, at: AT });

    expect({
      id: upload.id,
      orgId: upload.orgId,
      offset: upload.offset,
      createdAt: upload.createdAt,
      updatedAt: upload.updatedAt,
    }).toEqual({
      id: ORG,
      orgId: ORG,
      offset: 0,
      createdAt: AT,
      updatedAt: AT,
    });
  });

  it("moves forward and never back", () => {
    const upload = SkillUseUploadAggregate.start({ orgId: ORG, at: AT });

    upload.advance(120, LATER);
    expect({ offset: upload.offset, updatedAt: upload.updatedAt }).toEqual({
      offset: 120,
      updatedAt: LATER,
    });

    upload.advance(80, AT);
    upload.advance(120, AT);
    expect({ offset: upload.offset, updatedAt: upload.updatedAt }).toEqual({
      offset: 120,
      updatedAt: LATER,
    });
  });
});
