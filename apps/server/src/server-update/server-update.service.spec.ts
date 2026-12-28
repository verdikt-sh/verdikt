import { describe, expect, it, vi } from "vitest";

import { InMemoryPublishedReleaseAdapter } from "~/server-update/adapters/published-release/in-memory-published-release.adapter";
import { InMemoryServerUpdateAdapter } from "~/server-update/adapters/server-update/in-memory-server-update.adapter";
import { ServerUpdateRefusedException } from "~/server-update/domain/server-update.exceptions";
import { ServerUpdateService } from "~/server-update/server-update.service";

const MEMBER = "member-1";

function serviceOf(version = "0.8.0"): {
  releases: InMemoryPublishedReleaseAdapter;
  service: ServerUpdateService;
  updates: InMemoryServerUpdateAdapter;
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
} {
  const updates = new InMemoryServerUpdateAdapter();
  const releases = new InMemoryPublishedReleaseAdapter();
  const info = vi.fn();
  const warn = vi.fn();
  return {
    updates,
    releases,
    info,
    warn,
    service: new ServerUpdateService(
      updates,
      releases,
      { getAppVersion: () => version },
      {
        countAppVersions: () =>
          Promise.resolve([{ version: "0.8.0", devices: 3 }]),
      },
      { info, warn },
    ),
  };
}

describe("ServerUpdateService", () => {
  it("starts an update and logs who asked", async () => {
    const { service, info } = serviceOf();

    await service.start({ version: "0.9.0", memberId: MEMBER });

    expect(info).toHaveBeenCalledWith("a server update started", {
      memberId: MEMBER,
      from: "0.8.0",
      to: "0.9.0",
    });
    await expect(service.read()).resolves.toMatchObject({
      version: "0.8.0",
      way: "compose",
      run: { version: "0.9.0", state: "updating" },
      appVersions: [{ version: "0.8.0", devices: 3 }],
    });
  });

  it.each(["0.8.0", "0.7.0", "0.9.0-beta.1", "https://evil.example/image"])(
    "refuses %s before its host hears of it, and logs who asked",
    async (version) => {
      const { service, updates, warn } = serviceOf();

      await expect(
        service.start({ version, memberId: MEMBER }),
      ).rejects.toThrow(ServerUpdateRefusedException);

      await expect(updates.read()).resolves.toBeNull();
      expect(warn).toHaveBeenCalledWith("a server update was refused", {
        memberId: MEMBER,
        from: "0.8.0",
        refusal: "version-refused",
      });
    },
  );

  it("refuses a release that was withdrawn, or that it cannot check", async () => {
    const { service, updates, releases, warn } = serviceOf();

    releases.isPublishedAnswer = false;
    await expect(
      service.start({ version: "0.9.0", memberId: MEMBER }),
    ).rejects.toMatchObject({ code: "SERVER_UPDATE.VERSION_REFUSED" });

    releases.isPublishedAnswer = null;
    await expect(
      service.start({ version: "0.9.0", memberId: MEMBER }),
    ).rejects.toMatchObject({ code: "SERVER_UPDATE.RELEASE_UNREAD" });

    await expect(updates.read()).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith("a server update was refused", {
      memberId: MEMBER,
      from: "0.8.0",
      refusal: "release-unread",
    });
  });

  it("starts one update when two admins ask at once", async () => {
    const { service } = serviceOf();

    const answers = await Promise.allSettled([
      service.start({ version: "0.9.0", memberId: MEMBER }),
      service.start({ version: "0.9.0", memberId: "member-2" }),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });

  it("still tells its version when its host does not answer", async () => {
    const { service, updates } = serviceOf();
    vi.spyOn(updates, "read").mockRejectedValue(new Error("timeout"));

    await expect(service.read()).resolves.toMatchObject({
      version: "0.8.0",
      run: null,
    });
  });
});
