import { Injectable } from "@nestjs/common";
import {
  AGENTS,
  isAgentName,
} from "@repo/core/modules/session/domain/session/agent.catalog";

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
const CLAUDE_MODEL =
  /^claude-(?<family>[a-z]+)-(?<major>\d+)(?:-(?<minor>\d{1,2}))?(?:-20\d{6})?$/u;
const GPT_MODEL = /^gpt-(?<version>[\d.]+)(?:-(?<family>[a-z]+))?$/u;

function capitalised(word: string): string {
  return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`;
}

@Injectable()
export class CostWordingDomainService {
  public taskTitle(title: string | null): string {
    return title ?? DELETED_TASK;
  }

  public agent(agent: string): string {
    return isAgentName(agent) ? AGENTS[agent].label : agent;
  }

  public model(model: string): string {
    const claude = CLAUDE_MODEL.exec(model)?.groups ?? null;
    if (claude !== null) {
      const version = [claude.major, claude.minor]
        .filter((part) => part !== undefined)
        .join(".");
      return `${capitalised(claude.family ?? "")} ${version}`;
    }
    const gpt = GPT_MODEL.exec(model)?.groups ?? null;
    if (gpt === null) {
      return model;
    }
    const family =
      gpt.family === undefined ? "" : ` ${capitalised(gpt.family)}`;
    return `GPT-${gpt.version ?? ""}${family}`;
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
