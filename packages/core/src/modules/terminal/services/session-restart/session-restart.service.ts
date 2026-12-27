import { Injectable, type OnModuleInit } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  AgentAccountService,
  type SessionPrograms,
  type SessionWork,
} from "@repo/core/modules/agent-account/agent-account.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { OpenTerminalsService } from "@repo/core/modules/terminal/services/open-terminals/open-terminals.service";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";

@Injectable()
export class SessionRestartService implements OnModuleInit, SessionPrograms {
  public constructor(
    private readonly accounts: AgentAccountService,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly terminals: TerminalService,
    private readonly open: OpenTerminalsService,
    private readonly events: EventBus,
  ) {}

  public onModuleInit(): void {
    this.accounts.programsWith(this);
  }

  public async workOf({
    sessionId,
    taskId,
  }: {
    sessionId: string;
    taskId: string;
  }): Promise<SessionWork> {
    const [isBusy, step] = await Promise.all([
      this.sessions.isBusy({ sessionId, taskId }),
      this.flows.stepPlayedBy(sessionId),
    ]);
    return { isBusy, playsStep: step !== null };
  }

  public async restart(sessionId: string): Promise<void> {
    await this.turnOff(sessionId);
    const { taskId } = await this.sessions.turn(sessionId, "on");
    this.events.publish(new SessionTurnedOnEvent(taskId));
    await this.terminals.startUnwatched({
      sessionId,
      runId: null,
      signal: new AbortController().signal,
    });
  }

  public async turnOff(sessionId: string): Promise<void> {
    await this.sessions.turn(sessionId, "off");
    await Promise.all(
      this.open
        .ofSession(sessionId)
        .map(({ terminal }) =>
          this.terminals.close({ terminalId: terminal.id }),
        ),
    );
  }
}
