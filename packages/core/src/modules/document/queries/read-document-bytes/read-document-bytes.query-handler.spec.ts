import {
  DocumentNotDrawnException,
  DocumentTooLargeToShowException,
} from "@repo/core/modules/document/domain/document/document.exceptions";
import { ReadDocumentBytesQuery } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.query";
import type { DocumentBytesResponseDto } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.response.dto";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = documentTaskId(1);
const SLUG = "fix-the-login";
const FOLDER = `.verdikt/tasks/${SLUG}`;
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = new TextEncoder().encode("%PDF-1.7\n%%EOF\n");
const FIFTY_MIB = 50 * 1024 * 1024;

describe("ReadDocumentBytesQueryHandler", () => {
  let bed: DocumentBed;

  function readBytes(path: string): Promise<DocumentBytesResponseDto | null> {
    return bed.queries.execute(
      new ReadDocumentBytesQuery({ taskId: TASK_ID, path }),
    );
  }

  function write(name: string, bytes: Uint8Array): void {
    bed.disk.writeBytes({ path: `${bed.taskFolderOf(SLUG)}/${name}`, bytes });
  }

  beforeEach(async () => {
    bed = await bootDocuments();
    await bed.createTask({ index: 1, title: "Fix the login" });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("reads an image or a PDF whole, with its media type and size", async () => {
    write("shot.PNG", PNG);
    write("spec.pdf", PDF);

    await expect(readBytes(`${FOLDER}/shot.PNG`)).resolves.toEqual({
      name: "shot.PNG",
      bytes: PNG,
      mediaType: "image/png",
      size: 8,
    });
    await expect(readBytes(`${FOLDER}/spec.pdf`)).resolves.toEqual({
      name: "spec.pdf",
      bytes: PDF,
      mediaType: "application/pdf",
      size: PDF.byteLength,
    });
  });

  it.each([
    ["photo.jpg", "image/jpeg"],
    ["photo.jpeg", "image/jpeg"],
    ["anim.gif", "image/gif"],
    ["pic.webp", "image/webp"],
    ["logo.svg", "image/svg+xml"],
  ])("gives %j the media type %j", async (name, mediaType) => {
    write(name, PNG);

    await expect(readBytes(`${FOLDER}/${name}`)).resolves.toMatchObject({
      mediaType,
    });
  });

  it("reads a file of exactly 50 MiB, and refuses one byte more", async () => {
    write("edge.png", new Uint8Array(FIFTY_MIB));
    write("huge.pdf", new Uint8Array(FIFTY_MIB + 1));

    await expect(readBytes(`${FOLDER}/edge.png`)).resolves.toMatchObject({
      size: FIFTY_MIB,
    });
    await expect(readBytes(`${FOLDER}/huge.pdf`)).rejects.toBeInstanceOf(
      DocumentTooLargeToShowException,
    );
  });

  it("refuses a markdown, an HTML, any other file, or a hidden file", async () => {
    write("plan.md", PNG);
    write("page.html", PNG);
    write("notes.txt", PNG);
    write(".shot.png", PNG);

    for (const name of ["plan.md", "page.html", "notes.txt", ".shot.png"]) {
      await expect(readBytes(`${FOLDER}/${name}`)).rejects.toBeInstanceOf(
        DocumentNotDrawnException,
      );
    }
  });

  it("reads nothing for a file that is gone or a task it does not know", async () => {
    await expect(readBytes(`${FOLDER}/gone.png`)).resolves.toBeNull();
    await expect(
      bed.queries.execute(
        new ReadDocumentBytesQuery({
          taskId: documentTaskId(9),
          path: `${FOLDER}/gone.png`,
        }),
      ),
    ).resolves.toBeNull();
  });
});
