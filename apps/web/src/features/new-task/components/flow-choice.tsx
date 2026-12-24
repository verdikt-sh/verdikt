import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { useFlow, usePreloadedFlows } from "~/api/flow.queries";
import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { FlowVersionBadge } from "~/components/flow-version-badge";
import { RunFrom } from "~/components/run-from";
import { Button } from "~/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import { Kbd } from "~/components/ui/kbd";
import {
  AsksFor,
  FlowNotLoaded,
  FlowPreview,
} from "~/features/new-task/components/flow-preview";
import {
  continueLabelOf,
  launchFromOf,
  launchProblemOf,
} from "~/lib/flow-launch-from";
import { stepCountOf } from "~/lib/flow-node";
import { NO_FLOW } from "~/lib/new-task-search";

type FlowLevel = FlowSummary["level"];

type FlowChoiceProps = {
  repo: { id: string; name: string };
  flows: readonly FlowSummary[];
  pick: string;
  onContinue: (flowId: string, from: LaunchFrom) => void;
};

const LEVELS = [
  "project",
  "personal",
  "organisation",
] as const satisfies readonly FlowLevel[];

const PLAIN_SESSION = "A plain session: you talk to Claude, as today.";

function headingOf(level: FlowLevel, repoName: string): string {
  const headings = {
    project: `This repository · ${repoName}`,
    personal: "Personal",
    organisation: "Organisation",
  } as const satisfies Record<FlowLevel, string>;
  return headings[level];
}

function FlowCard({
  flow,
  onPick,
}: {
  flow: FlowSummary;
  onPick: (flowId: string) => void;
}) {
  return (
    <CommandItem
      shape="card"
      value={flow.id}
      keywords={[flow.token, flow.description ?? ""]}
      disabled={!flow.launchable}
      onSelect={onPick}
    >
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate font-mono text-item">
          {flow.token}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-detail-muted">
          <FlowVersionBadge flow={flow} />
          {stepCountOf(flow.stepCount)}
        </span>
      </span>
      {(flow.problem ?? flow.description) !== null && (
        <span
          className={
            flow.problem === null
              ? "line-clamp-2 text-note-muted"
              : "line-clamp-2 text-note-muted text-destructive"
          }
        >
          {flow.problem ?? flow.description}
        </span>
      )}
    </CommandItem>
  );
}

function ContinueWith({
  repoId,
  flow,
  from,
}: {
  repoId: string;
  flow: FlowDetail;
  from: LaunchFrom;
}) {
  const label = (
    <>
      {continueLabelOf(flow, from)}
      <Kbd tone="on-primary">↵</Kbd>
    </>
  );
  const problem = launchProblemOf(flow, from);
  if (problem !== null) {
    return (
      <>
        <Button size="sm" disabled>
          {label}
        </Button>
        <ErrorLine id="flow-launch-problem" text={problem} />
      </>
    );
  }
  return (
    <Button size="sm" asChild>
      <Link to="/new-task" search={{ flow: flow.id, from, repo: repoId }}>
        {label}
      </Link>
    </Button>
  );
}

function PickedFlow({
  repoId,
  read: { flow, loading, failed },
  from,
  onFromChange,
}: {
  repoId: string;
  read: ReturnType<typeof useFlow>;
  from: LaunchFrom;
  onFromChange: (from: LaunchFrom) => void;
}) {
  if (flow === null) {
    return loading ? null : <FlowNotLoaded failed={failed} />;
  }
  return (
    <>
      <FlowPreview
        flow={flow}
        runFrom={<RunFrom flow={flow} from={from} onChange={onFromChange} />}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <AsksFor flow={flow} />
        <ContinueWith
          repoId={repoId}
          flow={flow}
          from={launchFromOf(flow, from)}
        />
      </div>
    </>
  );
}

function NoFlowPicked({ repoId }: { repoId: string }) {
  return (
    <PageSection title="No flow" titleRole="heading">
      <p className="mb-3 text-body">{PLAIN_SESSION}</p>
      <Button size="sm" asChild>
        <Link to="/new-task" search={{ flow: NO_FLOW, repo: repoId }}>
          Continue without a flow
          <Kbd tone="on-primary">↵</Kbd>
        </Link>
      </Button>
    </PageSection>
  );
}

export function FlowChoice({ repo, flows, pick, onContinue }: FlowChoiceProps) {
  const filter = useRef<HTMLInputElement>(null);
  useEffect(() => {
    filter.current?.focus();
  }, []);
  const [picked, setPicked] = useState(() =>
    flows.some((flow) => flow.id === pick) ? pick : NO_FLOW,
  );
  const [chosen, setChosen] = useState<{ id: string; from: LaunchFrom }>({
    id: picked,
    from: "base",
  });
  const from = chosen.id === picked ? chosen.from : "base";
  usePreloadedFlows(flows);
  const pickedId = picked === NO_FLOW ? null : picked;
  const base = useFlow(pickedId);
  const version = useFlow(pickedId, from);
  const read = version.loading ? base : version;
  const continueOnEnter = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) {
      return;
    }
    if (picked === NO_FLOW) {
      event.preventDefault();
      onContinue(NO_FLOW, "base");
      return;
    }
    const listed = flows.find((candidate) => candidate.id === picked);
    const flow =
      read.flow ??
      (listed === undefined ? null : { ...listed, localChanges: null });
    if (flow === null) {
      return;
    }
    const launched = launchFromOf(flow, from);
    if (launchProblemOf(flow, launched) === null) {
      event.preventDefault();
      onContinue(picked, launched);
    }
  };
  return (
    <div className="grid min-h-0 gap-6 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <Command
        label="Flows"
        value={picked}
        onValueChange={setPicked}
        onKeyDown={continueOnEnter}
        surface="page"
      >
        <CommandInput ref={filter} placeholder="Filter flows" />
        <CommandList className="max-h-none">
          <CommandEmpty>No flow matches.</CommandEmpty>
          <CommandGroup>
            <CommandItem
              shape="card"
              value={NO_FLOW}
              keywords={["No flow", "plain session"]}
              onSelect={setPicked}
            >
              <span className="text-item font-medium">No flow</span>
              <span className="text-note-muted">{PLAIN_SESSION}</span>
            </CommandItem>
          </CommandGroup>
          {LEVELS.map((level) => {
            const shown = flows.filter((flow) => flow.level === level);
            return shown.length === 0 ? null : (
              <CommandGroup key={level} heading={headingOf(level, repo.name)}>
                <div className="flex flex-col gap-1.5">
                  {shown.map((flow) => (
                    <FlowCard key={flow.id} flow={flow} onPick={setPicked} />
                  ))}
                </div>
              </CommandGroup>
            );
          })}
        </CommandList>
        <p className="px-1 pt-1 text-detail-muted">↑↓ move · ↵ continue</p>
      </Command>
      <section
        aria-label="Preview"
        className="flex min-w-0 flex-col gap-4 rounded-xl border p-4"
      >
        {picked === NO_FLOW ? (
          <NoFlowPicked repoId={repo.id} />
        ) : (
          <PickedFlow
            repoId={repo.id}
            read={read}
            from={from}
            onFromChange={(next) => {
              setChosen({ id: picked, from: next });
            }}
          />
        )}
      </section>
    </div>
  );
}
