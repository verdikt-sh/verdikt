import {
  type FrictionArrival,
  type FrictionVerdict,
  type HookHandlers,
  type HookReceiverPort,
  type OnOutputArrival,
  type OutputVerdict,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";

const FAKE_URL = "http://127.0.0.1:1";

export interface FakeHookDelivery {
  token: string;
  event: string;
  body: unknown;
}

interface FakeOutputArrival {
  token: string;
  text: string;
}

type FakeOutputAnswer = OutputVerdict | "unknown token";

export class FakeHookReceiverAdapter implements HookReceiverPort {
  private readonly numbers = new Map<string, number>();
  private readonly channels = new Map<string, OnOutputArrival>();
  private handlers: HookHandlers | null = null;

  public listens = 0;

  public listen(handlers: HookHandlers): Promise<string> {
    if (this.handlers === null) {
      this.listens += 1;
      this.handlers = handlers;
    }
    return Promise.resolve(FAKE_URL);
  }

  public admit(token: string): void {
    this.channels.delete(token);
    this.numbers.set(token, 0);
  }

  public admitChannel(token: string, onArrival: OnOutputArrival): void {
    this.numbers.delete(token);
    this.channels.set(token, onArrival);
  }

  public revoke(token: string): void {
    this.numbers.delete(token);
    this.channels.delete(token);
  }

  public close(): Promise<void> {
    this.handlers = null;
    return Promise.resolve();
  }

  public admitted(): string[] {
    return [...this.numbers.keys(), ...this.channels.keys()];
  }

  public deliver({ token, event, body }: FakeHookDelivery): boolean {
    const last = this.numbers.get(token);
    if (last === undefined || this.handlers === null) {
      return false;
    }
    const n = last + 1;
    this.numbers.set(token, n);
    const bytes =
      body === undefined ? 0 : Buffer.byteLength(JSON.stringify(body));
    this.handlers.onReport({ token, n, event, body, bytes });
    return true;
  }

  public deliverFriction(arrival: FrictionArrival): FrictionVerdict | null {
    if (!this.numbers.has(arrival.token) || this.handlers === null) {
      return null;
    }
    return this.handlers.onFriction(arrival);
  }

  public async askDiagnostics(token: string): Promise<string | null> {
    if (!this.numbers.has(token) || this.handlers === null) {
      return null;
    }
    return this.handlers.onDiagnostics(token);
  }

  public deliverOutput({ token, text }: FakeOutputArrival): FakeOutputAnswer {
    const onArrival = this.channels.get(token) ?? null;
    if (onArrival === null || this.handlers === null) {
      return "unknown token";
    }
    return onArrival(text);
  }

  public async deliverSessionOutput({
    token,
    text,
  }: FakeOutputArrival): Promise<FakeOutputAnswer> {
    if (!this.numbers.has(token) || this.handlers === null) {
      return "unknown token";
    }
    return (await this.handlers.onOutput({ token, text })) ?? "unknown token";
  }
}
