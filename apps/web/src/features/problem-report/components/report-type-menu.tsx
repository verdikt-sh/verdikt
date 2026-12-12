import type { ReportType } from "@repo/sdk";
import { ChevronDown } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

const REPORT_TYPES = ["Bug", "Feature"] as const satisfies ReportType[];

type ReportTypeMenuProps = {
  type: ReportType;
  disabled: boolean;
  onType: (type: ReportType) => void;
};

export function ReportTypeMenu({
  type,
  disabled,
  onType,
}: ReportTypeMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          aria-label={`Type: ${type}`}
        >
          {type}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={type}>
          {REPORT_TYPES.map((choice) => (
            <DropdownMenuRadioItem
              key={choice}
              value={choice}
              onSelect={() => {
                onType(choice);
              }}
            >
              {choice}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
