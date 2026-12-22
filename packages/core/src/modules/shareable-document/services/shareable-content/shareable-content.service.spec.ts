import { ShareableContentService } from "@repo/core/modules/shareable-document/services/shareable-content/shareable-content.service";
import { documentContentHash } from "@repo/server-contract/document-content";
import { describe, expect, it } from "vitest";

const FOLDER = ".verdikt/tasks/fix-login";

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("ShareableContentService", () => {
  const shareable = new ShareableContentService();
  it("takes any file named directly in the task folder, whatever its kind", () => {
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/plan.md`)).toBe(true);
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/review.html`)).toBe(
      true,
    );
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/spec.pdf`)).toBe(true);
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/data.csv`)).toBe(true);
  });

  it("refuses a file outside the task folder, a nested file, another task's folder, or a hidden file", () => {
    expect(shareable.isTaskDocument(FOLDER, "docs/notes.md")).toBe(false);
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/deep/inner.md`)).toBe(
      false,
    );
    expect(
      shareable.isTaskDocument(FOLDER, ".verdikt/tasks/other/plan.md"),
    ).toBe(false);
    expect(shareable.isTaskDocument(FOLDER, "README.md")).toBe(false);
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/.env`)).toBe(false);
  });

  it("takes a file one level down under variants/<label>/, and no file deeper or in another subfolder", () => {
    expect(
      shareable.isTaskDocument(FOLDER, `${FOLDER}/variants/terse/plan.md`),
    ).toBe(true);
    expect(
      shareable.isTaskDocument(FOLDER, `${FOLDER}/variants/terse/a/plan.md`),
    ).toBe(false);
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/variants/plan.md`)).toBe(
      false,
    );
    expect(
      shareable.isTaskDocument(FOLDER, `${FOLDER}/variants/.terse/plan.md`),
    ).toBe(false);
    expect(
      shareable.isTaskDocument(FOLDER, `${FOLDER}/drafts/terse/plan.md`),
    ).toBe(false);
  });

  it("refuses a path the shared refusal list refuses", () => {
    expect(shareable.isTaskDocument(FOLDER, `${FOLDER}/%2e%2e.md`)).toBe(false);
  });

  it("gives the fingerprint and size of text bytes", async () => {
    const bytes = bytesOf("# Plan");

    await expect(
      shareable.contentOf(`${FOLDER}/plan.md`, bytes),
    ).resolves.toEqual({
      contentHash: await documentContentHash(bytes),
      size: bytes.byteLength,
    });
  });

  it("gives the fingerprint of the bytes of an image, a PDF or another file, text or not", async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0]);

    await expect(
      shareable.contentOf(`${FOLDER}/spec.pdf`, bytes),
    ).resolves.toEqual({
      contentHash: await documentContentHash(bytes),
      size: bytes.byteLength,
    });
    await expect(
      shareable.contentOf(`${FOLDER}/data.bin`, bytes),
    ).resolves.not.toBeNull();
  });

  it("refuses Markdown or HTML bytes that are not text, and a path of no kind", async () => {
    await expect(
      shareable.contentOf(`${FOLDER}/plan.md`, new Uint8Array([0x23, 0])),
    ).resolves.toBeNull();
    await expect(
      shareable.contentOf(`${FOLDER}/.env`, bytesOf("A=1")),
    ).resolves.toBeNull();
  });
});
