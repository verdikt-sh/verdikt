import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { CostExchangeAggregate } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.aggregate";
import type {
  ForgottenTasks,
  ReceivedCosts,
  SentCosts,
} from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";

export const COST_EXCHANGE_REPOSITORY = Symbol("COST_EXCHANGE_REPOSITORY");

export interface CostExchangeRepositoryPort extends RepositoryPort<CostExchangeAggregate> {
  open(exchange: CostExchangeAggregate): Promise<void>;
  openAgain(exchange: CostExchangeAggregate): Promise<void>;
  receive(exchange: CostExchangeAggregate, costs: ReceivedCosts): Promise<void>;
  forgetOthers(exchange: CostExchangeAggregate): Promise<void>;
  sent(costs: SentCosts): Promise<void>;
  forgotten(tasks: ForgottenTasks): Promise<void>;
}
