import { GetCommentAuthorQuery } from "@repo/core/modules/comment/queries/get-comment-author/get-comment-author.query";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { bootComments } from "@repo/core/test-utils/comment-testing";
import type { TaskCreationBed } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("GetCommentAuthorQueryHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootComments();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("answers who writes on this device, minting the local identity on first ask", async () => {
    const author = await bed.queries.execute(new GetCommentAuthorQuery());

    const identity = await bed.module
      .get(PreferenceService)
      .get("localIdentity");
    expect(author).toEqual({ id: identity?.owner, name: "You" });
  });
});
