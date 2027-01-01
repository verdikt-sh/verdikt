import type { InsightsPolicyRules } from "@repo/sdk";
import { type ReactNode, type RefObject, useRef } from "react";

import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import { Switch } from "~/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import type {
  ServerPolicyChange,
  ServerPolicyEdit,
} from "~/features/settings/hooks/use-server-policy-change";
import {
  ageChoices,
  ageId,
  ageLabel,
  sizeChoices,
  sizeId,
  sizeLabel,
  WHEN_FULL_CHOICES,
  WHEN_FULL_LABELS,
} from "~/features/settings/lib/server-policy-choices";
import { formatLongDay } from "~/lib/date-format";
import { formatPercent, formatStoredBytes } from "~/lib/format";
import {
  FIXED_KINDS,
  type FixedKind,
  kindName,
  type PrunableKind,
  prunableKind,
} from "~/lib/stored-kinds";

type ServerPolicyRow = {
  kind: string;
  rules: InsightsPolicyRules;
  canStop: boolean;
  isSaving: boolean;
  bytes: number | null;
  percent: number | null;
  runningOut: boolean;
  heldBytes: number;
  pending: { effectiveAt: string; bytes: number | null } | null;
};

type ServerPolicyChanges = {
  onEdit: (change: ServerPolicyChange) => void;
  onUndo: (kind: PrunableKind) => void;
};

type Shown = {
  showsSizes: boolean;
  knowsNewRules: boolean;
  hasLimit: boolean;
  changes: ServerPolicyChanges | null;
};

type ServerPolicyTableProps = Shown & {
  rows: readonly ServerPolicyRow[];
  fixedBytes: ReadonlyMap<string, number>;
};

type ServerPolicyRowProps = Shown & { row: ServerPolicyRow };

type RuleCellsProps = Omit<Shown, "showsSizes" | "changes"> & {
  name: string;
  kind: string;
  rules: InsightsPolicyRules;
  canStop: boolean;
  onEdit: ((edit: ServerPolicyEdit, opener: HTMLElement | null) => void) | null;
};

const NOTHING = "–";

export function ServerPolicyTable({
  rows,
  fixedBytes,
  ...shown
}: ServerPolicyTableProps) {
  return (
    <Table aria-label="What the server keeps" look="form">
      <TableHeader>
        <TableRow>
          <TableHead>Kind</TableHead>
          <TableHead>Keep</TableHead>
          <TableHead>For</TableHead>
          <TableHead>Up to</TableHead>
          <TableHead>When full</TableHead>
          {shown.showsSizes && (
            <TableHead className="text-right">Stored</TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <PrunableRow key={row.kind} row={row} {...shown} />
        ))}
        {FIXED_KINDS.map((fixed) => (
          <FixedRow
            key={fixed.kind}
            fixed={fixed}
            bytes={fixedBytes.get(fixed.kind) ?? null}
            showsSizes={shown.showsSizes}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function PrunableRow({
  row,
  showsSizes,
  knowsNewRules,
  hasLimit,
  changes,
}: ServerPolicyRowProps) {
  const keep = useRef<HTMLButtonElement>(null);
  const { rules, bytes, heldBytes, pending } = row;
  const name = kindName(row.kind);
  const kind = prunableKind(row.kind);
  const edits =
    changes === null || kind === undefined ? null : { kind, ...changes };
  const onEdit =
    edits === null
      ? null
      : (edit: ServerPolicyEdit, opener: HTMLElement | null) => {
          edits.onEdit({ kind: edits.kind, edit, opener });
        };
  return (
    <TableRow aria-busy={row.isSaving}>
      <NameCell name={name}>
        {heldBytes > 0 && (
          <div className="mt-0.5 text-item-detail-muted">
            {`${formatStoredBytes(heldBytes)} exist only here. Your rules apply to them too.`}
          </div>
        )}
        {pending !== null && (
          <PendingDeletion
            name={name}
            pending={pending}
            onUndo={
              edits === null
                ? null
                : () => {
                    edits.onUndo(edits.kind);
                  }
            }
            focusNext={keep}
          />
        )}
      </NameCell>
      <TableCell>
        <KeepControl
          name={name}
          keeps={rules.keep}
          control={keep}
          onEdit={onEdit}
        />
      </TableCell>
      {rules.keep ? (
        <RuleCells
          name={name}
          kind={row.kind}
          rules={rules}
          canStop={row.canStop}
          knowsNewRules={knowsNewRules}
          hasLimit={hasLimit}
          onEdit={onEdit}
        />
      ) : (
        <TableCell colSpan={3}>
          <span className="text-muted-foreground">Not kept</span>
        </TableCell>
      )}
      {showsSizes && (
        <TableCell className="text-right">
          <StoredSize
            name={name}
            bytes={bytes}
            percent={row.percent}
            runningOut={row.runningOut}
          />
        </TableCell>
      )}
    </TableRow>
  );
}

function NameCell({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <th
      scope="row"
      className="min-w-48 p-2 text-left align-middle font-normal whitespace-normal"
    >
      {name}
      {children}
    </th>
  );
}

function KeepControl({
  name,
  keeps,
  control,
  onEdit,
}: {
  name: string;
  keeps: boolean;
  control: RefObject<HTMLButtonElement | null>;
  onEdit: ((edit: ServerPolicyEdit, opener: HTMLElement | null) => void) | null;
}) {
  if (onEdit === null) {
    return keeps ? "Yes" : "No";
  }
  return (
    <div className="flex">
      <Switch
        ref={control}
        tone="neutral"
        aria-label={`Keep ${name.toLowerCase()}`}
        checked={keeps}
        onCheckedChange={(value) => {
          onEdit({ keep: value }, control.current);
        }}
      />
    </div>
  );
}

function RuleCells({
  name,
  kind,
  rules,
  canStop,
  knowsNewRules,
  hasLimit,
  onEdit,
}: RuleCellsProps) {
  const fills = rules.maxBytes !== null || hasLimit;
  return (
    <>
      <TableCell>
        {onEdit === null ? (
          ageLabel(rules)
        ) : (
          <PlainSelect
            saysChoice
            align="start"
            label={`${name}: for`}
            className="min-w-46"
            value={ageId(rules)}
            options={ageChoices({
              kind,
              knowsArchive: knowsNewRules,
              current: rules,
            })}
            onChoose={({ value }, opener) => {
              onEdit(value, opener);
            }}
          />
        )}
      </TableCell>
      <TableCell>
        {onEdit === null ? (
          sizeLabel(rules.maxBytes)
        ) : (
          <PlainSelect
            saysChoice
            align="start"
            label={`${name}: up to`}
            className="min-w-22"
            value={sizeId(rules.maxBytes)}
            options={sizeChoices(rules.maxBytes, "kind")}
            onChoose={({ value: maxBytes }, opener) => {
              onEdit({ maxBytes }, opener);
            }}
          />
        )}
      </TableCell>
      <TableCell>
        {!fills ? (
          <span className="text-muted-foreground">{NOTHING}</span>
        ) : onEdit === null ||
          !knowsNewRules ||
          (!canStop && rules.whenFull === "delete") ? (
          WHEN_FULL_LABELS[rules.whenFull]
        ) : (
          <PlainSelect
            saysChoice
            align="start"
            label={`${name}: when full`}
            className="min-w-36"
            value={rules.whenFull}
            options={WHEN_FULL_CHOICES}
            onChoose={({ value: whenFull }, opener) => {
              onEdit({ whenFull }, opener);
            }}
          />
        )}
      </TableCell>
    </>
  );
}

function PendingDeletion({
  name,
  pending: { effectiveAt, bytes },
  onUndo,
  focusNext,
}: {
  name: string;
  pending: NonNullable<ServerPolicyRow["pending"]>;
  onUndo: (() => void) | null;
  focusNext: RefObject<HTMLButtonElement | null>;
}) {
  const day = formatLongDay(Date.parse(effectiveAt));
  const what = bytes === null ? "some of it" : formatStoredBytes(bytes);
  return (
    <div className="mt-1 flex items-center gap-1.5">
      <span className="text-item-detail text-warning">
        {bytes === 0 ? `Changes on ${day}` : `Deletes ${what} on ${day}`}
      </span>
      {onUndo !== null && (
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Undo the deletion of ${name.toLowerCase()}`}
          onClick={() => {
            onUndo();
            focusNext.current?.focus();
          }}
        >
          Undo
        </Button>
      )}
    </div>
  );
}

function FixedRow({
  fixed: { name, kept },
  bytes,
  showsSizes,
}: {
  fixed: FixedKind;
  bytes: number | null;
  showsSizes: boolean;
}) {
  return (
    <TableRow>
      <NameCell name={name} />
      <TableCell colSpan={4}>
        <span className="text-muted-foreground">{kept}</span>
      </TableCell>
      {showsSizes && (
        <TableCell className="text-right">
          <StoredSize
            name={name}
            bytes={bytes}
            percent={null}
            runningOut={false}
          />
        </TableCell>
      )}
    </TableRow>
  );
}

function StoredSize({
  name,
  bytes,
  percent,
  runningOut,
}: {
  name: string;
  bytes: number | null;
  percent: number | null;
  runningOut: boolean;
}) {
  if (bytes === null) {
    return (
      <>
        <span aria-hidden="true" className="text-muted-foreground">
          {NOTHING}
        </span>
        <span className="sr-only">Not measured</span>
      </>
    );
  }
  if (percent === null) {
    return <span className="tabular-nums">{formatStoredBytes(bytes)}</span>;
  }
  return (
    <div className="flex items-center justify-end gap-1.5 tabular-nums">
      {formatStoredBytes(bytes)}
      <Progress
        aria-label={`${name}, of their limit`}
        value={Math.min(percent, 100)}
        tone={runningOut ? "warning" : "brand"}
        className="w-12 shrink-0"
      />
      <span className="text-muted-foreground">
        {formatPercent(percent / 100)}
      </span>
    </div>
  );
}
