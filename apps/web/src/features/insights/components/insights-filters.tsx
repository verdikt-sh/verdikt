import type {
  InsightsFilterChoices,
  InsightsSkillCaller,
  InsightsSkillLevel,
} from "@repo/sdk";
import { Search, X } from "lucide-react";

import {
  InputGroup,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useShowsMembers } from "~/features/insights/hooks/use-shows-members";
import { PERIODS } from "~/features/insights/lib/periods";
import {
  INSIGHTS_SEARCH_LENGTH,
  type InsightsSearch,
} from "~/lib/insights-search";

type Choice = { value: string; label: string };

type InsightsFiltersProps = {
  chosen: InsightsSearch;
  choices: InsightsFilterChoices | null;
  onChange: (change: Partial<InsightsSearch>) => void;
};

type FilterSelectProps = {
  label: string;
  value: string;
  choices: readonly Choice[];
  onChoose: (value: string) => void;
};

const ALL = "all";

const ONE = "one:";

const LEVELS: readonly { value: InsightsSkillLevel; label: string }[] = [
  { value: "org", label: "Organization" },
  { value: "repo", label: "Repo" },
];

const CALLERS: readonly { value: InsightsSkillCaller; label: string }[] = [
  { value: "person", label: "A person" },
  { value: "flow", label: "A flow" },
  { value: "agent", label: "The agent" },
];

const NO_CHOICES: InsightsFilterChoices = { members: [], repos: [] };

function withAll(
  known: readonly Choice[],
  chosen: Choice | null,
): readonly Choice[] {
  const listed =
    chosen === null || known.some(({ value }) => value === chosen.value)
      ? known
      : [...known, chosen];
  return [
    { value: ALL, label: "All" },
    ...listed.map(({ value, label }) => ({ value: `${ONE}${value}`, label })),
  ];
}

function chosenOf(value: string): string | undefined {
  return value === ALL ? undefined : value.slice(ONE.length);
}

function valueOf(chosen: string | undefined): string {
  return chosen === undefined ? ALL : `${ONE}${chosen}`;
}

export function InsightsFilters({
  chosen,
  choices,
  onChange,
}: InsightsFiltersProps) {
  const { members, repos } = choices ?? NO_CHOICES;
  const { tab, period, repo, member, search } = chosen;
  const showsMembers = useShowsMembers();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterSelect
        label="Period"
        value={period}
        choices={PERIODS}
        onChoose={(value) => {
          const next = PERIODS.find((known) => known.value === value);
          onChange({ period: next?.value ?? period });
        }}
      />
      {tab === "storage" ? (
        <>
          <UnusedFilter label="Repo" />
          <UnusedFilter label="Member" />
        </>
      ) : (
        <>
          <FilterSelect
            label="Repo"
            value={valueOf(repo)}
            choices={withAll(
              repos.map((name) => ({ value: name, label: name })),
              repo === undefined ? null : { value: repo, label: repo },
            )}
            onChoose={(value) => {
              onChange({ repo: chosenOf(value) });
            }}
          />
          {showsMembers && (
            <FilterSelect
              label="Member"
              value={valueOf(member)}
              choices={withAll(
                members.map(({ id, name }) => ({ value: id, label: name })),
                member === undefined
                  ? null
                  : {
                      value: member,
                      label: choices === null ? "One member" : "Former member",
                    },
              )}
              onChoose={(value) => {
                onChange({ member: chosenOf(value) });
              }}
            />
          )}
        </>
      )}
      {tab === "skills" && <SkillFilters chosen={chosen} onChange={onChange} />}
      {tab === "frictions" && (
        <FrictionSearch
          search={search}
          onSearch={(next) => {
            onChange({ search: next });
          }}
        />
      )}
    </div>
  );
}

function SkillFilters({
  chosen: { level, caller },
  onChange,
}: Pick<InsightsFiltersProps, "chosen" | "onChange">) {
  return (
    <>
      <FilterSelect
        label="Level"
        value={level ?? ALL}
        choices={[{ value: ALL, label: "All" }, ...LEVELS]}
        onChoose={(value) => {
          onChange({ level: LEVELS.find((one) => one.value === value)?.value });
        }}
      />
      <FilterSelect
        label="Called by"
        value={caller ?? ALL}
        choices={[{ value: ALL, label: "Anyone" }, ...CALLERS]}
        onChoose={(value) => {
          onChange({
            caller: CALLERS.find((one) => one.value === value)?.value,
          });
        }}
      />
    </>
  );
}

function FilterSelect({ label, value, choices, onChoose }: FilterSelectProps) {
  const shown = choices.find((choice) => choice.value === value)?.label ?? "";
  return (
    <Select value={value} onValueChange={onChoose}>
      <SelectTrigger
        size="sm"
        aria-label={`${label} ${shown}`}
        className="max-w-60"
      >
        <span className="text-muted-foreground">{label}</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function UnusedFilter({ label }: { label: string }) {
  return (
    <Select value={ALL} open={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <SelectTrigger
            size="sm"
            aria-label={`${label} All`}
            aria-disabled={true}
          >
            <span className="text-muted-foreground">{label}</span>
            All
          </SelectTrigger>
        </TooltipTrigger>
        <TooltipContent>Storage covers every repo and member</TooltipContent>
      </Tooltip>
    </Select>
  );
}

function FrictionSearch({
  search,
  onSearch,
}: {
  search: string;
  onSearch: (search: string) => void;
}) {
  return (
    <InputGroup variant="search" className="w-full sm:ml-auto sm:w-60">
      <Search
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <InputGroupInput
        aria-label="Search frictions"
        placeholder="Search frictions"
        spellCheck={false}
        autoComplete="off"
        maxLength={INSIGHTS_SEARCH_LENGTH}
        value={search}
        onChange={(event) => {
          onSearch(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && search !== "") {
            event.stopPropagation();
            onSearch("");
          }
        }}
      />
      {search !== "" && (
        <InputGroupButton
          size="icon-xs"
          aria-label="Clear the search"
          onClick={() => {
            onSearch("");
          }}
        >
          <X aria-hidden="true" className="size-3" />
        </InputGroupButton>
      )}
    </InputGroup>
  );
}
