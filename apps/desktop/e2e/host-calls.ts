import type { ElectronApplication, Page } from "@playwright/test";

import { firstWindowSeenBy } from "./first-document.js";

export type HostCall = {
  procedure: string;
  sentAt: number;
  answeredAt: number | null;
  abandoned: boolean;
};

export type WatchHostCallsOptions = {
  hold?: readonly string[];
  slow?: Readonly<Record<string, number>>;
};

type Recording = {
  record: string;
  held: readonly string[];
  slowed: Readonly<Record<string, number>>;
};

const RECORD = "__verdiktHostCalls";

function recordHostCalls({ record, held, slowed }: Recording): void {
  const abortFrame = 4;
  const calls = new Map<string, HostCall>();
  const watched = new WeakSet<MessagePort>();
  Reflect.set(window, record, calls);

  const frames = {
    of(data: unknown): Record<string, unknown> | null {
      if (typeof data !== "string") {
        return null;
      }
      try {
        const frame: unknown = JSON.parse(data);
        return typeof frame === "object" && frame !== null
          ? Object.fromEntries(Object.entries(frame))
          : null;
      } catch {
        return null;
      }
    },
  };

  function watchAnswers(port: MessagePort): void {
    if (watched.has(port)) {
      return;
    }
    watched.add(port);
    port.addEventListener("message", (event) => {
      const id = frames.of(event.data)?.i;
      const call = typeof id === "string" ? calls.get(id) : undefined;
      if (call !== undefined) {
        call.answeredAt ??= performance.now();
      }
    });
  }

  const send = Reflect.get(MessagePort.prototype, "postMessage") as (
    this: MessagePort,
    ...args: unknown[]
  ) => void;
  function postMessage(this: MessagePort, ...args: unknown[]): void {
    const frame = frames.of(args[0]);
    const abandoned =
      typeof frame?.i === "string" && frame.t === abortFrame
        ? calls.get(frame.i)
        : undefined;
    if (abandoned !== undefined) abandoned.abandoned = true;
    const payload: unknown = frame?.p;
    const url: unknown =
      typeof payload === "object" && payload !== null
        ? Reflect.get(payload, "u")
        : undefined;
    if (typeof frame?.i === "string" && typeof url === "string") {
      watchAnswers(this);
      const procedure = url.replace(/^\//u, "").replaceAll("/", ".");
      calls.set(frame.i, {
        procedure,
        sentAt: performance.now(),
        answeredAt: null,
        abandoned: false,
      });
      if (held.includes(procedure)) {
        return;
      }
      const delayMs = slowed[procedure];
      if (delayMs !== undefined) {
        setTimeout(() => {
          send.apply(this, args);
        }, delayMs);
        return;
      }
    }
    send.apply(this, args);
  }
  Object.defineProperty(MessagePort.prototype, "postMessage", {
    value: postMessage,
    configurable: true,
    writable: true,
  });
}

export async function watchHostCalls(
  app: ElectronApplication,
  { hold = [], slow = {} }: WatchHostCallsOptions = {},
): Promise<Page> {
  return firstWindowSeenBy(app, {
    mark: RECORD,
    install: (opened) =>
      opened.addInitScript(recordHostCalls, {
        record: RECORD,
        held: hold,
        slowed: slow,
      }),
  });
}

export function hostCalls(page: Page): Promise<HostCall[]> {
  return page.evaluate(
    (record) => [
      ...(Reflect.get(window, record) as Map<string, HostCall>).values(),
    ],
    RECORD,
  );
}

const ANSWERS_AT_LOAD: Readonly<Record<string, number>> = {
  "claudeCode.models": 2,
};

export async function answeredAtLoad(
  page: Page,
  procedures: readonly string[],
): Promise<boolean> {
  const calls = await hostCalls(page);
  return procedures.every(
    (procedure) =>
      calls.filter(
        (call) => call.procedure === procedure && call.answeredAt !== null,
      ).length >= (ANSWERS_AT_LOAD[procedure] ?? 1),
  );
}
