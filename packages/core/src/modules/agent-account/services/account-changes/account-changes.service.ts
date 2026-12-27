import { Injectable } from "@nestjs/common";

@Injectable()
export class AccountChangesService {
  private wake = Promise.withResolvers<void>();
  private readonly listeners = new Set<() => void>();

  public changed(): void {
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
