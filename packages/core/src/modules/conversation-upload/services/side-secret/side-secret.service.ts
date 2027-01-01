import { Injectable } from "@nestjs/common";
import {
  MaskedPiecesDomainService,
  type PieceMask,
} from "@repo/core/modules/conversation-upload/domain/services/masked-pieces/masked-pieces.domain-service";
import type {
  KeptSideFile,
  KeptWhole,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { SessionService } from "@repo/core/modules/session/session.service";

const PACKED_STARTS = [
  Buffer.from([0x1f, 0x8b]),
  Buffer.from([0x28, 0xb5, 0x2f, 0xfd]),
  Buffer.from([0x04, 0x22, 0x4d, 0x18]),
  Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a]),
  Buffer.from("BZh"),
  Buffer.from("PK\u0003\u0004"),
] as const;

const ZLIB_START = 0x78;

const ZLIB_CHECK = 31;

@Injectable()
export class SideSecretService {
  public constructor(
    private readonly pieces: MaskedPiecesDomainService,
    private readonly sessions: SessionService,
  ) {}

  public async secretIn({
    sessionId,
    kept,
    file,
    mask,
  }: {
    sessionId: string;
    kept: KeptWhole;
    file: KeptSideFile;
    mask: PieceMask;
  }): Promise<"holds-secret" | "unsure" | null> {
    if (mask.reach === 0) {
      return null;
    }
    for await (const value of this.sessions.kept.valuesOf(sessionId, {
      copy: kept.copy,
      path: file.path,
    })) {
      if (value === null || this.isPacked(value)) {
        return "unsure";
      }
      if (this.pieces.holdsSecret(value, mask)) {
        return "holds-secret";
      }
    }
    return null;
  }

  private isPacked(value: Uint8Array): boolean {
    const [first = 0, second = 0] = value;
    const isDeflated =
      first === ZLIB_START && (first * 256 + second) % ZLIB_CHECK === 0;
    return (
      isDeflated ||
      PACKED_STARTS.some((start) =>
        start.every((byte, index) => value[index] === byte),
      )
    );
  }
}
