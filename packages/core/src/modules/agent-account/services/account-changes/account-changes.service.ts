import { Injectable } from "@nestjs/common";

@Injectable()
export class AccountChangesService {
  private wake = Promise.withResolvers<void>();
  private readonly listeners = new Set<() => void>();
  private changes = 0;

  public get count(): number {
    return this.changes;
  }

  public changed(): void {
    this.changes += 1;
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
    for (const listener of this.listeners) {
      listener();
    }
  }

  public next(): Promise<void> {
    return this.wake.promise;
  }

  public listen(listener: () => void): void {
    this.listeners.add(listener);
  }
}
