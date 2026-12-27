import { Command } from "@nestjs/cqrs";
import type { PtyKey } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";

export interface PressInSessionProps {
  sessionId: string;
  keys: PtyKey[];
}

export class PressInSessionCommand extends Command<void> {
  public constructor(public readonly props: PressInSessionProps) {
    super();
  }
}
