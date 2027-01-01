import { Injectable } from "@nestjs/common";

@Injectable()
export class MemberDocumentLoadsService {
  readonly #running = new Map<string, number>();

  public begin(documentId: string): () => void {
    this.#running.set(documentId, (this.#running.get(documentId) ?? 0) + 1);
    let isOver = false;
    return () => {
      if (isOver) {
        return;
      }
      isOver = true;
      const left = (this.#running.get(documentId) ?? 1) - 1;
      if (left === 0) {
        this.#running.delete(documentId);
      } else {
        this.#running.set(documentId, left);
      }
    };
  }

  public isLoading(documentId: string): boolean {
    return this.#running.has(documentId);
  }
}
