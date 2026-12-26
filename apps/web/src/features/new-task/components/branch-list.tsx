import type { RepoBranch } from "@repo/sdk";
import { CheckIcon, SearchIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { useBranches } from "~/api/repo.queries";
import { ErrorLine } from "~/components/error-line";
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
import type { StartFrom } from "~/features/new-task/hooks/use-start-branch";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { defaultOf, foundBranches } from "~/lib/start-branches";

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

const BRANCH = { one: "more branch", other: "more branches" };

function leavesToMenu(event: KeyboardEvent<HTMLInputElement>): boolean {
  return (
    event.key === "Escape" ||
    event.key === "Tab" ||
    event.metaKey ||
    event.ctrlKey ||
    (event.key === "ArrowLeft" && event.currentTarget.value === "")
  );
}

function markOf({ isDefault, checkedOut }: RepoBranch): string | null {
  const marks = [isDefault && "Default", checkedOut && "Checked out"].filter(
    (mark) => mark !== false,
  );
  return marks.length === 0 ? null : marks.join(" · ");
}

function BranchOption({
  id,
  branch,
  active,
  chosen,
  onPoint,
  onPick,
}: {
  id: string;
  branch: RepoBranch;
  active: boolean;
  chosen: boolean;
  onPoint: () => void;
  onPick: () => void;
}) {
  const mark = markOf(branch);
  return (
    <PickListOption
      id={id}
      selected={active}
      aria-checked={chosen}
      icon={null}
      className="h-8"
      onPointerMove={onPoint}
      onClick={onPick}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span
          title={branch.name}
          className="min-w-0 truncate font-mono text-row"
        >
          {branch.name}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-note-muted">
          {mark}
          {chosen && <CheckIcon aria-hidden="true" className="size-3.5" />}
        </span>
      </span>
    </PickListOption>
  );
}

function BranchNotes({
  read: { isPending, isError, data },
  none,
  hidden,
}: {
  read: ReturnType<typeof useBranches>;
  none: boolean;
  hidden: number;
}) {
  if (isPending) {
    return (
      <p className="px-4 pt-1 pb-3 text-note-muted">
        {MESSAGES["BRANCHES.LOADING"].text}
      </p>
    );
  }
  if (isError && data === undefined) {
    return (
      <div className="px-4 pt-1 pb-3">
        <ErrorLine
          id="branches-error"
          text={MESSAGES["BRANCHES.NOT_LOADED"].text}
        />
      </div>
    );
  }
  if (none) {
    return <p className="px-4 pt-1 pb-3 text-note-muted">No branch matches.</p>;
  }
  return hidden === 0 ? null : (
    <p className="px-4 pb-3 text-note-muted">
      {formatCounted(hidden, BRANCH)}. Type to find them.
    </p>
  );
}

export function BranchList({
  start: { repoId, chosen: kept, choose },
  onChosen,
}: {
  start: StartFrom;
  onChosen: () => void;
}) {
  const read = useBranches(repoId);
  const { refetch } = read;
  const [typed, setTyped] = useState("");
  const [pointed, setPointed] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const branches = read.data?.branches ?? [];
  const chosen = kept?.ref ?? defaultOf(branches)?.ref ?? null;
  const { groups, hidden } = foundBranches(branches, typed);
  const rows = groups.flatMap((group) => group.branches);
  const preferred = typed.trim() === "" ? chosen : null;
  const active =
    rows.find(({ ref }) => ref === pointed) ??
    rows.find(({ ref }) => ref === preferred) ??
    rows[0] ??
    null;
  const optionIdOf = (branch: RepoBranch): string =>
    `${listId}-${String(rows.indexOf(branch))}`;

  useEffect(() => {
    field.current?.focus();
    void refetch();
  }, [refetch]);

  const pick = (branch: RepoBranch): void => {
    choose(branch);
    onChosen();
  };

  const press = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || leavesToMenu(event)) {
      return;
    }
    event.stopPropagation();
    const by = STEPS[event.key];
    if (by !== undefined) {
      event.preventDefault();
      const at = active === null ? -1 : rows.indexOf(active);
      const next = rows[Math.min(Math.max(at + by, 0), rows.length - 1)];
      setPointed(next?.ref ?? null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (active !== null && !event.repeat) {
        pick(active);
      }
    }
  };

  return (
    <div className="flex max-h-[inherit] min-h-0 flex-col">
      <div className="shrink-0 p-2 pb-1">
        <InputGroup variant="list">
          <InputGroupInput
            ref={field}
            role="combobox"
            aria-label="Find a branch"
            aria-expanded
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={
              active === null ? undefined : optionIdOf(active)
            }
            placeholder="Find a branch"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setPointed(null);
            }}
            onKeyDown={press}
          />
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
      </div>
      <div className="min-h-0 overflow-y-auto">
        <PickList
          id={listId}
          aria-label="Branches"
          className="mx-1"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          {groups.map(({ label, branches: listed }) => (
            <div
              key={label}
              role="group"
              aria-label={label}
              className="not-first:mt-1.5"
            >
              <PickListLabel variant="group">{label}</PickListLabel>
              {listed.map((branch) => (
                <BranchOption
                  key={branch.ref}
                  id={optionIdOf(branch)}
                  branch={branch}
                  active={branch === active}
                  chosen={branch.ref === chosen}
                  onPoint={() => {
                    setPointed(branch.ref);
                  }}
                  onPick={() => {
                    pick(branch);
                  }}
                />
              ))}
            </div>
          ))}
        </PickList>
        <BranchNotes read={read} none={rows.length === 0} hidden={hidden} />
      </div>
    </div>
  );
}
