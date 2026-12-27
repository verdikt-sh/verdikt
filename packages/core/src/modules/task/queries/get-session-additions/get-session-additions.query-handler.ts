import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FLOW_FORMAT, FlowService } from "@repo/core/modules/flow/flow.service";
import { flowConversationAddition } from "@repo/core/modules/task/domain/task/flow-conversation.catalog";
import { toolConversationAddition } from "@repo/core/modules/task/domain/task/tool-conversation.catalog";
import { GetSessionAdditionsQuery } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.query";
import type { GetSessionAdditionsResponseDto } from "@repo/core/modules/task/queries/get-session-additions/get-session-additions.response.dto";
import { TOOL_GUIDE } from "@repo/core/modules/tool/tool.service";

@QueryHandler(GetSessionAdditionsQuery)
@Injectable()
export class GetSessionAdditionsQueryHandler implements IQueryHandler<GetSessionAdditionsQuery> {
  public constructor(private readonly flows: FlowService) {}

  public execute(
    _query: GetSessionAdditionsQuery,
  ): Promise<GetSessionAdditionsResponseDto> {
    const step = this.flows.stepAddition();
    return Promise.resolve({
      additions: [
        {
          kind: "flow-step",
          parts: [
            { place: "system-prompt", text: step.instruction },
            { place: "first-message", text: step.prompt },
          ],
        },
        {
          kind: "flow-change",
          parts: [
            {
              place: "first-message",
              text: flowConversationAddition("change", FLOW_FORMAT),
            },
          ],
        },
        {
          kind: "flow-new",
          parts: [
            {
              place: "first-message",
              text: flowConversationAddition("new", FLOW_FORMAT),
            },
          ],
        },
        {
          kind: "tool-change",
          parts: [
            {
              place: "first-message",
              text: toolConversationAddition("change", TOOL_GUIDE),
            },
          ],
        },
        {
          kind: "tool-new",
          parts: [
            {
              place: "first-message",
              text: toolConversationAddition("new", TOOL_GUIDE),
            },
          ],
        },
      ],
    });
  }
}
