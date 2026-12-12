import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { testDatabaseKind } from "@repo/core/test-utils/database-under-test";
import {
  bootLoadUploads,
  type LoadUploadBed,
  writeLoadUploadScript,
} from "@repo/core/test-utils/load-upload-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SINCE = "2026-12-07T10:30:00.000Z";

const CHANGED = new PreferenceChangedEvent("loadSharing");

describe.runIf(testDatabaseKind() === "sqlite")("LoadSharingService", () => {
  let directory: string;
  let bed: LoadUploadBed;

  function checked(): Promise<void> {
    return bed.sharing.handle(new ServerCheckedEvent(bed.orgId()));
  }

  async function quiet(): Promise<void> {
    const { load } = bed.api;
    await bed.sharing.handle(CHANGED);
    load.shared.length = 0;
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-load-sharing-"));
    await writeLoadUploadScript(directory, { features: ["insights"] });
    bed = await bootLoadUploads(directory);
  });

  afterEach(async () => {
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("says no at a server check while the member has not said yes", async () => {
    await bed.connect();
    await quiet();

    await checked();

    expect(bed.api.load.shared).toEqual([false]);
  });

  it("says yes at a server check once the member said yes", async () => {
    await bed.connect();
    await bed.share(SINCE);
    await quiet();

    await checked();

    expect(bed.api.load.shared).toEqual([true]);
  });

  it("says no for an answer given to another organisation, or by another member", async () => {
    await bed.connect();
    const membership = await bed.membership();
    if (membership === null) throw new Error("no membership is kept");
    await bed.preferences.set("loadSharing", {
      ...membership,
      organisationId: "0190a3c2-7b1e-7c00-8000-0000000000ff",
      since: SINCE,
    });
    await quiet();
    await checked();
    await bed.preferences.set("loadSharing", {
      ...membership,
      memberId: "0190a3c2-7b1e-7c00-8000-0000000000fe",
      since: SINCE,
    });
    await quiet();
    await checked();

    expect(bed.api.load.shared).toEqual([false]);
  });

  it("tells the server as soon as the answer changes", async () => {
    await bed.connect();
    await quiet();

    await bed.share(SINCE);
    await bed.sharing.handle(CHANGED);

    expect(bed.api.load.shared.at(-1)).toBe(true);
  });

  it("says nothing when another preference changes", async () => {
    await bed.connect();
    await quiet();

    await bed.sharing.handle(new PreferenceChangedEvent("theme"));

    expect(bed.api.load.shared).toEqual([]);
  });

  it("says nothing to a server that does not offer Insights", async () => {
    await writeLoadUploadScript(directory, { features: ["load"] });
    await bed.connect();

    await checked();
    await bed.sharing.handle(CHANGED);

    expect(bed.api.load.shared).toEqual([]);
  });

  it("says nothing to an organisation it is not connected to", async () => {
    await bed.sharing.handle(new ServerCheckedEvent("unknown"));

    expect(bed.api.load.shared).toEqual([]);
  });

  it("sends once reconnected the answer that changed offline", async () => {
    await bed.connect();
    await quiet();
    await writeLoadUploadScript(directory, {
      answers: "unreachable",
      features: ["insights"],
    });
    await bed.check();

    await bed.share(SINCE);
    await bed.sharing.handle(CHANGED);
    expect(bed.api.load.shared).toEqual([]);

    await writeLoadUploadScript(directory, { features: ["insights"] });
    await bed.check();
    await bed.sharing.handle(CHANGED);

    expect(bed.api.load.shared.at(0)).toBe(true);
  });

  it("logs a server that could not be told, and tells it at the next check", async () => {
    const { load } = bed.api;
    await bed.connect();
    await quiet();
    load.sharingFails = true;

    await checked();

    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "the server could not be told whether the load is shared",
      }),
    );

    load.sharingFails = false;
    await bed.check();
    await bed.sharing.handle(CHANGED);

    expect(bed.api.load.shared.at(0)).toBe(false);
  });

  it("tells the server again after its connections could not be read", async () => {
    await bed.connect();
    await quiet();
    vi.spyOn(bed.server, "connections").mockRejectedValueOnce(
      new Error("no connection can be read"),
    );

    await bed.sharing.handle(CHANGED);
    await checked();

    expect(bed.api.load.shared).toEqual([false]);
  });
});
