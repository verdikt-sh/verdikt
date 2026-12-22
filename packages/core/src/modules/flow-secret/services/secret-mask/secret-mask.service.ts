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

function maskable(values: readonly MaskedValue[]): MaskedValue[] {
  return values.filter(({ value }) => value.length >= MIN_SECRET_LENGTH);
}

@Injectable()
export class SecretMaskService {
  private shelf: SecretShelf = EMPTY_SHELF;
  private readonly shell = new Map<string, string>();
  private readonly runs = new Map<string, readonly MaskedValue[]>();
  private mask: SecretMask;

  public constructor(private readonly masks: SecretMaskDomainService) {
    this.mask = masks.maskOf([]);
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

  public keepRun(runId: string, values: readonly MaskedValue[]): void {
    this.runs.set(runId, values);
    this.rebuild();
  }

  public forgetRun(runId: string): void {
    if (this.runs.delete(runId)) {
      this.rebuild();
    }
  }

  public maskWith(values: readonly MaskedValue[]): SecretMask {
    return this.masks.maskOf(maskable([...this.all(), ...values]));
  }

  private rebuild(): void {
    this.mask = this.masks.maskOf(maskable(this.all()));
  }

  private all(): MaskedValue[] {
    return [
      ...this.shelf.retired.map((value) => ({ name: null, value })),
      ...[...this.runs.values()].flat(),
      ...[...this.shell].map(([name, value]) => ({ name, value })),
      ...this.shelf.secrets.map(({ name, value }) => ({ name, value })),
    ];
  }
}
