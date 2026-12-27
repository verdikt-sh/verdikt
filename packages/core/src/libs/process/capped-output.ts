export interface CappedText {
  text: string;
  isCut: boolean;
}

export class CappedOutput {
  private readonly chunks: Uint8Array[] = [];
  private kept = 0;
  private isCut = false;

  public constructor(private readonly mostBytes: number) {}

  public take(bytes: Uint8Array): void {
    const piece = bytes.subarray(0, this.mostBytes - this.kept);
    this.isCut ||= piece.length < bytes.length;
    if (piece.length > 0) {
      this.chunks.push(piece);
      this.kept += piece.length;
    }
  }

  public read(): CappedText {
    const text = new TextDecoder().decode(Buffer.concat(this.chunks), {
      stream: this.isCut,
    });
    return { text, isCut: this.isCut };
  }
}
