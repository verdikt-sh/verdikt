import { QueryBus } from "@nestjs/cqrs";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { DocumentSharingQuery } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.query";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  DOCUMENT_KINDS,
  documentKindOf,
} from "@repo/server-contract/document-path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a001";
const OWNER = "0190a3c2-7b1e-7c00-8000-00000000b001";
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff]);

describe("DocumentSharingQuery", () => {
  let bed: DocumentBed;

  function writePdf(slug: string): void {
    bed.disk.writeBytes({
      path: `${bed.taskFolderOf(slug)}/spec.pdf`,
      bytes: PDF,
    });
  }

  function sharing(taskId: string) {
    return bed.module
      .get(QueryBus)
      .execute(new DocumentSharingQuery({ taskId }));
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    await bed.module
      .get(PreferenceService)
      .attachOrganisation({ orgId: ORG_ID, owner: OWNER });
    await bed.shareable.follow(ORG_ID, {
      keptKinds: ["markdown", "html"],
      maxBytes: 20,
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("holds nothing back for a personal task, which is never shared", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    writePdf("fix-the-login");

    await expect(sharing(documentTaskId(1))).resolves.toEqual({ items: [] });
  });

  it("holds nothing back for a solo user, with no organisation, whatever the kind or size of a file", async () => {
    const solo = await bootDocuments();
    try {
      await solo.createTask({ index: 1, title: "Fix the login" });
      const folder = solo.taskFolderOf("fix-the-login");
      const names = [
        "plan.md",
        "review.html",
        "shot.png",
        "spec.pdf",
        "data.csv",
      ];
      for (const name of names) {
        solo.disk.writeBytes({ path: `${folder}/${name}`, bytes: PDF });
      }
      solo.disk.writeBytes({
        path: `${folder}/huge.pdf`,
        bytes: new Uint8Array(DEFAULT_DOCUMENT_SETTINGS.maxBytes + 1),
      });

      expect(names.map((name) => documentKindOf(name))).toEqual([
        ...DOCUMENT_KINDS,
      ]);
      await expect(
        solo.module
          .get(QueryBus)
          .execute(new DocumentSharingQuery({ taskId: documentTaskId(1) })),
      ).resolves.toEqual({ items: [] });
    } finally {
      await solo.module.close();
    }
  });

  it("lists the files of a shared task its organisation does not keep, with the reason and the limit", async () => {
    await bed.createTask({ index: 1, title: "Fix the login", orgId: ORG_ID });
    writePdf("fix-the-login");
    bed.disk.writeFile({
      path: `${bed.taskFolderOf("fix-the-login")}/plan.md`,
      content: "# A plan that runs past the limit",
    });
    bed.disk.writeFile({
      path: `${bed.taskFolderOf("fix-the-login")}/ok.md`,
      content: "ok",
    });

    await expect(sharing(documentTaskId(1))).resolves.toEqual({
      items: [
        { name: "plan.md", kind: "markdown", notShared: "size", maxBytes: 20 },
        { name: "spec.pdf", kind: "pdf", notShared: "kind", maxBytes: 20 },
      ],
    });
  });
});
