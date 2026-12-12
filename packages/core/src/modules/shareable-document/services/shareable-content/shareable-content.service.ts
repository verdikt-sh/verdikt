import { Injectable } from "@nestjs/common";
import {
  documentContentHash,
  isDocumentText,
} from "@repo/server-contract/document-content";
import {
  documentKindOf,
  isTextDocumentKind,
} from "@repo/server-contract/document-path";

export interface ShareableContent {
  contentHash: string;
  size: number;
}

@Injectable()
export class ShareableContentService {
  public isTaskDocument(folder: string, path: string): boolean {
    return documentKindOf(path) !== null && this.isNamedIn(folder, path);
  }

  public async contentOf(
    path: string,
    bytes: Uint8Array,
  ): Promise<ShareableContent | null> {
    const kind = documentKindOf(path);
    if (kind === null || (isTextDocumentKind(kind) && !isDocumentText(bytes))) {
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
