import { Injectable, type OnModuleInit } from "@nestjs/common";
import {
  AgentAccountService,
  type SessionPlace,
  type SessionPrograms,
  type SessionWork,
} from "@repo/core/modules/agent-account/agent-account.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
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
  ) {}

  public onModuleInit(): void {
    this.accounts.programsWith(this);
  }

  public async worksOf(
    sessions: readonly SessionPlace[],
  ): Promise<Map<string, SessionWork>> {
    const busy = await this.sessions.busyAmong(sessions);
    return new Map(
      await Promise.all(
        sessions.map(async ({ sessionId }): Promise<[string, SessionWork]> => [
          sessionId,
          {
            isBusy: busy.has(sessionId),
            playsStep: await this.playsStep(sessionId),
          },
        ]),
      ),
    );
  }

  public async restart({ sessionId }: SessionPlace): Promise<void> {
    if (await this.playsStep(sessionId)) {
      return;
    }
    const { stillOn } = await this.sessions.stop(sessionId);
    if (!stillOn) {
      return;
    }
    const kept = this.open.ofSession(sessionId).some((entry) => entry.kept);
    await this.closeTerminals(sessionId);
    await this.terminals.startUnwatched({
      sessionId,
      runId: null,
      kept,
      signal: new AbortController().signal,
    });
  }

  public async turnOff(sessionId: string): Promise<void> {
    await this.sessions.turn(sessionId, "off");
    await this.closeTerminals(sessionId);
  }

  private async closeTerminals(sessionId: string): Promise<void> {
    await Promise.all(
      this.open
        .ofSession(sessionId)
        .map(({ terminal }) =>
          this.terminals.close({ terminalId: terminal.id }),
        ),
    );
  }

  private async playsStep(sessionId: string): Promise<boolean> {
    return (await this.flows.stepPlayedBy(sessionId)) !== null;
  }
}
