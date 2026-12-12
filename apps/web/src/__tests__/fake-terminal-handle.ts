import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import { vi } from "vitest";

export function fakeTerminalHandle(terminalId: string): TerminalHandle {
  return {
    terminalId,
    input: vi.fn(),
    acknowledge: vi.fn(),
    setVisible: vi.fn(),
    resize: vi.fn(async () => undefined),
    onOutput: () => () => undefined,
    onSnapshot: () => () => undefined,
    onExit: () => () => undefined,
    onLost: () => () => undefined,
    close: async () => undefined,
  };
}
