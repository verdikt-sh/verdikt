import type { DeviceStorageOverview } from "@repo/sdk";
import { type ReactNode, useRef } from "react";

import { useEveryAgentNamed } from "~/api/agent.queries";
import { Button } from "~/components/ui/button";
import {
  useClearCaches,
  useUndoRemoval,
} from "~/features/settings/api/device-storage.mutations";
import {
  useFreeUpGroups,
  useMoveStatuses,
  usePendingRemovals,
} from "~/features/settings/api/device-storage.queries";
import { DiffersNote } from "~/features/settings/components/storage/differs-note";
import { KeepSelect } from "~/features/settings/components/storage/keep-select";
import { KindLine } from "~/features/settings/components/storage/kind-line";
import {
  MoveNotes,
  PendingRemovalNote,
} from "~/features/settings/components/storage/leaving-notes";
import type { ChooseKeep } from "~/features/settings/hooks/use-keep-rule-change";
import { type KindRow, KIND_NAMES } from "~/features/settings/lib/device-kinds";
import { isMoveRule } from "~/features/settings/lib/keep-options";
import {
  sizeOfKind,
  type StorageView,
} from "~/features/settings/lib/storage-view";
import { whenSaved } from "~/features/settings/lib/when-saved";
import { notify, notifyFailure } from "~/lib/notify";

export type KeepControls = {
  shown: (name: Parameters<ChooseKeep>[0]["name"]) => string;
  choose: ChooseKeep;
};

type KindRowsProps = {
  rows: readonly KindRow[];
  view: StorageView;
  overview: DeviceStorageOverview | null;
  controls: KeepControls;
  onSeeWhy: (kind: KindRow["kind"], opener: HTMLElement) => void;
};

function hasNoServer(
  { control }: KindRow,
  { scope, organisations }: StorageView,
): boolean {
  return (
    control.type === "rule" &&
    isMoveRule(control.name) &&
    (scope === "personal" || organisations.length === 0)
  );
}

function FixedText({ text }: { text: string }) {
  return <span className="text-item-detail-muted">{text}</span>;
}

function ClearCaches({ isEmpty }: { isEmpty: boolean }) {
  const { data: freeable } = useFreeUpGroups();
  const hasNothing =
    freeable === undefined
      ? isEmpty
      : freeable.groups.every(({ id }) => id !== "caches");
  const clear = useClearCaches({
    onError: (error) => {
      notifyFailure(error, "UNEXPECTED");
    },
  });
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label="Clear the caches"
      disabled={hasNothing || clear.isPending}
      onClick={() => {
        void whenSaved(clear.mutateAsync(), () => {
          notify("DEVICE_STORAGE.CACHES_CLEARED");
        });
      }}
    >
      Clear
    </Button>
  );
}

function KindRowLine({
  row,
  view,
  overview,
  controls,
  onSeeWhy,
}: Omit<KindRowsProps, "rows"> & { row: KindRow }) {
  const { kind, control } = row;
  const { scope, isDefault } = view;
  const name = useRef<HTMLAnchorElement>(null);
  const select = useRef<HTMLButtonElement>(null);
  const removals = usePendingRemovals().data?.removals ?? [];
  const moves = useMoveStatuses().data?.moves ?? [];
  const undo = useUndoRemoval({
    onError: (error) => {
      notifyFailure(error, "UNEXPECTED");
    },
  });
  const agents = useEveryAgentNamed();
  const inScope = (organisationId: string | null): boolean =>
    isDefault || organisationId === scope;

  const notes = (
    <>
      {control.type === "rule" ? (
        <DiffersNote name={control.name} view={view} />
      ) : null}
      {removals
        .filter((removal) => removal.kind === kind && removal.scope === scope)
        .map((removal) => (
          <PendingRemovalNote
            key={removal.id}
            removal={removal}
            of={KIND_NAMES[kind].toLowerCase()}
            onUndo={() => {
              undo.mutate(removal.id);
              (select.current ?? name.current)?.focus();
            }}
          />
        ))}
      <MoveNotes
        moves={moves.filter(
          (move) => move.kind === kind && inScope(move.organisationId),
        )}
        of={KIND_NAMES[kind].toLowerCase()}
        onSeeWhy={(opener) => {
          onSeeWhy(kind, opener);
        }}
      />
    </>
  );

  const detailText = (): string => {
    if (kind === "conversations" && hasNoServer(row, view)) {
      return "What you and your agents said.";
    }
    return typeof row.detail === "string" ? row.detail : row.detail(agents);
  };

  const controlShown = (): ReactNode => {
    if (hasNoServer(row, view)) {
      return <FixedText text="No server to move to" />;
    }
    switch (control.type) {
      case "fixed":
        return <FixedText text={control.text} />;
      case "clear":
        return (
          <ClearCaches isEmpty={sizeOfKind(overview, { kind, scope }) === 0} />
        );
      case "rule":
        return (
          <KeepSelect
            name={control.name}
            label={`Keep ${KIND_NAMES[kind]}`}
            view={view}
            control={select}
            value={controls.shown(control.name)}
            onChoose={controls.choose}
          />
        );
      default:
        return control satisfies never;
    }
  };

  return (
    <KindLine
      nameRef={name}
      kind={kind}
      detail={detailText()}
      scope={scope}
      size={sizeOfKind(overview, { kind, scope })}
      notes={notes}
    >
      {controlShown()}
    </KindLine>
  );
}

export function KindRows({ rows, ...shared }: KindRowsProps) {
  return rows
    .filter(({ isPerScope }) => shared.view.isDefault || isPerScope)
    .map((row) => <KindRowLine key={row.kind} row={row} {...shared} />);
}
