import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { onMessagePortClose } from "@repo/core/libs/process/message-port";
import type { TerminalPort } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";

interface OfferedTerminalPort {
  port: TerminalPort;
  expiry: NodeJS.Timeout;
}

export const OFFERED_TERMINAL_PORT_TIMEOUT_MS = 10_000;

@Injectable()
export class OfferedTerminalPortsService {
  private readonly offered = new Map<string, OfferedTerminalPort>();

  public offer(terminalId: string, port: TerminalPort): void {
    this.take(terminalId)?.close();
    const expiry = setTimeout(() => {
      this.drop(terminalId, port);
    }, OFFERED_TERMINAL_PORT_TIMEOUT_MS);
    expiry.unref();
    this.offered.set(terminalId, { port, expiry });
    onMessagePortClose(port, () => {
      this.drop(terminalId, port);
    });
  }

  public take(terminalId: string): TerminalPort | null {
    const offered = this.offered.get(terminalId) ?? null;
    if (offered === null) {
      return null;
    }
    clearTimeout(offered.expiry);
    this.offered.delete(terminalId);
    return offered.port;
  }

  public taken(terminalId: string): TerminalPort {
    const port = this.take(terminalId);
    if (port === null) {
      throw new ArgumentInvalidException(
        "no port was offered for the terminal",
      );
    }
    return port;
  }

  public kept(
    port: TerminalPort,
    onClosed: () => void,
  ): () => TerminalPort | null {
    let waiting: TerminalPort | null = port;
    onMessagePortClose(port, () => {
      if (waiting !== null) {
        waiting = null;
        onClosed();
      }
    });
    return () => {
      const handed = waiting;
      waiting = null;
      return handed;
    };
  }

  public closeAll(): void {
    for (const terminalId of this.offered.keys()) {
      this.take(terminalId)?.close();
    }
  }

  private drop(terminalId: string, port: TerminalPort): void {
    if (this.offered.get(terminalId)?.port === port) {
      this.take(terminalId)?.close();
    }
  }
}
