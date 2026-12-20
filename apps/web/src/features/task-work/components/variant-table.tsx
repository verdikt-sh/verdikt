import { Plus } from "lucide-react";
import { useState } from "react";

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
import { cellOf, type VariantRow, runNumberLabel } from "~/lib/run-again";

type VariantTableProps = {
  columns: readonly string[];
  rows: readonly VariantRow[];
  earlier: number;
  input: string;
  onToggle: (at: number) => void;
  onAdd: (cells: Record<string, string>) => void;
};

export function VariantTable({
  columns,
  rows,
  earlier,
  input,
  onToggle,
  onAdd,
}: VariantTableProps) {
  const [adding, setAdding] = useState<Record<string, string> | null>(null);
  return (
    <section aria-label="Variants" className="flex flex-col gap-1.5">
      <FieldTitle className="items-baseline">
        <span className="font-medium">Variants</span>
        <span className="text-note-muted">
          <span className="font-mono">{input}</span> · one session each, one
          after the other
        </span>
      </FieldTitle>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-6">
              <span className="sr-only">Runs</span>
            </TableHead>
            {columns.map((column) => (
              <TableHead key={column}>{column}</TableHead>
            ))}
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
              <TableCell className="text-right">
                {!row.checked && row.ran ? (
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
