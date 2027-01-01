import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import type { PieceMask } from "@repo/core/modules/conversation-upload/domain/services/masked-pieces/masked-pieces.domain-service";
import { BYTE_MASK } from "@repo/core/modules/flow-secret/domain/flow-secret/byte-mask.catalog";

const NOTHING = new Uint8Array();

export class LocalBytes {
  private readonly source: AsyncIterator<Uint8Array>;
  private readonly digest = createHash("sha256");
  private held: Uint8Array = NOTHING;
  private before: Uint8Array = NOTHING;
  private masked = false;
  private hiddenThere = false;

  public constructor(
    source: AsyncIterable<Uint8Array>,
    private readonly mask: PieceMask | null,
  ) {
    this.source = source[Symbol.asyncIterator]();
  }

  public get isMasked(): boolean {
    return this.masked;
  }

  public get isHiddenThere(): boolean {
    return this.hiddenThere;
  }

  public get hash(): string {
    return this.digest.copy().digest("hex");
  }

  public async matches(sent: Uint8Array): Promise<boolean> {
    const pieces: Uint8Array[] = [this.held];
    let length = this.held.length;
    while (length < sent.length) {
      const next = await this.source.next();
      if (next.done === true) {
        break;
      }
      pieces.push(next.value);
      length += next.value.length;
    }
    const read = Buffer.concat(pieces);
    const local = read.subarray(0, sent.length);
    this.held = read.subarray(sent.length);
    this.digest.update(local);
    const shown = this.shown(local);
    this.masked ||= !local.equals(shown);
    this.hiddenThere ||= shown.some(
      (byte, index) => byte !== BYTE_MASK && sent[index] === BYTE_MASK,
    );
    return Buffer.from(shown).equals(sent);
  }

  public async isOver(): Promise<boolean> {
    while (this.held.length === 0) {
      const next = await this.source.next();
      if (next.done === true) {
        return true;
      }
      this.held = next.value;
    }
    return false;
  }

  public async close(): Promise<void> {
    await this.source.return?.();
  }

  private shown(local: Uint8Array): Uint8Array {
    if (this.mask === null) {
      return local;
    }
    const { reach, bytes } = this.mask;
    const window = Buffer.concat([this.before, local]);
    const shown = bytes(window).subarray(this.before.length);
    this.before = window.subarray(Math.max(0, window.length - reach));
    return shown;
  }
}

@Injectable()
export class SentBytesDomainService {
  public against(
    source: AsyncIterable<Uint8Array>,
    { mask }: { mask: PieceMask | null },
  ): LocalBytes {
    return new LocalBytes(source, mask);
  }
}
