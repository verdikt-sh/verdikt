import type { ICommand, IQuery } from "@nestjs/cqrs";
import { GetPutBackQuery } from "@repo/core/modules/checkpoint/queries/get-put-back/get-put-back.query";
import { GetCostReportQuery } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query";
import { GetTaskCostQuery } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query";
import { ListCostChoicesQuery } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.query";
import { ListDocumentsQuery } from "@repo/core/modules/document/queries/list-documents/list-documents.query";
import { TrustFlowScriptsCommand } from "@repo/core/modules/flow/commands/trust-flow-scripts/trust-flow-scripts.command";
import { WorkFromRunCommand } from "@repo/core/modules/flow/commands/work-from-run/work-from-run.command";
import { CountRunCodesQuery } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.query";
import { GetRestartCodeQuery } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.query";
import { GetRunCodeFileQuery } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.query";
import { GetRunCodeQuery } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.query";
import { GetWorkFromQuery } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.query";
import { ListRunCodesQuery } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.query";
import { PrepareFlowQuery } from "@repo/core/modules/flow/queries/prepare-flow/prepare-flow.query";
import { RevokeTrustCommand } from "@repo/core/modules/script/commands/revoke-trust/revoke-trust.command";
import { ListTrustedReposQuery } from "@repo/core/modules/script/queries/list-trusted-repos/list-trusted-repos.query";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { ListForegroundCommandsQuery } from "@repo/core/modules/terminal/queries/list-foreground-commands/list-foreground-commands.query";
import { GetVariantStepQuery } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.query";
import type { HostServices } from "@repo/host/rpc/host.router";
import { vi } from "vitest";

const MESSAGES = {
  createTask: CreateTaskCommand,
  countRunCodes: CountRunCodesQuery,
  getCostReport: GetCostReportQuery,
  getPutBack: GetPutBackQuery,
  getRestartCode: GetRestartCodeQuery,
  getRunCode: GetRunCodeQuery,
  getRunCodeFile: GetRunCodeFileQuery,
  getTaskCost: GetTaskCostQuery,
  getVariantStep: GetVariantStepQuery,
  getWorkFrom: GetWorkFromQuery,
  listCostChoices: ListCostChoicesQuery,
  listDocuments: ListDocumentsQuery,
  listForegroundCommands: ListForegroundCommandsQuery,
  listRunCodes: ListRunCodesQuery,
  listTrustedRepos: ListTrustedReposQuery,
  prepareFlow: PrepareFlowQuery,
  revokeTrust: RevokeTrustCommand,
  trustFlow: TrustFlowScriptsCommand,
  workFromRun: WorkFromRunCommand,
} as const;

export type CoreMessage = keyof typeof MESSAGES;

export class CoreAnswers {
  private readonly answers: Map<CoreMessage, unknown>;
  private readonly heard: (ICommand | IQuery)[] = [];

  public constructor(
    { queryBus, commandBus }: Pick<HostServices, "queryBus" | "commandBus">,
    answers: Partial<Record<CoreMessage, unknown>>,
  ) {
    this.answers = new Map(
      Object.entries(answers).map(([name, answer]) => [
        name as CoreMessage,
        answer,
      ]),
    );
    const read = queryBus.execute.bind(queryBus);
    vi.spyOn(queryBus, "execute").mockImplementation((query: IQuery) =>
      this.answered(query, () => read(query)),
    );
    const act = commandBus.execute.bind(commandBus);
    vi.spyOn(commandBus, "execute").mockImplementation((command: ICommand) =>
      this.answered(command, () => act(command)),
    );
  }

  public set(message: CoreMessage, answer: unknown): void {
    this.answers.set(message, answer);
  }

  public askedOf(message: CoreMessage): unknown[] {
    return this.heard
      .filter((one) => one instanceof MESSAGES[message])
      .map((one) => ("props" in one ? one.props : null));
  }

  private answered(
    message: ICommand | IQuery,
    otherwise: () => Promise<unknown>,
  ): Promise<unknown> {
    this.heard.push(message);
    const known = [...this.answers].find(
      ([name]) => message instanceof MESSAGES[name],
    );
    return known === undefined ? otherwise() : Promise.resolve(known[1]);
  }
}
