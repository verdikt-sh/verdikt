import type { KeepAwakePort } from "@repo/core/modules/keep-awake/adapters/keep-awake/keep-awake.port";

export class FakeKeepAwakeAdapter implements KeepAwakePort {
  public readonly told: boolean[] = [];

  public set(isAwake: boolean): void {
    this.told.push(isAwake);
  }
}
