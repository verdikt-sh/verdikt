import { Injectable } from "@nestjs/common";

const NOTHING = new Uint8Array();

export interface PieceMask {
  reach: number;
  bytes: (bytes: Uint8Array) => Uint8Array;
}

export interface PiecesOf {
  mask: PieceMask;
  largestBytes: number;
}

@Injectable()
export class MaskedPiecesDomainService {
  public async *of(
    source: AsyncIterable<Uint8Array>,
    { mask, largestBytes }: PiecesOf,
  ): AsyncGenerator<Uint8Array> {
    let before: Uint8Array = NOTHING;
    let held: Uint8Array = NOTHING;
    let cut = 0;
    const masked = (piece: Uint8Array): Uint8Array => {
      const window = Buffer.concat([before, piece]);
      const shown = mask.bytes(window).subarray(before.length);
      before = window.subarray(Math.max(0, window.length - mask.reach));
      return shown;
    };
    for await (const bytes of source) {
      held = Buffer.concat([held, bytes]);
      while (held.length >= largestBytes) {
        cut += 1;
        yield masked(held.subarray(0, largestBytes));
        held = held.subarray(largestBytes);
      }
    }
    if (held.length > 0 || cut === 0) {
      yield masked(held);
    }
  }

  public holdsSecret(value: Uint8Array, { bytes }: PieceMask): boolean {
    const closed = Buffer.concat([value, Buffer.alloc(1)]);
    return !closed.equals(bytes(closed));
  }
}
