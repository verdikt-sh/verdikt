import type {
  FrictionArrival,
  FrictionVerdict,
  HookListeners,
  HookReceiverPort,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";

const FAKE_URL = "http://127.0.0.1:1";

export interface FakeHookDelivery {
  token: string;
  event: string;
  body: unknown;
}

export class FakeHookReceiverAdapter implements HookReceiverPort {
  private readonly numbers = new Map<string, number>();
  private listeners: HookListeners | null = null;

  public listens = 0;

  public listen(listeners: HookListeners): Promise<string> {
    if (this.listeners === null) {
      this.listens += 1;
      this.listeners = listeners;
    }
    return Promise.resolve(FAKE_URL);
  }

  public admit(token: string): void {
    this.numbers.set(token, 0);
  }

  public revoke(token: string): void {
    this.numbers.delete(token);
  }

  public close(): Promise<void> {
    this.listeners = null;
    return Promise.resolve();
  }

  public admitted(): string[] {
    return [...this.numbers.keys()];
  }

  public deliver({ token, event, body }: FakeHookDelivery): boolean {
    const last = this.numbers.get(token);
    if (last === undefined || this.listeners === null) {
      return false;
    }
    const n = last + 1;
    this.numbers.set(token, n);
    const bytes =
      body === undefined ? 0 : Buffer.byteLength(JSON.stringify(body));
    this.listeners.onReport({ token, n, event, body, bytes });
    return true;
  }

  public deliverFriction(arrival: FrictionArrival): FrictionVerdict | null {
    if (!this.numbers.has(arrival.token) || this.listeners === null) {
      return null;
    }
    return this.listeners.onFriction(arrival);
  }
}
