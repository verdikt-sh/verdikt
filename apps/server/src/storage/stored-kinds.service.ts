import { Injectable } from "@nestjs/common";

import type { StoredKind, StoredKindName } from "~/storage/domain/stored-kind";

@Injectable()
export class StoredKindsService {
  readonly #kinds: StoredKind[] = [];

  public register(kind: StoredKind): void {
    this.#kinds.push(kind);
  }

  public all(): readonly StoredKind[] {
    return this.#kinds;
  }

  public get(name: StoredKindName): StoredKind {
    const found = this.#kinds.find((kind) => kind.name === name);
    if (found === undefined) {
      throw new Error(`no module stores the kind ${name}`);
    }
    return found;
  }
}
