import { LoadUploadAggregate } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import { describe, expect, it } from "vitest";

const SINCE = new Date("2026-12-07T09:00:00.000Z");
const TEN = new Date("2026-12-07T10:00:00.000Z");
const ELEVEN = new Date("2026-12-07T11:00:00.000Z");
const GROUP = { subject: "task", subjectId: "t-1", part: "script" };

function sentThrough(position: {
  hour: Date;
  group: typeof GROUP | null;
}): LoadUploadAggregate {
  const upload = LoadUploadAggregate.start({
    organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
    memberId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
    since: SINCE,
  });
  upload.sentThrough(position, position.hour);
  return upload;
}

describe("LoadUploadAggregate", () => {
  it("resumes after what was sent while it lies past the day the member chose to share", () => {
    const upload = sentThrough({ hour: TEN, group: GROUP });

    expect(upload.from(SINCE)).toEqual({ hour: TEN, group: GROUP });
  });

  it("starts from the day the member chose to share when nothing went past it", () => {
    const upload = sentThrough({ hour: TEN, group: GROUP });

    expect(upload.from(ELEVEN)).toEqual({ hour: ELEVEN, group: null });
  });

  it("keeps the rest of an hour half sent when sharing starts at that very hour", () => {
    const upload = sentThrough({ hour: TEN, group: GROUP });

    expect(upload.from(TEN)).toEqual({ hour: TEN, group: GROUP });
  });

  it("starts after an hour fully sent at the hour sharing starts", () => {
    const upload = sentThrough({ hour: TEN, group: null });

    expect(upload.from(TEN)).toEqual({ hour: TEN, group: null });
  });
});
