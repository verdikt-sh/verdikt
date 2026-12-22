import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";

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
  type VariantRow,
  runNumberLabel,
} from "~/lib/run-again";

type VariantTableProps = {
  columns: readonly string[];
  rows: readonly VariantRow[];
  heading: string | null;
  note: ReactNode;
  earlier: number | null;
  onToggle: (at: number) => void;
  onAdd: (cells: Record<string, string>) => void;
};

export function VariantTable({
  columns,
  rows,
  heading,
  note,
  earlier,
  onToggle,
  onAdd,
}: VariantTableProps) {
  const [adding, setAdding] = useState<Record<string, string> | null>(null);
  const budget = budgetSummaryOf(rows);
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
          {adding === null ? null : (
            <TableRow>
              <TableCell>
                <span className="sr-only">New variant</span>
              </TableCell>
              {columns.map((column) => (
                <TableCell key={column}>
                  <Input
                    aria-label={`New variant ${column}`}
                    value={adding[column] ?? ""}
                    onChange={(event) => {
                      setAdding({ ...adding, [column]: event.target.value });
                    }}
                  />
                </TableCell>
              ))}
              {budget.cells === null ? null : <TableCell />}
              <TableCell className="text-right">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={Object.values(adding).every(
                    (cell) => cell.trim() === "",
                  )}
                  onClick={() => {
                    onAdd(adding);
                    setAdding(null);
                  }}
                >
                  Add
                </Button>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {adding === null ? (
        <Button
          size="xs"
          variant="ghost-muted"
          className="self-start"
          onClick={() => {
            setAdding({});
          }}
        >
          <Plus aria-hidden="true" />
          Add a variant
        </Button>
      ) : null}
    </section>
  );
}
