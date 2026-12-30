import type { KeepAwakePort } from "@repo/core/modules/keep-awake/adapters/keep-awake/keep-awake.port";

export type KeepAwakeDelegate = (isAwake: boolean) => void;

export class DelegatedKeepAwakeAdapter implements KeepAwakePort {
  public constructor(private readonly delegate: KeepAwakeDelegate) {}

  public set(isAwake: boolean): void {
    this.delegate(isAwake);
  }
}
