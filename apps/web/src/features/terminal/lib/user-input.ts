import type { IDisposable, Terminal } from "@xterm/xterm";

type Listen = (listener: () => void) => IDisposable;

export type UserInput = IDisposable & { take(): boolean };

function partOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? Reflect.get(value, key)
    : undefined;
}

function isListen(value: unknown): value is Listen {
  return typeof value === "function";
}

export function watchUserInput(term: Terminal): UserInput {
  const service = partOf(partOf(term, "_core"), "coreService");
  const onUserInput = partOf(service, "onUserInput");
  if (!isListen(onUserInput)) {
    throw new Error("xterm no longer tells what the user typed");
  }
  let given = false;
  const listening = onUserInput(() => {
    given = true;
  });
  return {
    take() {
      const taken = given;
      given = false;
      return taken;
    },
    dispose() {
      listening.dispose();
    },
  };
}
