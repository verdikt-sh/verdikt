import type { InsightsStoredKind } from "@repo/sdk";
import { type ReactNode, useRef } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Progress } from "~/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { PolicyConfirmation } from "~/features/insights/components/policy-confirmation";
import {
  edited,
  type Policy,
  type PolicyChange,
  type PolicyEdit,
  usePolicyChange,
} from "~/features/insights/hooks/use-policy-change";
import {
  ageChoices,
  type PolicyChoice,
  sizeChoices,
} from "~/features/insights/lib/policy-choices";
import {
  inKindOrder,
  kindName,
  prunableKind,
} from "~/features/insights/lib/stored-kinds";
import { cn } from "~/lib/cn";
import { formatStoredBytes, formatPercent } from "~/lib/format";

type StoragePoliciesProps = {
  input: Parameters<typeof usePolicyChange>[0];
  kinds: readonly InsightsStoredKind[];
};

type PolicyRowProps = {
  stored: InsightsStoredKind;
  changing: PolicyChange | null;
  onChange: (change: PolicyChange) => void;
};

type PolicyControlsProps = {
  name: string;
  policy: Policy;
  onEdit: (edit: PolicyEdit, opener: HTMLElement | null) => void;
};

type LimitSelectProps = {
  label: string;
  value: number | null;
  choices: readonly PolicyChoice[];
  onChoose: (limit: number | null, opener: HTMLElement | null) => void;
};

export function StoragePolicies({ input, kinds }: StoragePoliciesProps) {
  const { changing, question, start, confirm, cancel } = usePolicyChange(input);
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>What the server keeps</CardTitle>
        <CardDescription>
          For the whole organization. Applying a change that deletes something
          asks first.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="@container">
          <Table aria-label="What the server keeps">
            <TableHeader className="sr-only @2xl:not-sr-only @2xl:table-header-group">
              <TableRow>
                <TableHead>Kind</TableHead>
                <TableHead>Keep</TableHead>
                <TableHead>For</TableHead>
                <TableHead>Up to</TableHead>
                <TableHead>Stored</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {inKindOrder(kinds).map((stored) => (
                <PolicyRow
                  key={stored.kind}
                  stored={stored}
                  changing={changing?.kind === stored.kind ? changing : null}
                  onChange={(change) => {
                    start(change, stored.policy);
                  }}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
      {question === null ? null : (
        <PolicyConfirmation
          question={question}
          onCancel={cancel}
          onConfirm={() => {
            confirm(question);
          }}
        />
      )}
    </Card>
  );
}

function PolicyRow({ stored, changing, onChange }: PolicyRowProps) {
  const { policy } = stored;
  const name = kindName(stored.kind);
  const kind = prunableKind(stored.kind);
  const shown = changing === null ? policy : edited(policy, changing.edit);
  return (
    <TableRow
      aria-busy={changing !== null}
      className="grid grid-cols-2 @2xl:table-row"
    >
      <TableCell>{name}</TableCell>
      {kind === undefined ? (
        <TableCell colSpan={3} className="hidden @2xl:table-cell" />
      ) : (
        <PolicyControls
          name={name}
          policy={shown}
          onEdit={(edit, opener) => {
            onChange({ kind, edit, opener });
          }}
        />
      )}
      <TableCell
        className={cn(
          "flex items-center @2xl:table-cell",
          kind === undefined ? "justify-end" : "col-span-2",
        )}
      >
        <StoredSize name={name} stored={stored} />
      </TableCell>
    </TableRow>
  );
}

function PolicyControls({ name, policy, onEdit }: PolicyControlsProps) {
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <>
      <TableCell className="text-right @2xl:text-left">
        <Switch
          ref={keep}
          aria-label={`Keep ${name.toLowerCase()}`}
          checked={policy.keep}
          onCheckedChange={(value) => {
            onEdit({ field: "keep", value }, keep.current);
          }}
        />
      </TableCell>
      <LimitCell label="For">
        <LimitSelect
          label={`${name} for`}
          value={policy.maxAgeDays}
          choices={ageChoices(policy.maxAgeDays)}
          onChoose={(value, opener) => {
            onEdit({ field: "maxAgeDays", value }, opener);
          }}
        />
      </LimitCell>
      <LimitCell label="Up to">
        <LimitSelect
          label={`${name} up to`}
          value={policy.maxBytes}
          choices={sizeChoices(policy.maxBytes)}
          onChoose={(value, opener) => {
            onEdit({ field: "maxBytes", value }, opener);
          }}
        />
      </LimitCell>
    </>
  );
}

function LimitCell({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <TableCell>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="text-item-detail-muted @2xl:hidden">
          {label}
        </span>
        {children}
      </div>
    </TableCell>
  );
}

function keyOf({ limit }: PolicyChoice): string {
  return String(limit);
}

function LimitSelect({ label, value, choices, onChoose }: LimitSelectProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const chosen = choices.find(({ limit }) => limit === value);
  return (
    <Select
      value={String(value)}
      onValueChange={(next) => {
        const choice = choices.find((one) => keyOf(one) === next);
        if (choice !== undefined) {
          onChoose(choice.limit, trigger.current);
        }
      }}
    >
      <SelectTrigger
        ref={trigger}
        size="sm"
        aria-label={`${label} ${chosen?.label ?? ""}`}
        className="min-w-24"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {choices.map((choice) => (
          <SelectItem key={keyOf(choice)} value={keyOf(choice)}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function StoredSize({
  name,
  stored: { bytes, percent, runningOut },
}: {
  name: string;
  stored: InsightsStoredKind;
}) {
  if (percent === null) {
    return <span className="tabular-nums">{formatStoredBytes(bytes)}</span>;
  }
  return (
    <div className="flex items-center gap-2 tabular-nums">
      <Progress
        aria-label={`${name}, of their limit`}
        value={Math.min(percent, 100)}
        tone={runningOut ? "warning" : "brand"}
        className="w-24 shrink-0"
      />
      <span>
        {formatStoredBytes(bytes)}
        <span className="text-muted-foreground">
          {" · "}
          {formatPercent(percent / 100)}
        </span>
      </span>
    </div>
  );
}
