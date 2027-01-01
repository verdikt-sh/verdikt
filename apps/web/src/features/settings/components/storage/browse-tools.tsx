import type { Ref } from "react";

import { Input } from "~/components/ui/input";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { THIS_DEVICE } from "~/lib/secret-place";
import type { BrowseGrouping, BrowsePlace } from "~/lib/storage-search";

type Segment<Id extends string> = { id: Id; label: string };

const PLACES: readonly Segment<BrowsePlace>[] = [
  { id: "here", label: `On ${THIS_DEVICE.device}` },
  { id: "server", label: "Only on the server" },
  { id: "all", label: "All" },
];

const GROUPINGS: readonly Segment<BrowseGrouping>[] = [
  { id: "kind", label: "Kind" },
  { id: "task", label: "Task" },
  { id: "person", label: "Person" },
  { id: "repository", label: "Repository" },
  { id: "organisation", label: "Organization" },
];

type BrowseToolsProps = {
  filterRef: Ref<HTMLInputElement>;
  filter: string;
  where: BrowsePlace;
  group: BrowseGrouping;
  onFilter: (filter: string) => void;
  onWhere: (where: BrowsePlace) => void;
  onGroup: (group: BrowseGrouping) => void;
};

function Segments<Id extends string>({
  label,
  value,
  segments,
  onChoose,
}: {
  label: string;
  value: Id;
  segments: readonly Segment<Id>[];
  onChoose: (id: Id) => void;
}) {
  return (
    <RadioGroup
      layout="segments"
      aria-label={label}
      className="max-w-full flex-wrap"
      value={value}
      onValueChange={(chosen) => {
        const segment = segments.find(({ id }) => id === chosen);
        if (segment !== undefined) {
          onChoose(segment.id);
        }
      }}
    >
      {segments.map(({ id, label: text }) => (
        <RadioGroupItem
          key={id}
          variant="segment"
          value={id}
          className="shrink-0"
        >
          {text}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}

export function BrowseTools({
  filterRef,
  filter,
  where,
  group,
  onFilter,
  onWhere,
  onGroup,
}: BrowseToolsProps) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <Input
        ref={filterRef}
        type="search"
        aria-label="Filter"
        placeholder="Filter by name, task, person…"
        className="h-7 w-55"
        maxLength={200}
        value={filter}
        onChange={(event) => {
          onFilter(event.target.value);
        }}
      />
      <Segments
        label="Where"
        value={where}
        segments={PLACES}
        onChoose={onWhere}
      />
      <span className="text-intro-muted lg:ml-auto">Group by</span>
      <Segments
        label="Group by"
        value={group}
        segments={GROUPINGS}
        onChoose={onGroup}
      />
    </div>
  );
}
