import { Injectable } from "@nestjs/common";
import {
  EMPTY_SHELF,
  MIN_SECRET_LENGTH,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import {
  type MaskedValue,
  type SecretMask,
  SecretMaskDomainService,
} from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";

function partsOf(value: string): string[] {
  return [value, ...value.split(/\r?\n/u).map((line) => line.trim())];
}

function maskable(values: readonly MaskedValue[]): MaskedValue[] {
  return values
    .flatMap(({ name, value }) =>
      partsOf(value).map((part) => ({ name, value: part })),
    )
    .filter(({ value }) => value.length >= MIN_SECRET_LENGTH);
}

@Injectable()
export class SecretMaskService {
  private shelf: SecretShelf = EMPTY_SHELF;
  private readonly shell = new Map<string, string>();
  private readonly envFiles = new Map<string, Set<string>>();
  private readonly runs = new Map<string, readonly MaskedValue[]>();
  private readonly remembered = new Set<string>();
  private mask: SecretMask;
  private fleeting: { values: string; mask: SecretMask };

  public constructor(private readonly masks: SecretMaskDomainService) {
    this.mask = masks.maskOf([]);
    this.fleeting = { values: "[]", mask: this.mask };
  }

  public text(text: string): string {
    return this.mask.text(text);
  }

  public cutAt(text: string): number {
    return this.mask.cutAt(text);
  }

  public current(): SecretMask {
    return this.mask;
  }

  public keep(shelf: SecretShelf): void {
    this.shelf = shelf;
    this.rebuild();
  }

  public keepShell(name: string, value: string): void {
    if (this.shell.get(name) === value) {
      return;
    }
    this.shell.set(name, value);
    this.rebuild();
  }

  public keepEnvFile(found: ReadonlyMap<string, string>): void {
    if (found.size === 0) {
      return;
    }
    for (const [name, value] of found) {
      const known = this.envFiles.get(name) ?? new Set<string>();
      known.add(value);
      this.envFiles.set(name, known);
    }
    this.rebuild();
  }

  public keepRun(runId: string, values: readonly MaskedValue[]): void {
    this.runs.set(runId, values);
    this.rebuild();
  }

  public forgetRun(runId: string): void {
    const values = this.runs.get(runId) ?? [];
    this.runs.delete(runId);
    this.remember(values.map(({ value }) => value));
  }

  public remember(values: readonly string[]): void {
    for (const value of values) {
      this.remembered.add(value);
    }
    this.rebuild();
  }

  public ofFleeting(): SecretMask {
    const shelved = new Set(maskable(this.shelved()).map(({ value }) => value));
    const values = [
      ...new Set(
        maskable(this.unshelved())
          .map(({ value }) => value)
          .filter((value) => !shelved.has(value)),
      ),
    ].toSorted();
    const known = JSON.stringify(values);
    if (known !== this.fleeting.values) {
      this.fleeting = {
        values: known,
        mask: this.masks.maskOf(values.map((value) => ({ name: null, value }))),
      };
    }
    return this.fleeting.mask;
  }

  public maskWith(values: readonly MaskedValue[]): SecretMask {
    return this.masks.maskOf(maskable([...this.all(), ...values]));
  }

  private all(): MaskedValue[] {
    return [...this.unshelved(), ...this.shelved()];
  }

  private rebuild(): void {
    this.mask = this.masks.maskOf(maskable(this.all()));
  }

  private shelved(): MaskedValue[] {
    return [
      ...this.shelf.retired.map((value) => ({ name: null, value })),
      ...this.shelf.secrets.map(({ name, value }) => ({ name, value })),
    ];
  }

  private unshelved(): MaskedValue[] {
    return [
      ...[...this.remembered].map((value) => ({ name: null, value })),
      ...[...this.runs.values()].flat(),
      ...[...this.envFiles].flatMap(([name, values]) =>
        [...values].map((value) => ({ name, value })),
      ),
      ...[...this.shell].map(([name, value]) => ({ name, value })),
    ];
  }
}
