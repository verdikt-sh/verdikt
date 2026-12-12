import { extname } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  DocumentKind,
  FileKind,
} from "@repo/core/modules/document/domain/document/document.types";

const SNIFF_BYTES = 8 * 1024;
const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  ".7z",
  ".a",
  ".avi",
  ".bin",
  ".bmp",
  ".bz2",
  ".class",
  ".db",
  ".dll",
  ".dmg",
  ".dylib",
  ".eot",
  ".exe",
  ".flac",
  ".gif",
  ".gz",
  ".heic",
  ".icns",
  ".ico",
  ".iso",
  ".jar",
  ".jpeg",
  ".jpg",
  ".m4a",
  ".mkv",
  ".mov",
  ".mp3",
  ".mp4",
  ".node",
  ".o",
  ".ogg",
  ".otf",
  ".pdf",
  ".png",
  ".psd",
  ".pyc",
  ".rar",
  ".so",
  ".sqlite",
  ".tar",
  ".tgz",
  ".tif",
  ".tiff",
  ".ttf",
  ".wasm",
  ".wav",
  ".webm",
  ".webp",
  ".woff",
  ".woff2",
  ".xz",
  ".zip",
]);
const NUL = 0;

export interface FileHead {
  path: string;
  head: Uint8Array;
  kind: DocumentKind | null;
}

@Injectable()
export class FileKindDomainService {
  public readonly sniffBytes: number = SNIFF_BYTES;

  public of({ path, head, kind }: FileHead): FileKind {
    const extension = extname(path).toLowerCase();
    if (
      BINARY_EXTENSIONS.has(extension) ||
      kind === "image" ||
      kind === "pdf" ||
      !this.looksLikeText(head)
    ) {
      return "other";
    }
    return kind === "markdown" || kind === "html" ? kind : "text";
  }

  public text(bytes: Uint8Array): string | null {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  }

  private looksLikeText(head: Uint8Array): boolean {
    if (head.includes(NUL)) {
      return false;
    }
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
      return true;
    } catch {
      return false;
    }
  }
}
