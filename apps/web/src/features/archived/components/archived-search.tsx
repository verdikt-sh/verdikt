import { Search, X } from "lucide-react";

import {
  InputGroup,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group";

type ArchivedSearchProps = {
  query: string;
  onChange: (query: string) => void;
};

export function ArchivedSearch({ query, onChange }: ArchivedSearchProps) {
  return (
    <InputGroup variant="search" className="w-36 sm:w-[260px]">
      <Search
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <InputGroupInput
        aria-label="Search archived"
        placeholder="Search archived"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && query !== "") {
            event.stopPropagation();
            onChange("");
          }
        }}
      />
      {query !== "" && (
        <InputGroupButton
          size="icon-xs"
          aria-label="Clear the search"
          onClick={() => {
            onChange("");
          }}
        >
          <X aria-hidden="true" className="size-3" />
        </InputGroupButton>
      )}
    </InputGroup>
  );
}
