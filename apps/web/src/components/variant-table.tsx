import { Plus } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { FieldTitle } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import {
  budgetSummaryOf,
  cellOf,
  isBlankVariant,
  runNumberLabel,
  type VariantCells,
  type VariantRow,
} from "~/lib/run-again";

type VariantTableProps = {
  columns: readonly string[];
  rows: readonly VariantRow[];
  heading: string | null;
  note: ReactNode;
  earlier: number | null;
  typed: VariantCells | null;
  onToggle: (at: number) => void;
  onType: (cells: VariantCells) => void;
  onAdd: (cells: VariantCells) => void;
};

function NewVariantRow({
  columns,
  cells,
  withBudget,
  onType,
  onAdd,
}: Pick<VariantTableProps, "columns" | "onType" | "onAdd"> & {
  cells: VariantCells;
  withBudget: boolean;
}) {
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  const addOnEnter = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (
      event.key !== "Enter" ||
      event.metaKey ||
      event.ctrlKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    if (!isBlankVariant(cells)) {
      onAdd(cells);
    }
  };
  return (
    <TableRow>
      <TableCell>
        <span className="sr-only">New variant</span>
      </TableCell>
      {columns.map((column, index) => (
        <TableCell key={column}>
          <Input
            aria-label={`New variant ${column}`}
            ref={index === 0 ? first : undefined}
            value={cells[column] ?? ""}
            onKeyDown={addOnEnter}
            onChange={(event) => {
              onType({ ...cells, [column]: event.target.value });
            }}
          />
        </TableCell>
      ))}
      {withBudget ? <TableCell /> : null}
      <TableCell className="text-right">
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={isBlankVariant(cells)}
          onClick={() => {
            onAdd(cells);
          }}
        >
          Add
        </Button>
      </TableCell>
    </TableRow>
  );
}

export function VariantTable({
  columns,
  rows,
  heading,
  note,
  earlier,
  typed,
  onToggle,
  onType,
  onAdd,
}: VariantTableProps) {
  const budget = budgetSummaryOf(rows);
  const opener = useRef<HTMLButtonElement>(null);
  const added = useRef(false);
  useEffect(() => {
    if (typed === null && added.current) {
      added.current = false;
      opener.current?.focus();
    }
  }, [typed]);
  return (
    <section aria-label="Variants" className="flex flex-col gap-1.5">
      <FieldTitle className="items-baseline">
        <span className="font-medium">Variants</span>
        <span className="text-note-muted">{note}</span>
        {budget.each === null ? null : (
          <span className="ml-auto text-note-muted">{budget.each}</span>
        )}
      </FieldTitle>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-6">
              {heading ?? <span className="sr-only">Runs</span>}
            </TableHead>
            {columns.map((column) => (
              <TableHead key={column}>{column}</TableHead>
            ))}
            {budget.cells === null ? null : <TableHead>budget</TableHead>}
            <TableHead>
              <span className="sr-only">Result</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow key={`${String(index)}-${row.label}`}>
              <TableCell>
                <Checkbox
                  aria-label={`Run ${row.label}`}
                  checked={row.checked}
                  onCheckedChange={() => {
                    onToggle(index);
                  }}
                />
              </TableCell>
              {columns.map((column) => (
                <TableCell key={column}>
                  <span className="font-mono">{cellOf(row.value, column)}</span>
                </TableCell>
              ))}
              {budget.cells === null ? null : (
                <TableCell>
                  <span className="text-note-muted">{budget.cells[index]}</span>
                </TableCell>
              )}
              <TableCell className="text-right">
                {earlier !== null && !row.checked && row.ran ? (
                  <Badge variant="change" data-tone="success">
                    {runNumberLabel(earlier)} result kept
                  </Badge>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
          {typed === null ? null : (
            <NewVariantRow
              columns={columns}
              cells={typed}
              withBudget={budget.cells !== null}
              onType={onType}
              onAdd={(cells) => {
                added.current = true;
                onAdd(cells);
              }}
            />
          )}
        </TableBody>
      </Table>
      {typed === null ? (
        <Button
          ref={opener}
          type="button"
          size="xs"
          variant="ghost-muted"
          className="self-start"
          onClick={() => {
            onType({});
          }}
        >
          <Plus aria-hidden="true" />
          Add a variant
        </Button>
      ) : null}
    </section>
  );
}
