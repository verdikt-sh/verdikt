import { Injectable } from "@nestjs/common";
import {
  EMPTY_SHELF,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import {
  type SecretMask,
  SecretMaskDomainService,
} from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";

@Injectable()
export class SecretMaskService {
  private shelf: SecretShelf = EMPTY_SHELF;
  private readonly shell = new Map<string, string>();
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

  private rebuild(): void {
    this.mask = this.masks.maskOf([
      ...this.shelf.retired.map((value) => ({ name: null, value })),
      ...[...this.shell].map(([name, value]) => ({ name, value })),
      ...this.shelf.secrets.map(({ name, value }) => ({ name, value })),
    ]);
  }
}
