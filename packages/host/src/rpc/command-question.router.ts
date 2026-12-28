import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAnswerCommandQuestionCommand,
  toCommandQuestionAnswered,
} from "@repo/host/rpc/mappers/command-question.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const commandQuestionRouter = {
  watchOpen: os.commandQuestion.watchOpen.handler(({ context, signal }) =>
    context.questionFeed.watch({ signal }),
  ),
  answer: os.commandQuestion.answer.handler(async ({ context, input }) =>
    toCommandQuestionAnswered(
      await context.commandBus.execute(toAnswerCommandQuestionCommand(input)),
    ),
  ),
};
