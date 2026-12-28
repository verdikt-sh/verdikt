import { Injectable } from "@nestjs/common";
import {
  AGENT_DESCRIPTIONS,
  agentDescriptionOf,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

const DELETED_TASK = "Deleted task";
const WEEKDAY_NAME = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  timeZone: "UTC",
});
const DATE_NAME = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const MONTH_NAME = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

@Injectable()
export class CostWordingDomainService {
  public taskTitle(title: string | null): string {
    return title ?? DELETED_TASK;
  }

  public agent(agent: string): string {
    return agentDescriptionOf(agent)?.shortLabel ?? agent;
  }

  public model(model: string): string {
    for (const { modelNameOf } of AGENT_DESCRIPTIONS) {
      const name = modelNameOf(model);
      if (name !== null) {
        return name;
      }
    }
    return model;
  }

  public day(date: string): string {
    const at = new Date(date);
    return `${WEEKDAY_NAME.format(at)} ${DATE_NAME.format(at)}`;
  }

  public week(date: string): string {
    return `Week of ${DATE_NAME.format(new Date(date))}`;
  }

  public month(date: string): string {
    return MONTH_NAME.format(new Date(date));
  }
}
