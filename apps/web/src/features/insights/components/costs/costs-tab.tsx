import type {
  CostRange,
  CostReport,
  CostReportInput,
  CostScope,
} from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { useAgentCan, useInstalledAgents } from "~/api/agent.queries";
import { useCostChoices, useCostReport } from "~/api/cost.queries";
import { useServer } from "~/api/server.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { CostBars } from "~/features/insights/components/costs/cost-bars";
import type { LabelNaming } from "~/features/insights/components/costs/cost-row-menu";
import { CostTable } from "~/features/insights/components/costs/cost-table";
import { CostToolbar } from "~/features/insights/components/costs/cost-toolbar";
import { CostTotal } from "~/features/insights/components/costs/cost-total";
import { InsightsTitle } from "~/features/insights/components/insights-title";
import {
  type ChangeView,
  useCostView,
} from "~/features/insights/hooks/use-cost-view";
import { useOpenRows } from "~/features/insights/hooks/use-open-rows";
import type { CostView } from "~/features/insights/lib/cost-view";
import {
  dimensionGroups,
  isDateDimension,
} from "~/features/insights/lib/dimensions";
import type { Dimensions } from "~/features/insights/lib/filter-text";
import { onlyThis } from "~/features/insights/lib/only-this";
import { useNow } from "~/hooks/use-now";
import {
  choiceOf,
  currentTitle,
  type Day,
  dayOf,
  movedPeriod,
  periodOf,
  previousTitle,
  rangeOf,
} from "~/lib/cost-dates";
import { formatDay, formatDayTime } from "~/lib/date-format";
import { MESSAGES } from "~/lib/messages";

type CostsTabProps = {
  space: CostScope["space"];
  organisation: string | null;
  managed: boolean;
  notSending: ReactNode;
  scrollParent: HTMLElement | null;
};

type Asked = { view: CostView; input: CostReportInput };

type CostsProps = {
  asked: Asked;
  report: CostReport;
  names: LabelNaming | null;
  notSending: ReactNode;
  today: Day;
  scrollParent: HTMLElement;
  onChange: ChangeView;
};

const NO_DIMENSIONS: Dimensions = [];

const AND = new Intl.ListFormat("en", { type: "conjunction" });

function sinceOf({ countedSince }: Pick<CostReport, "countedSince">) {
  return countedSince === null ? null : dayOf(new Date(countedSince));
}

function comparesWith(
  previous: CostRange | null,
  { countedSince }: Pick<CostReport, "countedSince">,
): boolean {
  return (
    previous !== null &&
    (countedSince === null ||
      Date.parse(previous.to) > Date.parse(countedSince))
  );
}

function inputOf(
  view: CostView,
  { space, today }: { space: CostScope["space"]; today: Day },
): CostReportInput {
  const period = periodOf(view.date, today);
  const previous = movedPeriod(period, -1);
  return {
    space,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    range: rangeOf(period),
    previous: previous === null ? null : rangeOf(previous),
    by: view.by,
    thenBy: view.thenBy,
    filters: view.where,
  };
}

function namingIn(
  space: CostScope["space"],
  { managed, isAlone }: { managed: boolean; isAlone: boolean },
): LabelNaming | null {
  if (space.kind === "organisation") {
    return managed ? { orgId: space.orgId } : null;
  }
  return isAlone ? { orgId: null } : null;
}

function scopeText(
  organisation: string | null,
  scope: CostReport["scope"],
): string {
  if (organisation === null) {
    return "All your work";
  }
  return scope === "everyone" ? organisation : `${organisation} · Your work`;
}

export function CostsTab({
  space,
  organisation,
  managed,
  notSending,
  scrollParent,
}: CostsTabProps) {
  const { view, change } = useCostView(space, {
    members: managed,
    organisations: space.kind === "mine",
  });
  const isAlone = useServer().data?.connections.length === 0;
  const names = namingIn(space, { managed, isAlone });
  const today = dayOf(useNow());
  const input = inputOf(view, { space, today });
  const report = useCostReport(input);
  const { timeZone, range } = input;
  const dimensions =
    useCostChoices({ space, timeZone, range }).data?.dimensions ??
    NO_DIMENSIONS;
  const [answered, setAnswered] = useState<Asked>({ view, input });
  const asked = report.isPlaceholderData ? answered : { view, input };
  if (JSON.stringify(asked) !== JSON.stringify(answered)) {
    setAnswered(asked);
  }
  const scope = report.data?.scope ?? "me";
  const showsMembers = managed && scope === "everyone";
  const title = <InsightsTitle scope={scopeText(organisation, scope)} />;

  if (report.data === undefined) {
    return (
      <>
        {title}
        {report.isError ? (
          <NotLoaded
            onRetry={() => {
              void report.refetch();
            }}
          />
        ) : (
          <LoadingIndicator />
        )}
      </>
    );
  }
  return (
    <div className="@container w-full max-w-6xl">
      {title}
      <div className="flex flex-col gap-5 pt-2">
        <div className="flex flex-col justify-between gap-x-6 gap-y-4 @5xl:flex-row @5xl:items-start">
          <CostTotal
            report={report.data}
            title={currentTitle(asked.view.date, {
              countedSince: sinceOf(report.data),
              today,
            })}
          />
          <CostToolbar
            view={
              report.isPlaceholderData
                ? view
                : {
                    ...view,
                    by: report.data.by,
                    thenBy: report.data.thenBy,
                    where: report.data.filters,
                  }
            }
            today={today}
            countedSince={sinceOf(report.data)}
            groups={dimensionGroups(
              dimensions.map(({ by }) => by),
              {
                members: showsMembers,
                organisations: dimensions.some(
                  ({ by }) => by === "organisation",
                ),
              },
            )}
            dimensions={dimensions}
            showsMembers={showsMembers}
            onChange={change}
          />
        </div>
        {scrollParent !== null && (
          <Costs
            asked={asked}
            report={report.data}
            notSending={notSending}
            names={names}
            today={today}
            scrollParent={scrollParent}
            onChange={change}
          />
        )}
      </div>
    </div>
  );
}

function Costs({
  asked,
  report,
  names,
  notSending,
  today,
  scrollParent,
  onChange,
}: CostsProps) {
  const open = useOpenRows();
  const { view } = asked;
  const { by, thenBy, filters } = report;
  const input = { ...asked.input, by, thenBy, filters };
  const counted = { countedSince: sinceOf(report), today };
  return (
    <>
      {report.rows.length === 0 ? (
        <Nothing
          onClear={
            view.where.length === 0
              ? null
              : () => {
                  onChange({ where: [] });
                }
          }
        />
      ) : (
        <>
          <CostBars
            report={report}
            to={input.range.to}
            today={today}
            onChoose={(period) => {
              onChange({ date: choiceOf(period, today) });
            }}
          />
          <CostTable
            report={report}
            input={input}
            sort={view.sort}
            open={open}
            names={names}
            onOnly={(only) => {
              const next = onlyThis(only, today);
              open.show(next.open);
              onChange(next.view);
            }}
            onSort={(sort) => {
              onChange({ sort });
            }}
            currentTitle={currentTitle(view.date, counted)}
            previousTitle={
              isDateDimension(by) || !comparesWith(input.previous, report)
                ? null
                : previousTitle(view.date, counted)
            }
            scrollParent={scrollParent}
          />
        </>
      )}
      <div className="flex flex-col gap-1">
        {notSending}
        <CountedSince report={report} />
      </div>
    </>
  );
}

function Nothing({ onClear }: { onClear: (() => void) | null }) {
  return (
    <div className="flex flex-col items-center gap-3 border-t py-16">
      <p className="text-body-muted">
        {onClear === null
          ? "No work in this period."
          : "No work matches these filters."}
      </p>
      {onClear !== null && (
        <Button variant="outline" size="sm" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

function useNotIncluded(): string {
  const { found, missing } = useInstalledAgents();
  const agentHas = useAgentCan();
  const printing = found
    .filter(({ id }) => agentHas(id, "print"))
    .map(({ shortLabel }) => shortLabel);
  const isRead = [...found, ...missing].every(({ id }) => agentHas(id, "cost"));
  return AND.format([
    "work started outside Verdikt",
    ...(isRead ? [] : ["agents whose cost Verdikt cannot read"]),
    "paid tools",
    ...(printing.length === 0
      ? []
      : [`the small background requests of ${AND.format(printing)}`]),
  ]);
}

function CountedSince({
  report: { countedSince, othersAsOf, serverTooOld },
}: {
  report: Pick<CostReport, "countedSince" | "othersAsOf" | "serverTooOld">;
}) {
  const notIncluded = useNotIncluded();
  const since =
    countedSince === null
      ? ""
      : `Counted since ${formatDay(Date.parse(countedSince))}. `;
  const received =
    othersAsOf === null
      ? ""
      : ` The server is away: what other devices counted is as of ${formatDayTime(Date.parse(othersAsOf))}.`;
  const alone = serverTooOld
    ? " The server is too old to share costs, so only the work of this device is counted."
    : "";
  return (
    <p className="max-w-3xl text-note-muted">
      {since}Not included: {notIncluded}.{received}
      {alone}
    </p>
  );
}

function NotLoaded({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-16">
      <p className="text-body-muted">{MESSAGES["COST.NOT_LOADED"].text}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {MESSAGES["COST.NOT_LOADED"].action}
      </Button>
    </div>
  );
}
