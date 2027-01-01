import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";

import { Injectable } from "@nestjs/common";

const zip = promisify(gzip);

const unzip = promisify(gunzip);

export interface PackedChunk {
  hash: string;
  gzip: Uint8Array;
}

@Injectable()
export class ConversationChunkDomainService {
  public hashOf(raw: Uint8Array): string {
    return createHash("sha256").update(raw).digest("hex");
  }

  public async pack(raw: Uint8Array): Promise<PackedChunk> {
    return { hash: this.hashOf(raw), gzip: new Uint8Array(await zip(raw)) };
  }

  public async unpack(
    { hash, gzip: packed }: PackedChunk,
    { largestBytes }: { largestBytes: number },
  ): Promise<Uint8Array | null> {
    try {
      const raw = await unzip(packed, {
        maxOutputLength: largestBytes,
      });
      return this.hashOf(raw) === hash ? raw : null;
    } catch {
      return null;
    }
  }
}
