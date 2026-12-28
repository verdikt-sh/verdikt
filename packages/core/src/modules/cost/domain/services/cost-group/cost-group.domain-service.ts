import { Injectable } from "@nestjs/common";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import { PERSONAL_FLOW } from "@repo/core/modules/cost/domain/cost-place/cost-place.catalog";
import type {
  CostDimension,
  CostFilter,
  CostNames,
  CostTarget,
  CostTask,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { CalendarDomainService } from "@repo/core/modules/cost/domain/services/calendar/calendar.domain-service";
import { CostLabelDomainService } from "@repo/core/modules/cost/domain/services/cost-label/cost-label.domain-service";
import { CostWordingDomainService } from "@repo/core/modules/cost/domain/services/cost-wording/cost-wording.domain-service";

export interface CostGroupName {
  name: string;
  detail: string | null;
}

export interface CostGroupLine {
  line: CostLine;
  names: CostNames;
}

type KeyOfLine = (line: CostLine) => string | null;

const FLOW_EDITS_KEY = "flow-edits";
const FLOW_EDITS = "Flow and tool edits";
const ME_KEY = "me";
const YOU = "You";
const UNKNOWN_MEMBER = "A member who left";
const NO_VALUE: Readonly<Partial<Record<CostDimension, string>>> = {
  flow: "No flow",
  step: "No step",
  skill: "No skill",
  model: "Unknown model",
  organisation: "Personal",
  repository: "No repository",
};

@Injectable()
export class CostGroupDomainService {
  public constructor(
    private readonly calendar: CalendarDomainService,
    private readonly wording: CostWordingDomainService,
    private readonly labels: CostLabelDomainService,
  ) {}

  public keyOf(
    dimension: CostDimension,
    { tasks, attached, labels }: CostNames,
  ): KeyOfLine {
    const labelKey = this.labels.keyIn(dimension);
    if (labelKey !== null) {
      return ({ taskId }) => {
        const label = labels.get(taskId)?.get(labelKey);
        return label === undefined ? null : this.labels.groupOf(label);
      };
    }
    switch (dimension) {
      case "task":
        return ({ taskId }) =>
          tasks.get(taskId)?.isFlowEdit === true ? FLOW_EDITS_KEY : taskId;
      case "session":
        return ({ sessionId }) => sessionId;
      case "work":
        return ({ step, sessionId }) =>
          step === null
            ? sessionId
            : [step.runId, step.seq, step.attempt].join(":");
      case "flow":
        return ({ step }) => step?.flow ?? null;
      case "step":
        return ({ step }) => step?.name ?? null;
      case "skill":
        return ({ skill }) => skill?.name ?? null;
      case "model":
        return ({ model }) => model;
      case "agent":
        return ({ agent }) => agent;
      case "member":
        return ({ memberId }) => memberId ?? ME_KEY;
      case "organisation":
        return ({ orgId }) => (attached.has(orgId) ? orgId : null);
      case "day":
      case "week":
      case "month":
        return ({ day }) => (day === null ? null : this.dateOf(dimension, day));
      case "repository":
      default:
        return ({ taskId }) => tasks.get(taskId)?.repoName ?? null;
    }
  }

  public nameOf(
    dimension: CostDimension,
    { line, names }: CostGroupLine,
  ): CostGroupName {
    const labelKey = this.labels.keyIn(dimension);
    if (labelKey !== null) {
      const label = names.labels.get(line.taskId)?.get(labelKey);
      return {
        name:
          label === undefined
            ? `Without ${labelKey}`
            : (label.value ?? labelKey),
        detail: null,
      };
    }
    const key = this.keyOf(dimension, names)(line);
    if (key === null) {
      return { name: NO_VALUE[dimension] ?? "None", detail: null };
    }
    const task = names.tasks.get(line.taskId) ?? null;
    if (dimension === "task") {
      return { name: this.taskNameOf(task), detail: task?.repoName ?? null };
    }
    if (dimension === "session") {
      return {
        name: this.sessionNameOf(line, names),
        detail: this.taskNameOf(task),
      };
    }
    return dimension === "work"
      ? this.workNameOf(line, names)
      : { name: this.wordOf(dimension, { key, names }), detail: null };
  }

  public onlyOf(
    dimension: CostDimension,
    { line, names }: CostGroupLine,
  ): CostFilter {
    const ofStep = line.step === null ? "session" : "step";
    const by = dimension === "work" ? ofStep : dimension;
    return { by, in: [this.keyOf(by, names)(line)] };
  }

  public targetOf(
    dimension: CostDimension,
    { line, names: { tasks, attached } }: CostGroupLine,
  ): CostTarget | null {
    const { taskId, sessionId, step } = line;
    const task = tasks.get(taskId) ?? null;
    const opensOne =
      dimension === "task" || dimension === "session" || dimension === "work";
    if (!opensOne || task === null || task.isFlowEdit) {
      return null;
    }
    const played = dimension === "work" ? step : null;
    return {
      taskId,
      orgId: attached.has(task.orgId) ? task.orgId : null,
      sessionId: dimension === "task" || played !== null ? null : sessionId,
      runId: played?.runId ?? null,
      seq: played?.seq ?? null,
      opens: task.opens,
    };
  }

  public kept(
    lines: readonly CostLine[],
    { filters, names }: { filters: readonly CostFilter[]; names: CostNames },
  ): CostLine[] {
    const tests = filters.map(({ by, in: values }) => ({
      keyOf: this.keyOf(by, names),
      wanted: new Set(values),
    }));
    return lines.filter((line) =>
      tests.every(({ keyOf, wanted }) => wanted.has(keyOf(line))),
    );
  }

  public isKeptDay(day: string, filters: readonly CostFilter[]): boolean {
    return filters.every(({ by, in: values }) =>
      values.includes(this.dateOf(by, day)),
    );
  }

  public taskNameOf(task: CostTask | null): string {
    return task?.isFlowEdit === true
      ? FLOW_EDITS
      : this.wording.taskTitle(task?.title ?? null);
  }

  private dateOf(dimension: CostDimension, day: string): string {
    return dimension === "week" || dimension === "month"
      ? this.calendar.startOf(day, dimension)
      : day;
  }

  private sessionNameOf(
    line: CostLine,
    { sessions, tasks }: CostNames,
  ): string {
    return (
      sessions.get(line.sessionId) ??
      line.step?.name ??
      this.taskNameOf(tasks.get(line.taskId) ?? null)
    );
  }

  private workNameOf(line: CostLine, names: CostNames): CostGroupName {
    if (line.step === null) {
      return { name: this.sessionNameOf(line, names), detail: null };
    }
    const { name, attempt } = line.step;
    return {
      name,
      detail: attempt === 0 ? null : `Attempt ${String(attempt + 1)}`,
    };
  }

  private wordOf(
    dimension: CostDimension,
    { key, names }: { key: string; names: CostNames },
  ): string {
    switch (dimension) {
      case "flow":
        return key === PERSONAL_FLOW ? key : `/${key}`;
      case "model":
        return this.wording.model(key);
      case "agent":
        return this.wording.agent(key);
      case "member":
        return key === ME_KEY
          ? YOU
          : (names.members.get(key) ?? UNKNOWN_MEMBER);
      case "organisation":
        return names.organisations.get(key) ?? "An organization";
      case "day":
        return this.wording.day(key);
      case "week":
        return this.wording.week(key);
      case "month":
        return this.wording.month(key);
      case "task":
      case "session":
      case "work":
      case "step":
      case "skill":
      case "repository":
      default:
        return key;
    }
  }
}
