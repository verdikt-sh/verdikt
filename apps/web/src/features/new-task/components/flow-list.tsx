import type { FlowSummary } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { MessageSquare, Plus, SearchIcon, Workflow } from "lucide-react";
import { useId, useRef } from "react";

import { BaseRefMissing } from "~/components/base-ref-missing";
import { ErrorLine } from "~/components/error-line";
import { FlowVersionBadge } from "~/components/flow-version-badge";
import { Button } from "~/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import {
  PickList,
  PickListLabel,
  PickListOption,
} from "~/components/ui/pick-list";
import {
  FlowsFromMenu,
  flowsFromName,
} from "~/features/new-task/components/flows-from-menu";
import { LaunchPane } from "~/features/new-task/components/launch-frame";
import type { FlowPick } from "~/features/new-task/hooks/use-flow-pick";
import { usePickKeys } from "~/features/new-task/hooks/use-pick-keys";
import { branchGoneOf } from "~/features/new-task/lib/start-branch-problem";
import { stepCountOf } from "~/lib/flow-node";
import { MESSAGES } from "~/lib/messages";
import { NO_FLOW, NO_FLOW_NAME, NO_FLOW_SUMMARY } from "~/lib/new-task-search";

function FlowOption({
  id,
  flow,
  selected,
  onPick,
}: {
  id: string;
  flow: FlowSummary;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <PickListOption
      id={id}
      selected={selected}
      icon={<Workflow aria-hidden="true" />}
      onClick={onPick}
    >
      <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
        <span
          title={flow.token}
          className="col-span-2 truncate font-mono text-item @xl/launch:col-span-1"
        >
          {flow.token}
        </span>
        <span className="col-start-2 row-start-2 flex items-center gap-1.5 text-detail-muted @xl/launch:row-start-1">
          <FlowVersionBadge flow={flow} />
          <span className="hidden @xl/launch:inline">
            {stepCountOf(flow.stepCount)}
          </span>
        </span>
        {flow.description !== null && (
          <span className="col-start-1 row-start-2 truncate text-note-muted @xl/launch:col-span-2">
            {flow.description}
          </span>
        )}
      </span>
    </PickListOption>
  );
}

function ListNotes({ list: { read, rows } }: { list: FlowPick }) {
  const { from, chosen } = read;
  const gone =
    from === "repository" ? branchGoneOf(chosen.repo, chosen.flows) : null;
  return (
    <>
      {read.failed && (
        <div className="px-3 py-2">
          <ErrorLine
            id="flows-error"
            text={gone ?? MESSAGES["FLOWS.NOT_LOADED"].text}
          />
        </div>
      )}
      {rows.length === 0 && (
        <p className="px-3 py-6 text-center text-note-muted">
          No flow matches.
        </p>
      )}
    </>
  );
}

export function FlowList({ list }: { list: FlowPick }) {
  const { read, typed, flows, rows, picked, choose } = list;
  const listId = useId();
  const optionIdOf = (row: string): string =>
    `${listId}-${String(rows.indexOf(row))}`;
  const filter = useRef<HTMLInputElement>(null);
  usePickKeys({ filter, onMove: list.move, onEnter: list.open });
  return (
    <LaunchPane
      label="Flows"
      header={
        <div className="shrink-0 border-b p-2 pb-3">
          <InputGroup>
            <InputGroupInput
              ref={filter}
              role="combobox"
              aria-label="Filter flows"
              aria-expanded
              aria-autocomplete="list"
              aria-controls={listId}
              aria-activedescendant={
                picked === null ? undefined : optionIdOf(picked)
              }
              placeholder="Filter flows"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(event) => {
                list.type(event.target.value);
              }}
            />
            <InputGroupAddon>
              <SearchIcon aria-hidden="true" />
            </InputGroupAddon>
          </InputGroup>
        </div>
      }
      footer={
        <>
          <div className="-mr-3 -ml-2.5 min-w-0">
            <FlowsFromMenu read={read} filter={filter} />
          </div>
          <Button variant="ghost-muted" size="sm" className="-mr-2.5" asChild>
            <Link to="/flows/new">
              <Plus aria-hidden="true" />
              <span className="sr-only @2xl/launch:not-sr-only">New flow</span>
            </Link>
          </Button>
        </>
      }
    >
      {read.baseRefMissing && (
        <div className="p-2 pb-0">
          <BaseRefMissing>
            {MESSAGES["FLOWS.PICK_START_BRANCH"].text}
          </BaseRefMissing>
        </div>
      )}
      <PickList
        id={listId}
        aria-label="Flows"
        onMouseDown={(event) => {
          event.preventDefault();
          filter.current?.focus();
        }}
      >
        {rows.includes(NO_FLOW) && (
          <PickListOption
            id={optionIdOf(NO_FLOW)}
            selected={picked === NO_FLOW}
            icon={<MessageSquare aria-hidden="true" />}
            onClick={() => {
              choose(NO_FLOW);
            }}
          >
            <span className="text-item">{NO_FLOW_NAME}</span>
            <span className="truncate text-note-muted">{NO_FLOW_SUMMARY}</span>
          </PickListOption>
        )}
        {flows.length > 0 && (
          <PickListLabel>{flowsFromName(read)}</PickListLabel>
        )}
        {flows.map((one) => (
          <FlowOption
            key={one.id}
            id={optionIdOf(one.id)}
            flow={one}
            selected={one.id === picked}
            onPick={() => {
              choose(one.id);
            }}
          />
        ))}
      </PickList>
      <ListNotes list={list} />
    </LaunchPane>
  );
}
