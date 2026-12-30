import { setTimeout as pause } from "node:timers/promises";

import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  PtyKey,
  PtyTyping,
  PtyTypingOutcome,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { SessionNotReadyException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import {
  SESSION_TYPING_TIMINGS,
  type SessionTypingTimings,
} from "@repo/core/modules/terminal/services/session-typing/session-typing.config";

export interface SentMessage {
  sessionId: string;
  text: string;
}

export interface PressedKeys {
  sessionId: string;
  keys: PtyKey[];
}

const ESCAPES = ["\u001B", "\u009B"];
const VISIBLE_ESCAPE = "\u241B";
const LATER: ReadonlySet<PtyTypingOutcome> = new Set(["not-ready", "gone"]);

@Injectable()
export class SessionTypingService implements OnModuleInit {
  public constructor(
    private readonly sessions: SessionService,
    private readonly terminals: OpenTerminalsService,
    @Inject(SESSION_TYPING_TIMINGS)
    private readonly timings: SessionTypingTimings,
  ) {}

  public onModuleInit(): void {
    this.sessions.typing().typeWith((message) => this.send(message));
  }

  public send({ sessionId, text }: SentMessage): Promise<void> {
    return this.type(sessionId, {
      kind: "message",
      text: ESCAPES.reduce(
        (shown, escape) => shown.replaceAll(escape, VISIBLE_ESCAPE),
        text,
      ),
    });
  }

  public press({ sessionId, keys }: PressedKeys): Promise<void> {
    return this.type(sessionId, { kind: "keys", keys });
  }

  private async type(sessionId: string, typing: PtyTyping): Promise<void> {
    const until = performance.now() + this.timings.readyWithinMs;
    for (;;) {
      const outcome = await this.sessions.typing().typeInto(sessionId, {
        answersOnly: typing.kind === "keys",
        type: () => this.typed(sessionId, typing),
      });
      if (outcome === "typed") {
        return;
      }
      if (!LATER.has(outcome)) {
        throw new ArgumentInvalidException(
          "the message holds a control character a terminal would obey",
          { metadata: { sessionId } },
        );
      }
      if (typing.kind === "keys" || performance.now() >= until) {
        throw new SessionNotReadyException(
          "the session has no agent ready to be typed in",
          { metadata: { sessionId } },
        );
      }
      await pause(this.timings.lookEveryMs);
    }
  }

  private async typed(
    sessionId: string,
    typing: PtyTyping,
  ): Promise<PtyTypingOutcome> {
    const pty = this.terminals.running(sessionId)?.pty ?? null;
    return pty === null ? "gone" : pty.type(typing);
  }
}
