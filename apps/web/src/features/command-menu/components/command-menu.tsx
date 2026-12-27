import "~/features/command-menu/components/command-menu.css";
import type { ArchivedList, Task } from "@repo/sdk";
import type { QueryClient } from "@tanstack/react-query";
import type { RegisteredRouter } from "@tanstack/react-router";
import { Link2 } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { useDocLinkTarget } from "~/api/doc-link.queries";
import { useTaskRuns } from "~/api/flow.queries";
import { useCachedOpenIn } from "~/api/open-in.queries";
import { useServer } from "~/api/server.queries";
import { useCachedTasksIn } from "~/api/task-list.queries";
import { useToolGroups } from "~/api/tool.queries";
import { useKeymap } from "~/components/app-shell/keymap-provider";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandList,
} from "~/components/ui/command";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { CommandEmpty } from "~/features/command-menu/components/command-empty";
import { CommandRow } from "~/features/command-menu/components/command-row";
import { warmKeyGlyphs } from "~/features/command-menu/components/warm-key-glyphs";
import {
  keepMenuPrepared as keepRowsPrepared,
  type MenuGroup,
  menuGroups,
  preparedWithin,
  prepareWhenIdle,
} from "~/features/command-menu/lib/commands";
import { linkGroup } from "~/features/command-menu/lib/link-source";
import type {
  MenuEffects,
  MenuItem,
  RunOutcome,
  ShownDocument,
} from "~/features/command-menu/lib/sources";
import type { SpaceChoices } from "~/features/command-menu/lib/switch-source";
import { useChosenRepo } from "~/hooks/use-chosen-repo";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownSpace, useShowSpace } from "~/hooks/use-current-organisation";
import { useDocumentCopy } from "~/hooks/use-document-copy";
import { type FlowEntries, useFlowEntries } from "~/hooks/use-flow-entries";
import { useRunRowAction } from "~/hooks/use-row-actions";
import { trackCommand } from "~/lib/activity";
import { type DocLink, type DocLinkTarget, parseDocUrl } from "~/lib/doc-link";
import { chooseShortcut } from "~/lib/host";
import { readsInsights } from "~/lib/insights-access";
import { describeMenu } from "~/lib/open-in-menu";
import { type Place, recentPlaces } from "~/lib/recent-places";
import {
  NO_UNREAD_COMMENTS,
  type RowContext,
  rowContextOf,
} from "~/lib/row-actions";
import { whenIdle } from "~/lib/when-idle";

export type DocumentOnScreen = {
  taskId: string;
  path: string;
  ofMember: boolean;
};

type CommandMenuProps = {
  open: boolean;
  opener: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
  router: RegisteredRouter;
  onScreen: Place | null;
  documentOnScreen: DocumentOnScreen | null;
  archived: ArchivedList | null;
  onSearch: () => void;
  onFieldFocus: () => void;
};

type CommandMenuBodyProps = {
  onScreen: Place | null;
  flow: FlowEntries;
  shownDocument: ShownDocument | null;
  rowContext: RowContext;
  archived: ArchivedList | null;
  onSearch: () => void;
  onFieldFocus: () => void;
  onChoose: (item: MenuItem) => void;
};

const NO_GROUPS: readonly MenuGroup[] = [];

const KEYSTROKE_INDEXING_MS = 4;

const PLACEHOLDER = "Go to a task, a session, a document, or run a command…";

export function keepMenuPrepared(queryClient: QueryClient): () => void {
  const stopPreparingRows = keepRowsPrepared(queryClient);
  const cancelWarmUp = whenIdle(warmKeyGlyphs);
  return () => {
    stopPreparingRows();
    cancelWarmUp();
  };
}

function useSpaceChoices(): SpaceChoices {
  const { current } = useShownSpace();
  const { connection } = useCurrentConnection();
  const connections = useServer().data?.connections ?? [];
  return {
    organisations: connections.map(({ orgId, organisation }) => ({
      orgId,
      name: organisation.name,
    })),
    current,
    insightsOf:
      connection !== null && readsInsights(connection)
        ? connection.organisation.name
        : null,
  };
}

function nameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function useShownDocument({
  taskId,
  path,
  ofMember,
}: DocumentOnScreen): ShownDocument {
  const choices = useDocumentCopy({
    taskId,
    path,
    ofMember,
    shown: true,
    contents: null,
    lines: null,
  });
  return { name: nameOf(path), choices };
}

function BodyOnDocument({
  document,
  ...body
}: Omit<CommandMenuBodyProps, "shownDocument"> & {
  document: DocumentOnScreen;
}) {
  const shownDocument = useShownDocument(document);
  return <CommandMenuBody {...body} shownDocument={shownDocument} />;
}

export function CommandMenu({
  open,
  opener,
  onOpenChange,
  router,
  onScreen,
  documentOnScreen,
  archived,
  onSearch,
  onFieldFocus,
}: CommandMenuProps) {
  const chosen = useRef<Promise<RunOutcome> | null>(null);
  const onceClosed = useRef<(() => void) | null>(null);
  const agentLaunchBlock = useAgentLaunchBlock();
  const openIn = useCachedOpenIn().data;
  const rowContext = rowContextOf(
    {
      surface: "command-menu",
      shownSessionId: onScreen?.sessionId ?? null,
      openIn: openIn === undefined ? null : describeMenu(openIn.items),
      unreadCommentsOf: NO_UNREAD_COMMENTS,
    },
    agentLaunchBlock,
  );
  const go: MenuEffects["go"] = async (destination) => {
    const before = router.state.location.href;
    await router.navigate(destination);
    return router.state.location.href === before ? "stayed" : "navigated";
  };
  const showSpace = useShowSpace();
  const switchTo: MenuEffects["switchTo"] = (space) => {
    showSpace(space);
    return go({ to: "/" });
  };
  const fireOnceClosed: MenuEffects["fireShortcut"] = (id) => {
    onceClosed.current = () => {
      chooseShortcut(id);
    };
    return Promise.resolve("stayed");
  };
  const runs = useTaskRuns(onScreen === null ? [] : [onScreen.taskId]);
  const flow = useFlowEntries(
    onScreen === null ? null : { taskId: onScreen.taskId, sessionId: null },
    runs,
  );
  const runRowAction = useRunRowAction({
    context: rowContext,
    onRename: (target) =>
      go({
        to: "/tasks/$taskId",
        params: { taskId: target.task.id },
        search: { rename: true },
      }),
  });

  const body = {
    onScreen,
    flow,
    rowContext,
    archived,
    onSearch,
    onFieldFocus,
    onChoose: (item: MenuItem) => {
      trackCommand(item.id);
      chosen.current = item.run({
        go,
        runRowAction,
        fireShortcut: fireOnceClosed,
        switchTo,
        opener,
      });
      onOpenChange(false);
    },
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={opener}
      onCloseAutoFocus={(event) => {
        const stayed = chosen.current;
        if (stayed === null) {
          return;
        }
        chosen.current = null;
        event.preventDefault();
        void stayed.then((ran) => {
          if (ran === "stayed" && opener?.isConnected === true) {
            opener.focus();
          }
          onceClosed.current?.();
          onceClosed.current = null;
        });
      }}
    >
      {documentOnScreen === null ? (
        <CommandMenuBody {...body} shownDocument={null} />
      ) : (
        <BodyOnDocument {...body} document={documentOnScreen} />
      )}
    </CommandDialog>
  );
}

function MenuGroups({
  groups,
  onChoose,
}: {
  groups: readonly MenuGroup[];
  onChoose: (item: MenuItem) => void;
}) {
  return groups.map(({ key, heading, items }) => (
    <CommandGroup key={key} heading={heading}>
      {items.map((item) => (
        <CommandRow
          key={item.id}
          item={item}
          onSelect={() => {
            onChoose(item);
          }}
        />
      ))}
    </CommandGroup>
  ));
}

function firstChoice(groups: readonly MenuGroup[]): MenuItem | null {
  for (const { items } of groups) {
    const choice = items.find((item) => !item.disabled);
    if (choice !== undefined) {
      return choice;
    }
  }
  return null;
}

function LinkResults({
  link,
  target,
  onChoose,
}: {
  link: DocLink;
  target: DocLinkTarget;
  onChoose: (item: MenuItem) => void;
}) {
  const group = linkGroup(link, target);
  return (
    <MenuGroups
      groups={group.items.length > 0 ? [group] : NO_GROUPS}
      onChoose={onChoose}
    />
  );
}

function CommandMenuBody({
  onScreen,
  flow,
  shownDocument,
  rowContext,
  archived,
  onSearch,
  onFieldFocus,
  onChoose,
}: CommandMenuBodyProps) {
  const [query, setQuery] = useState("");
  const [recent] = useState(recentPlaces);
  const [prepared, setPrepared] = useState<{
    tasks: readonly Task[];
    archived: ArchivedList | null;
  } | null>(null);
  const searchable = prepared?.archived ?? null;
  const spaces = useSpaceChoices();
  const keymap = useKeymap();
  const tasks = useCachedTasksIn(spaces.current);
  const { flows } = useChosenRepo();
  const { groups: tools } = useToolGroups();
  const listed = useDeferredValue(true, false);
  const pasted = parseDocUrl(query);
  const target = useDocLinkTarget(pasted);
  const link = target === null ? null : pasted;
  const indexed =
    query.trim() === "" ||
    prepared?.tasks === tasks ||
    preparedWithin({ tasks, archived: searchable }, KEYSTROKE_INDEXING_MS);
  const context = {
    tasks,
    onScreen,
    recent,
    rowContext,
    shownDocument,
    spaces,
    flow,
    flows: flows.flows,
    tools,
    keymap,
  };
  const shown = listed && link === null && indexed;
  const groups = shown
    ? menuGroups(query, { ...context, archived: searchable })
    : NO_GROUPS;

  useEffect(
    () =>
      prepareWhenIdle({ tasks, archived }, () => {
        setPrepared({ tasks, archived });
      }),
    [tasks, archived],
  );

  return (
    <>
      <CommandInput
        value={query}
        onValueChange={(typed) => {
          setQuery(typed);
          if (typed.trim() !== "") {
            onSearch();
          }
        }}
        onFocus={onFieldFocus}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.nativeEvent.isComposing ||
            shown ||
            link !== null
          ) {
            return;
          }
          event.preventDefault();
          const best = firstChoice(menuGroups(query, { ...context, archived }));
          if (best !== null) {
            onChoose(best);
          }
        }}
        placeholder={PLACEHOLDER}
        spellCheck={false}
      />
      <CommandList className="mb-1 max-h-[min(528px,62vh)]">
        {link === null || target === null ? (
          <MenuGroups groups={groups} onChoose={onChoose} />
        ) : (
          <LinkResults link={link} target={target} onChoose={onChoose} />
        )}
        {listed && indexed && link === null && groups.length === 0 && (
          <CommandEmpty query={query.trim()} />
        )}
      </CommandList>
      <div className="-mx-1 -mb-1 flex h-9 items-center gap-4 border-t bg-muted/40 px-3.5 text-detail-muted">
        {link === null ? (
          <>
            <span className="flex items-center gap-1.5">
              <KbdGroup>
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
              </KbdGroup>
              Navigate
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd>
              Open
            </span>
          </>
        ) : (
          <span className="flex items-center gap-1.5">
            <Link2 className="size-3.5" />
            A pasted Verdikt link opens its document
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          <Kbd>esc</Kbd>
          Close
        </span>
      </div>
    </>
  );
}
