import { OpenInAppMissingException } from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
import { OpenInService } from "@repo/core/modules/open-in/open-in.service";
import {
  bootOpenIn,
  type OpenInBed,
} from "@repo/core/test-utils/open-in-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FILE = "/fake/home/Downloads/verdikt-export-2026-11-13.zip";

describe("OpenInService", () => {
  let bed: OpenInBed;

  beforeEach(async () => {
    bed = await bootOpenIn();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("shows the file selected in Finder", async () => {
    await expect(
      bed.module.get(OpenInService).reveal(FILE),
    ).resolves.toMatchObject({ name: "Finder" });

    expect(bed.launcher.plans).toEqual([
      {
        itemId: "finder",
        program: "open",
        args: ["-R", FILE],
        cwd: "/",
        env: {},
      },
    ]);
  });

  it("says Finder could not be opened when open fails", async () => {
    bed.launcher.answer(
      { program: "open", args: ["-R", FILE] },
      { state: "exited", code: 1 },
    );

    await expect(bed.module.get(OpenInService).reveal(FILE)).rejects.toThrow(
      OpenInAppMissingException,
    );
  });
});
