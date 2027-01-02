import { Injectable } from "@nestjs/common";

import type {
  FixedKind,
  Leftovers,
  StoredKind,
  StoredKindName,
} from "~/storage/domain/stored-kind";

@Injectable()
export class StoredKindsService {
  readonly #kinds: StoredKind[] = [];

  readonly #fixed: FixedKind[] = [];

  readonly #leftovers: Leftovers[] = [];

  public register(kind: StoredKind): void {
    this.#kinds.push(kind);
  }

  public registerFixed(kind: FixedKind): void {
    this.#fixed.push(kind);
  }

  public registerLeftovers(leftovers: Leftovers): void {
    this.#leftovers.push(leftovers);
  }

  public all(): readonly StoredKind[] {
    return this.#kinds;
  }

  public fixed(): readonly FixedKind[] {
    return this.#fixed;
  }

  public leftovers(): readonly Leftovers[] {
    return this.#leftovers;
  }

  public get(name: StoredKindName): StoredKind {
    const found = this.#kinds.find((kind) => kind.name === name);
    if (found === undefined) {
      throw new Error(`no module stores the kind ${name}`);
    }
    return found;
  }
}
