import {
  OpenInAppMissingException,
  OpenInProgramRefusedException,
} from "@repo/core/modules/open-in/domain/open-in/open-in.exceptions";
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

  it.each(["Tool.app", "Tool.APP", "Install.workflow", "Disk.sparsebundle"])(
    "refuses the bundle %s in the default app",
    async (name) => {
      bed.folders.addFolder(`/fake/home/${name}`);

      await expect(
        bed.module.get(OpenInService).openInDefaultApp(`/fake/home/${name}`),
      ).rejects.toThrow(OpenInProgramRefusedException);
      expect(bed.launcher.plans).toEqual([]);
    },
  );

  it("judges a file that is gone by its name, and lets the system say it is gone", async () => {
    const openIn = bed.module.get(OpenInService);

    await expect(
      openIn.openInDefaultApp("/fake/home/gone.pkg"),
    ).rejects.toThrow(OpenInProgramRefusedException);
    expect(bed.launcher.plans).toEqual([]);

    await openIn.openInDefaultApp("/fake/home/gone.zip");
    expect(bed.launcher.plans[0]?.args).toEqual(["/fake/home/gone.zip"]);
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
