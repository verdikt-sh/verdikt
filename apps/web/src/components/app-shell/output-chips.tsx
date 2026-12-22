import { useOutputState } from "~/api/script.queries";
import { OutputChipButton, OutputChipStill } from "~/components/output-chip";
import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { cn } from "~/lib/cn";
import { formatCount, formatCounted } from "~/lib/format";
import {
  MORE_OUTPUTS,
  type OutputChipEntry,
  outputEntryKey,
} from "~/lib/output-chips";

function stateKey(entry: OutputChipEntry) {
  return { runId: entry.runId, seq: entry.seq, key: entry.output.key };
}

export function OutputChip({ entry }: { entry: OutputChipEntry }) {
  const { answer, reread } = useOutputState(stateKey(entry), {
    follows: entry.output.refresh !== null,
  });
  return <OutputChipButton entry={entry} answer={answer} onLook={reread} />;
}

export function OutputChipCached({ entry }: { entry: OutputChipEntry }) {
  const { answer } = useOutputState(stateKey(entry), { follows: false });
  return <OutputChipStill entry={entry} answer={answer} />;
}

export function OutputChips({
  entries,
  limit,
  label,
  className,
}: {
  entries: readonly OutputChipEntry[];
  limit: number;
  label: string;
  className?: string;
}) {
  if (entries.length === 0) return null;
  const shown = entries.slice(0, limit);
  const rest = entries.slice(limit);
  return (
    <ul
      aria-label={label}
      className={cn("flex flex-wrap items-center gap-1.5", className)}
    >
      {shown.map((entry) => (
        <li key={outputEntryKey(entry)} className="min-w-0">
          <OutputChip entry={entry} />
        </li>
      ))}
      {rest.length > 0 && (
        <li>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="output-chip"
                size="chip"
                aria-label={formatCounted(rest.length, MORE_OUTPUTS)}
              >
                {`+${formatCount(rest.length)}`}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start">
              <ul aria-label="More outputs" className="flex flex-col gap-1.5">
                {rest.map((entry) => (
                  <li key={outputEntryKey(entry)} className="min-w-0">
                    <OutputChip entry={entry} />
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        </li>
      )}
    </ul>
  );
}
