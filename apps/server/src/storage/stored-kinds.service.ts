import { Injectable } from "@nestjs/common";

import type {
  FixedKind,
  StoredKind,
  StoredKindName,
} from "~/storage/domain/stored-kind";

@Injectable()
export class StoredKindsService {
  readonly #kinds: StoredKind[] = [];

  readonly #fixed: FixedKind[] = [];

  public register(kind: StoredKind): void {
    this.#kinds.push(kind);
  }

  public registerFixed(kind: FixedKind): void {
    this.#fixed.push(kind);
  }

  public all(): readonly StoredKind[] {
    return this.#kinds;
  }

  public fixed(): readonly FixedKind[] {
    return this.#fixed;
  }

  public get(name: StoredKindName): StoredKind {
    const found = this.#kinds.find((kind) => kind.name === name);
    if (found === undefined) {
      throw new Error(`no module stores the kind ${name}`);
    }
    return found;
  }
}
