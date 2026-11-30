import { Injectable } from "@nestjs/common";
import {
  documentContentHash,
  isDocumentText,
} from "@repo/server-contract/document-content";
import {
  documentKindOf,
  documentPathRefusal,
  SYNC_DOCUMENT_MAX_BYTES,
} from "@repo/server-contract/document-path";

export interface TaskDocumentScope {
  folder: string;
  added: ReadonlySet<string>;
}

export interface ShareableContent {
  contentHash: string;
  size: number;
}

@Injectable()
export class ShareableDocumentDomainService {
  public isTaskDocument(
    { folder, added }: TaskDocumentScope,
    path: string,
  ): boolean {
    if (documentPathRefusal(path) !== null || documentKindOf(path) === null) {
      return false;
    }
    return added.has(path) || this.isNamedIn(folder, path);
  }

  public maxBytesOf(path: string): number | null {
    const kind = documentKindOf(path);
    return kind === null ? null : SYNC_DOCUMENT_MAX_BYTES[kind];
  }

  public async contentOf(
    path: string,
    bytes: Uint8Array,
  ): Promise<ShareableContent | null> {
    const maxBytes = this.maxBytesOf(path);
    if (
      maxBytes === null ||
      bytes.byteLength > maxBytes ||
      !isDocumentText(bytes)
    ) {
      return null;
    }
    return {
      contentHash: await documentContentHash(bytes),
      size: bytes.byteLength,
    };
  }

  private isNamedIn(folder: string, path: string): boolean {
    if (!path.startsWith(`${folder}/`)) {
      return false;
    }
    const name = path.slice(folder.length + 1);
    return name !== "" && !name.includes("/");
  }
}
