import { CommentAuthorService } from "@repo/core/modules/comment/services/comment-author/comment-author.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { bootComments } from "@repo/core/test-utils/comment-testing";
import { bootOrganisations } from "@repo/core/test-utils/organisation-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("CommentAuthorService", () => {
  const opened: TaskCreationBed[] = [];

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((bed) => bed.module.close()));
  });

  async function authors() {
    const bed = await bootComments();
    opened.push(bed);
    const now = bed.clock.now();
    const { owner } = await bed.module
      .get(PreferenceService)
      .writeIdentity(now, null);
    return {
      authors: bed.module.get(CommentAuthorService),
      server: bed.module.get(ServerService),
      owner,
      now,
    };
  }

  it("calls the author You in solo", async () => {
    const { authors: service, now } = await authors();

    await expect(service.current(now)).resolves.toMatchObject({ name: "You" });
  });

  it("names the author as the member directory of their organization does", async () => {
    const { authors: service, server, owner, now } = await authors();
    vi.spyOn(server, "memberNames").mockResolvedValue(
      new Map([[owner, "Alex Martin"]]),
    );

    await expect(
      service.naming({ at: now, orgId: null }),
    ).resolves.toMatchObject({
      author: { id: owner, name: "Alex Martin" },
      memberNames: new Map([[owner, "Alex Martin"]]),
    });
  });

  it("follows a rename the directory learned", async () => {
    const { authors: service, server, owner, now } = await authors();
    const names = vi
      .spyOn(server, "memberNames")
      .mockResolvedValue(new Map([[owner, "Alex Martin"]]));
    await service.current(now);

    names.mockResolvedValue(new Map([[owner, "Alex M."]]));

    await expect(service.current(now)).resolves.toMatchObject({
      name: "Alex M.",
    });
  });

  it("signs a comment written while Personal is shown under no organisation", async () => {
    const bed = await bootOrganisations();
    try {
      const member = await bed.connect();
      await bed.preferences.set("currentOrganisation", null);
      const personal = await bed.personal();

      const author = await bed.module
        .get(CommentAuthorService)
        .current(bed.clock.now());

      expect(author).toMatchObject({
        id: personal.owner,
        orgId: personal.orgId,
      });
      expect(author.orgId).not.toBe(member.orgId);
    } finally {
      await bed.close();
    }
  });
});
