import type { OpenInItem } from "@repo/sdk";
import { Plus } from "lucide-react";
import { type RefObject, useEffect, useRef } from "react";

import { useKeymap } from "~/components/app-shell/keymap-provider";
import { PageHeader, PageSection } from "~/components/app-shell/page";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { OpenInForm } from "~/features/settings/components/open-in-form";
import { OpenInRow } from "~/features/settings/components/open-in-row";
import { useReorder } from "~/features/settings/hooks/use-reorder";
import type { CommandDraft } from "~/features/settings/lib/open-in-list";
import { describeMenu } from "~/lib/open-in-menu";
import { shortcutKeys } from "~/lib/shortcut-keys";

export type OpenInFormTarget = { kind: "new" } | { kind: "edit"; id: string };

export type RestoredCommand = { id: string };

type OpenInListProps = {
  items: OpenInItem[];
  detected: boolean;
  platform: string | null;
  form: OpenInFormTarget | null;
  restored?: RestoredCommand | null;
  onReorder: (items: OpenInItem[]) => void;
  onToggleHidden: (id: string) => void;
  onRemove: (id: string) => void;
  onOpenForm: (target: OpenInFormTarget) => void;
  onCloseForm: () => void;
  onSubmitForm: (draft: CommandDraft) => void;
};

function handleOf(list: HTMLElement | null, id: string): HTMLElement | null {
  return (
    list?.querySelector<HTMLElement>(
      `[data-reorder-handle="${CSS.escape(id)}"]`,
    ) ?? null
  );
}

function useFocusReturn(form: OpenInFormTarget | null) {
  const listRef = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const previous = useRef(form);
  useEffect(() => {
    const closed = previous.current;
    previous.current = form;
    if (form !== null || closed === null) {
      return;
    }
    const opener =
      closed.kind === "edit"
        ? (listRef.current?.querySelector<HTMLElement>(
            `[data-edit-for="${CSS.escape(closed.id)}"]`,
          ) ?? null)
        : null;
    (opener ?? addRef.current)?.focus();
  }, [form]);
  return { listRef, addRef };
}

function useFocusOnRestore(
  listRef: RefObject<HTMLUListElement | null>,
  {
    restored,
    items,
  }: { restored: RestoredCommand | null; items: OpenInItem[] },
) {
  const focused = useRef<RestoredCommand | null>(null);
  const shown =
    restored !== null && items.some((item) => item.id === restored.id);
  useEffect(() => {
    if (!shown || restored === null || focused.current === restored) {
      return;
    }
    focused.current = restored;
    handleOf(listRef.current, restored.id)?.focus();
  }, [listRef, restored, shown]);
}

export function OpenInList({
  items,
  detected,
  platform,
  form,
  restored = null,
  onReorder,
  onToggleHidden,
  onRemove,
  onOpenForm,
  onCloseForm,
  onSubmitForm,
}: OpenInListProps) {
  const { listRef, addRef } = useFocusReturn(form);
  const reorder = useReorder({ items, listRef, onReorder });
  const menu = describeMenu(reorder.items);
  const keymap = useKeymap(platform);
  const answersAShortcut = shortcutKeys("open-in-editor", keymap).length > 0;
  useFocusOnRestore(listRef, { restored, items: reorder.items });

  const remove = (id: string): void => {
    const at = reorder.items.findIndex((item) => item.id === id);
    const neighbour = reorder.items[at + 1] ?? reorder.items[at - 1];
    const next =
      neighbour === undefined
        ? addRef.current
        : handleOf(listRef.current, neighbour.id);
    next?.focus();
    onRemove(id);
  };

  return (
    <>
      <PageHeader
        title="Open in"
        description={`Verdikt is for reading. A file it cannot show opens in the first editor of the list below: ${menu.defaultEditorName}.`}
      />
      <PageSection
        title="Apps and commands"
        titleRole="heading"
        description={
          <>
            The menu follows this order.
            {answersAShortcut && (
              <>
                {" "}
                The first one answers
                <ShortcutHint
                  id="open-in-editor"
                  platform={platform}
                  className="mx-0.5 align-[-2px]"
                />
                .
              </>
            )}
          </>
        }
      >
        <Card size="list">
          <ul ref={listRef} aria-label="Open in" className="divide-y">
            {reorder.items.map((item) =>
              form?.kind === "edit" &&
              form.id === item.id &&
              item.kind === "command" ? (
                <li key={item.id} data-reorder-row="">
                  <OpenInForm
                    command={{ name: item.name, command: item.command }}
                    onSubmit={onSubmitForm}
                    onCancel={onCloseForm}
                  />
                </li>
              ) : (
                <OpenInRow
                  key={item.id}
                  item={item}
                  shortcut={
                    menu.editorShortcutId === item.id
                      ? "open-in-editor"
                      : menu.finderShortcutId === item.id
                        ? "open-in-finder"
                        : null
                  }
                  isDefaultEditor={menu.defaultEditorId === item.id}
                  detected={detected}
                  platform={platform}
                  dragging={reorder.draggingId === item.id}
                  handle={reorder.handleProps(item.id)}
                  onToggleHidden={() => {
                    onToggleHidden(item.id);
                  }}
                  onEdit={() => {
                    onOpenForm({ kind: "edit", id: item.id });
                  }}
                  onRemove={() => {
                    remove(item.id);
                  }}
                />
              ),
            )}
            {form?.kind === "new" && (
              <li>
                <OpenInForm
                  command={null}
                  onSubmit={onSubmitForm}
                  onCancel={onCloseForm}
                />
              </li>
            )}
          </ul>
        </Card>
        {form?.kind !== "new" && (
          <Button
            ref={addRef}
            variant="outline"
            size="list-action"
            className="mt-2"
            onClick={() => {
              onOpenForm({ kind: "new" });
            }}
          >
            <Plus aria-hidden="true" />
            Add a custom command
          </Button>
        )}
      </PageSection>
    </>
  );
}
