import { Injectable, type OnModuleInit } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type { FlowProblem } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowConversationsService } from "@repo/core/modules/flow/services/flow-conversations/flow-conversations.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import {
  type FlowCheckVerdict,
  SessionService,
} from "@repo/core/modules/session/session.service";

export const NOT_WRITING_A_FLOW =
  "Only a session that writes a flow checks one: this session writes none.";

function sourceLinesOf({ place }: FlowProblem): string[] {
  const lines = place?.excerpt ?? [];
  const width = Math.max(
    ...lines.map(({ number }) => String(number).length),
    0,
  );
  return lines.map(
    ({ number, text }) =>
      `${number === place?.line ? ">" : " "} ${String(number).padStart(width)} | ${text}`,
  );
}

@Injectable()
export class FlowCheckService implements OnModuleInit {
  public constructor(
    private readonly sessions: SessionService,
    private readonly conversations: FlowConversationsService,
    private readonly catalog: FlowCatalogService,
    private readonly entries: FlowEntryService,
  ) {}

  public onModuleInit(): void {
    this.sessions.answerHooksWith({
      flowCheck: (sessionId, name) => this.check(sessionId, name),
    });
  }

  private async check(
    sessionId: string,
    asked: string,
  ): Promise<FlowCheckVerdict> {
    const conversation =
      (await this.conversations.all()).find(
        (candidate) => candidate.sessionId === sessionId,
      ) ?? null;
    const place =
      conversation === null ? null : this.entries.refOf(conversation.flowId);
    if (conversation === null || place === null) {
      return { checked: false, passed: false, text: NOT_WRITING_A_FLOW };
    }
    const name = asked.trim().replace(/^\//u, "");
    const found = await this.catalog.workingTreeFlowOf(
      this.entries.idOf({ ...place, name }),
    );
    if (found === null) {
      return {
        checked: false,
        passed: false,
        text:
          name === conversation.flowName
            ? `There is no flow /${name} yet: write it in ${conversation.path}, then check it again.`
            : `There is no flow /${name} next to ${conversation.path}.`,
      };
    }
    if (name === conversation.flowName) {
      await this.conversations.fileSeen(conversation.taskId);
    }
    const { flow, notReadyIn, shown } = found;
    const { problem } = flow;
    return problem === null
      ? {
          checked: true,
          passed: true,
          text:
            notReadyIn.length === 0
              ? `/${name} passes the check: it can be launched.`
              : [
                  `/${name} passes the check, but is not ready in every repo:`,
                  ...notReadyIn.map(
                    ({ repo, problem: lacking }) => `${repo}: ${lacking}`,
                  ),
                ].join("\n"),
        }
      : {
          checked: true,
          passed: false,
          text: [
            `/${name} cannot be launched: ${new FlowProblemVO(problem).fullReason()}`,
            problem.place === null
              ? shown
              : `${shown}, line ${String(problem.place.line)}`,
            ...sourceLinesOf(problem),
            "This is the first problem found. Fix it, then check the flow again.",
          ].join("\n"),
        };
  }
}
