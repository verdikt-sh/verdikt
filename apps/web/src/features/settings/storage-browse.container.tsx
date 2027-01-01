import type { StoredItem } from "@repo/sdk";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { useStorageChoices } from "~/api/server-storage.queries";
import { Page } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { useChangeItems } from "~/features/settings/api/device-storage.mutations";
import {
  useStorageOverview,
  useStoredItems,
} from "~/features/settings/api/device-storage.queries";
import { ListState } from "~/features/settings/components/list-state";
import { BrowseHeader } from "~/features/settings/components/storage/browse-header";
import { BrowseTools } from "~/features/settings/components/storage/browse-tools";
import {
  SelectionBar,
  type SelectionParts,
} from "~/features/settings/components/storage/selection-bar";
import {
  RemoveItemsDialog,
  StopKeepingDialog,
} from "~/features/settings/components/storage/storage-dialogs";
import { StoredTable } from "~/features/settings/components/storage/stored-table";
import { useReadFailure } from "~/features/settings/hooks/use-read-failure";
import { useScopeName } from "~/features/settings/hooks/use-scope-name";
import { kindNamed, kindsNamed } from "~/features/settings/lib/device-kinds";
import { daysLeftOnServer } from "~/features/settings/lib/server-keeps";
import {
  bytesOf,
  ITEMS,
  whereText,
} from "~/features/settings/lib/stored-item-words";
import { rowsOf, type StoredGroup } from "~/features/settings/lib/stored-pages";
import { widerPins } from "~/features/settings/lib/stored-pins";
import {
  ALL_PICKED,
  allPickedState,
  isPicked,
  isPickable,
  NOTHING_PICKED,
  pickedItems,
  type StoredSelection,
  withPicked,
} from "~/features/settings/lib/stored-selection";
import { whenSaved } from "~/features/settings/lib/when-saved";
import { useNow } from "~/hooks/use-now";
import { useSettled } from "~/hooks/use-settled";
import { useStorageMeasure } from "~/hooks/use-storage-measure";
import { notifyNotBack } from "~/lib/brought-back";
import type { StoredItemsAsked } from "~/lib/device-storage-queries";
import { formatCounted, formatNames, formatStoredBytes } from "~/lib/format";
import { MESSAGES, messageOf } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";
import {
  type BrowseGrouping,
  type BrowseSearch,
  DEFAULT_SCOPE,
} from "~/lib/storage-search";

const PAGE_SIZE = 500;

const NO_GROUP: Record<BrowseGrouping, string> = {
  kind: "Other",
  task: "No task",
  person: "You",
  repository: "No repository",
  organisation: `This ${THIS_DEVICE.noun}`,
};

type Selected = { of: string; selection: StoredSelection };

type Chosen = { items: readonly StoredItem[]; opener: HTMLElement };

function askedBy({
  scope,
  q,
  where,
  group,
  sort,
  kind,
}: BrowseSearch): StoredItemsAsked {
  return {
    kinds: kind === null ? [] : [kind],
    scope,
    where: where === "all" ? null : where,
    search: q,
    searchKinds: kindsNamed(q),
    sort,
    groupBy: group,
    limit: PAGE_SIZE,
  };
}

function useSelection(search: BrowseSearch) {
  const of = [search.scope, search.where, search.kind, search.q].join("\n");
  const [selected, setSelected] = useState<Selected>({
    of,
    selection: search.select === "all" ? ALL_PICKED : NOTHING_PICKED,
  });
  return {
    selection: selected.of === of ? selected.selection : NOTHING_PICKED,
    select: (selection: StoredSelection): void => {
      setSelected({ of, selection });
    },
  };
}

function useMoveItems(asked: StoredItemsAsked) {
  const change = useChangeItems(asked, {
    onError: (error) => {
      notifyFailure(error, "UNEXPECTED");
    },
  });
  return {
    keep: (items: readonly StoredItem[]): void => {
      change.mutate({ items, by: "keep" });
    },
    stopKeeping: (items: readonly StoredItem[]): void => {
      change.mutate({ items, by: "stop-keeping" });
    },
    remove: (items: readonly StoredItem[]): void => {
      void whenSaved(change.mutateAsync({ items, by: "remove" }), (freed) => {
        const values = {
          size: formatStoredBytes(freed.bytes),
          device: THIS_DEVICE.device,
        };
        const left = items.length - freed.count;
        if (left <= 0) {
          notify("DEVICE_STORAGE.REMOVED", values);
          return;
        }
        notify("DEVICE_STORAGE.REMOVED_SOME", {
          ...values,
          items: formatCounted(left, ITEMS),
        });
      });
    },
    bringBack: (items: readonly StoredItem[]): void => {
      void whenSaved(
        change.mutateAsync({ items, by: "bring-back" }),
        (back) => {
          notifyNotBack(back);
          if (back.count === 0) {
            return;
          }
          notify("DEVICE_STORAGE.BROUGHT_BACK", {
            items: formatCounted(back.count, ITEMS),
            device: THIS_DEVICE.device,
          });
        },
      );
    },
  };
}

function useStoredList(asked: StoredItemsAsked, readsAll: boolean) {
  const read = useStoredItems(asked);
  const failure = useReadFailure(read);
  const { data, hasNextPage, isFetching, isFetchNextPageError } = read;
  const { fetchNextPage, refetch } = read;
  const goesOn =
    readsAll && hasNextPage && !isFetching && !isFetchNextPageError;
  const readsAfter = goesOn ? (data?.pages.length ?? 0) : null;
  useEffect(() => {
    if (readsAfter !== null) {
      void fetchNextPage();
    }
  }, [readsAfter, fetchNextPage]);
  const pages = data?.pages ?? [];
  return {
    pages,
    items: pages.flatMap((page) => page.items),
    total: pages[0]?.total ?? { bytes: 0, count: 0 },
    unread: [...new Set(pages.flatMap((page) => page.unread))],
    isRead: data !== undefined,
    isOfBefore: read.isPlaceholderData,
    failure,
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    readMore: () => {
      if (hasNextPage && !isFetching) {
        void fetchNextPage();
      }
    },
    readAgain: () => {
      void refetch();
    },
  };
}

function ListNotRead({
  failure,
  isRetrying,
  onRetry,
}: {
  failure: Error | null;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return failure === null ? (
    <div className="flex h-60">
      <LoadingIndicator />
    </div>
  ) : (
    <ListState
      text={MESSAGES["DEVICE_STORAGE.ITEMS_NOT_LOADED"].text}
      failed
      retrying={isRetrying}
      onRetry={onRetry}
    />
  );
}

function isAllOfServer({ where, scope, kind, q }: BrowseSearch): boolean {
  return (
    where === "server" && scope === DEFAULT_SCOPE && kind === null && q === ""
  );
}

export function StorageBrowseContainer() {
  useStorageMeasure();
  const search = useSearch({ from: "/settings/storage_/browse" });
  const navigate = useNavigate({ from: "/settings/storage/browse" });
  const now = useNow().getTime();
  const nameOf = useScopeName();
  const kinds = useStorageOverview().data?.kinds;
  const choices = useStorageChoices().data;
  const filterField = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState(search.q);
  const [removing, setRemoving] = useState<Chosen | null>(null);
  const [unpinning, setUnpinning] = useState<Chosen | null>(null);
  const { selection, select } = useSelection(search);
  const settledFilter = useSettled(search.q);
  const asked = askedBy({ ...search, q: settledFilter });
  const list = useStoredList(asked, selection.mode === "all-but");
  const change = useMoveItems(asked);

  const { items, pages, total, unread } = list;
  const unremovable = new Set(
    kinds?.flatMap(({ kind, canRemove }) => (canRemove ? [] : [kind])),
  );
  const canPick = (item: StoredItem): boolean => isPickable(item, unremovable);
  const fixed = items.filter((item) => !canPick(item));
  const listed = {
    items: items.filter(canPick),
    total: total.count - fixed.length,
    hasMore: list.hasNextPage,
  };
  const picked = pickedItems(selection, listed);
  const isOfBefore = list.isOfBefore || settledFilter !== search.q;
  const isPartial = selection.mode === "all-but" && list.hasNextPage;
  const count = isPartial ? listed.total - selection.left.size : picked.length;
  const local = picked.filter(({ where }) => where !== "server");
  const parts: SelectionParts = {
    local,
    removable: local.filter(
      ({ kind, isKept, isHeldOpen }) =>
        !isKept && !isHeldOpen && !unremovable.has(kind),
    ),
    remote: picked.filter(({ where }) => where === "server"),
  };

  const show = (changed: Partial<BrowseSearch>): void => {
    void navigate({
      search: (current) => ({ ...current, ...changed, select: "none" }),
      replace: true,
      resetScroll: false,
    });
  };

  const focusFilter = (): void => {
    filterField.current?.focus({ preventScroll: true });
  };

  const clearSelection = (): void => {
    focusFilter();
    select(NOTHING_PICKED);
  };

  const remove = (gone: readonly StoredItem[]): void => {
    clearSelection();
    change.remove(gone);
  };

  const nameOfGroup = ({ key, name }: StoredGroup): string => {
    if (key === "") {
      return NO_GROUP[search.group];
    }
    if (search.group === "kind") {
      return kindNamed(key);
    }
    if (search.group === "person") {
      return name ?? "A teammate";
    }
    return search.group === "organisation"
      ? nameOf(key)
      : (name ?? NO_GROUP[search.group]);
  };

  const whereOf = (item: StoredItem): string => {
    const scope = choices?.scopes.find(
      (settings) => settings.scope === item.organisationId,
    );
    return whereText(
      item,
      daysLeftOnServer(item, { keeps: scope?.serverKeeps ?? null, now }),
    );
  };

  return (
    <Page width="settings">
      <BrowseHeader
        search={search}
        nameOf={nameOf}
        size={
          list.isRead
            ? `${formatCounted(total.count, ITEMS)}, ${formatStoredBytes(total.bytes)}`
            : null
        }
      />
      <BrowseTools
        filterRef={filterField}
        filter={filter}
        where={search.where}
        group={search.group}
        onFilter={(q) => {
          setFilter(q);
          show({ q });
        }}
        onWhere={(where) => {
          show({ where });
        }}
        onGroup={(group) => {
          show({ group });
        }}
      />
      {list.isRead ? null : (
        <ListNotRead
          failure={list.failure}
          isRetrying={list.isFetching}
          onRetry={list.readAgain}
        />
      )}
      {list.isRead && items.length === 0 ? (
        <p role="status" className="py-8 text-center text-intro-muted">
          {isAllOfServer(search)
            ? "Nothing is only on the server."
            : "Nothing matches."}
        </p>
      ) : null}
      {items.length > 0 ? (
        <StoredTable
          rows={rowsOf({ pages, hasMore: list.hasNextPage })}
          total={total.count}
          group={search.group}
          sort={search.sort}
          now={now}
          allPicked={allPickedState(selection, listed)}
          hasFailed={list.isFetchNextPageError}
          isOfBefore={isOfBefore}
          canPick={canPick}
          isPicked={(item) => canPick(item) && isPicked(selection, item)}
          nameOfGroup={nameOfGroup}
          whereOf={whereOf}
          onSort={(sort) => {
            show({ sort });
          }}
          onPickAll={(all) => {
            if (!isOfBefore) {
              select(all ? ALL_PICKED : NOTHING_PICKED);
            }
          }}
          onPick={(changed, on) => {
            if (!isOfBefore) {
              select(withPicked(selection, { items: changed, picked: on }));
            }
          }}
          onMore={list.readMore}
        />
      ) : null}
      {unread.length === 0 ? null : (
        <p role="status" className="pt-3 text-note-muted">
          {
            messageOf("DEVICE_STORAGE.KINDS_NOT_READ", {
              kinds: formatNames(unread.map(kindNamed)),
            }).text
          }
        </p>
      )}
      <p className="py-3 text-note-muted">
        Agents and scripts read the same list with{" "}
        <span className="font-mono">verdikt storage list</span>.
      </p>
      {count > 0 ? (
        <SelectionBar
          count={count}
          bytes={
            isPartial
              ? total.bytes - bytesOf([...fixed, ...selection.left.values()])
              : bytesOf(picked)
          }
          parts={isPartial || isOfBefore ? null : parts}
          hasFailed={list.isFetchNextPageError}
          onRetry={list.readMore}
          onBringBack={() => {
            clearSelection();
            change.bringBack(parts.remote);
          }}
          onKeep={() => {
            change.keep(local.filter((item) => !item.isKept));
          }}
          onStopKeeping={(opener) => {
            if (widerPins(local).length > 0) {
              setUnpinning({ items: local, opener });
            } else {
              change.stopKeeping(local);
            }
          }}
          onRemove={(opener) => {
            setRemoving({ items: parts.removable, opener });
          }}
          onClear={clearSelection}
        />
      ) : null}
      {unpinning === null ? null : (
        <StopKeepingDialog
          wider={widerPins(unpinning.items)}
          opener={unpinning.opener}
          onClose={() => {
            setUnpinning(null);
          }}
          onConfirm={() => {
            change.stopKeeping(unpinning.items);
          }}
        />
      )}
      {removing === null ? null : (
        <RemoveItemsDialog
          items={removing.items}
          opener={removing.opener}
          onRemoved={focusFilter}
          onClose={() => {
            setRemoving(null);
          }}
          onConfirm={() => {
            remove(removing.items);
          }}
        />
      )}
    </Page>
  );
}
