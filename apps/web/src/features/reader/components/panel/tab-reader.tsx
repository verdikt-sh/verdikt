import type { DocumentKind } from "@repo/sdk";
import { useEffect, useLayoutEffect, useState } from "react";

import { useCommentThreads, useUnreadThreadIds } from "~/api/comment.queries";
import { useCachedDocumentKind } from "~/api/document.queries";
import { useMemberDocumentKind } from "~/api/member-task.queries";
import {
  CommentSurfaceProvider,
  type DocumentOwner,
} from "~/components/app-shell/comment-surface";
import { useTabOpened } from "~/components/app-shell/tab-link";
import { FindBar } from "~/components/find-bar";
import { useFileContent } from "~/features/reader/api/file.queries";
import { FindButton } from "~/features/reader/components/find/find-button";
import { FindProvider } from "~/features/reader/components/find/find-context";
import { CopyButton } from "~/features/reader/components/header/copy-button";
import { DocumentMenu } from "~/features/reader/components/header/document-menu";
import { MemberChip } from "~/features/reader/components/header/member-chip";
import { PathButton } from "~/features/reader/components/header/path-button";
import {
  hasTwoViews,
  ReaderHeader,
} from "~/features/reader/components/header/reader-header";
import { VersionSelect } from "~/features/reader/components/header/version-select";
import { CommentBubble } from "~/features/reader/components/panel/comment-bubble";
import { useCommentsSlot } from "~/features/reader/components/panel/comments-slot";
import {
  DrawnDocument,
  drawnKindOf,
} from "~/features/reader/components/panel/drawn-document";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import { HeaderComments } from "~/features/reader/components/panel/header-comments";
import { NotSentBanner } from "~/features/reader/components/panel/not-sent-banner";
import { NotSharedBanner } from "~/features/reader/components/panel/not-shared-banner";
import {
  type BodyProps,
  contentsOf,
  isReadable,
  ReaderBody,
} from "~/features/reader/components/panel/reader-body";
import {
  NotLoaded,
  useMissingAtFirstRead,
} from "~/features/reader/components/panel/tab-reader-states";

import "~/features/reader/components/find/find.css";
import { useFindBar } from "~/features/reader/hooks/use-find-bar";
import { useMemberDocumentState } from "~/features/reader/hooks/use-member-document-state";
import { useOpenFile } from "~/features/reader/hooks/use-open-file";
import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import type { ShownPlace } from "~/features/reader/hooks/use-panel-state";
import { useReaderCopy } from "~/features/reader/hooks/use-reader-copy";
import { useSelectionBubble } from "~/features/reader/hooks/use-selection-bubble";
import { fileName, shownPathOf } from "~/features/reader/lib/file-path";
import type {
  ReaderDocument,
  ReaderLinks,
  ReaderSource,
} from "~/features/reader/lib/reader-document";
import { useCloseWithin } from "~/hooks/use-close";
import {
  useCommentDraft,
  useCommentViewActions,
  useRequestedThread,
  useSelectedThread,
  useSentThread,
} from "~/hooks/use-comment-view";
import { useShortcut } from "~/hooks/use-shortcut";
import { formatAge } from "~/lib/age";
import type { AnchoredThread } from "~/lib/comment-anchor";
import { outdatedThreads } from "~/lib/comment-threads";
import {
  hasSeveralVersions,
  type VersionedDocument,
} from "~/lib/document-versions";
import { iconKindOf } from "~/lib/icon-kind";
import { pathInTaskFolder } from "~/lib/task-folder";
import { readerKeyOf } from "~/lib/task-panels";
import { terminalHasFocus } from "~/lib/terminal-focus";

export type TabReaderActions = Pick<
  PanelActions,
  "leaveOut" | "switchView" | "followAnchor" | "setView" | "clearLines" | "swap"
>;

type TabReaderProps = {
  taskId: string;
  path: string;
  source: ReaderSource;
  document: VersionedDocument | null;
  onDelete?: ((opener: HTMLElement | null) => void) | undefined;
  shown: boolean;
  live: boolean;
  focusOnShow: boolean;
  place: ShownPlace;
  links: ReaderLinks;
  actions: TabReaderActions;
};

type CommentsMenu = { host: HTMLElement | null; close: () => void };

type CommentedBodyProps = {
  taskId: string;
  owner: DocumentOwner;
  path: string;
  slot: React.ReactNode;
  body: BodyProps;
  menu: CommentsMenu;
};

const READER_FOCUS = '[role="document"], [data-slot="drawn-document"]';

function CommentedBody({
  taskId,
  owner,
  path,
  slot,
  body,
  menu,
}: CommentedBodyProps) {
  const threads = useCommentThreads(taskId, path);
  const unread = useUnreadThreadIds(taskId, path);
  const key = body.document.id;
  const selected = useSelectedThread(key);
  const draft = useCommentDraft(key);
  const sent = useSentThread(key);
  const {
    select,
    reveal,
    recall,
    placed: confirmPlaced,
  } = useCommentViewActions();
  useLayoutEffect(() => {
    recall(key);
  }, [recall, key]);
  const requested = useRequestedThread(taskId, path);
  useEffect(() => {
    if (requested === null) return;
    reveal(
      { taskId, path, threadId: requested },
      { key, threadIds: threads.map(({ id }) => id) },
    );
  }, [requested, reveal, taskId, path, key, threads]);
  const bubble = useSelectionBubble();
  const [placed, setPlaced] = useState<ReadonlyMap<
    string,
    AnchoredThread | null
  > | null>(null);
  const [under, setUnder] = useState<HTMLElement | null>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const outdated =
    placed !== null && outdatedThreads({ threads, placed }).length > 0;
  return (
    <>
      <ReaderBody
        {...body}
        comments={{
          threads,
          selected,
          unread,
          draft,
          sent,
          onSelect: (threadId) => {
            select(key, threadId);
          },
          onAnchored: setPlaced,
          onPlaced: (threadId) => {
            confirmPlaced(key, threadId);
          },
          onCapture: bubble.onCapture,
          onHost: setUnder,
          outdated,
          onEnd: setEnd,
          selectedOutdated: selected !== null && placed?.get(selected) === null,
        }}
      />
      <CommentBubble
        taskId={taskId}
        path={path}
        docKey={key}
        bubble={bubble}
        hidden={!body.shown || draft !== null}
      />
      <CommentSurfaceProvider
        value={{
          taskId,
          owner,
          path,
          key,
          view: body.place.view,
          placed,
          under,
          end,
          menu: menu.host,
          closeMenu: menu.close,
        }}
      >
        {slot}
      </CommentSurfaceProvider>
    </>
  );
}

function useDocumentKindOf(
  { taskId, path }: { taskId: string; path: string },
  source: ReaderSource,
): DocumentKind | null {
  const taskKind = useCachedDocumentKind(
    source.kind === "task" ? taskId : null,
    path,
  );
  const memberKind = useMemberDocumentKind(
    source.kind === "member" ? taskId : null,
    path,
  );
  return taskKind ?? memberKind;
}

export function TabReader({
  taskId,
  path,
  source,
  document: versioned,
  onDelete,
  shown,
  live,
  focusOnShow,
  place,
  links,
  actions,
}: TabReaderProps) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const { isAway, canOpen } = useMemberDocumentState({ taskId, path }, source);
  const file = useFileContent({ taskId, path }, { source, canOpen });
  const missing = useMissingAtFirstRead(file, () => {
    actions.leaveOut(path);
  });
  useEffect(() => {
    if (!focusOnShow) return;
    root
      ?.querySelector<HTMLElement>(READER_FOCUS)
      ?.focus({ preventScroll: true });
  }, [focusOnShow, root]);
  const openFile = useOpenFile(taskId);
  const copy = useReaderCopy({
    taskId,
    path,
    ofMember: source.kind === "member",
    shown,
    contents: contentsOf(file.data),
    lines: place.lines,
  });
  const bar = useFindBar(shown);
  useShortcut("find", () => {
    if (shown && !terminalHasFocus()) bar.show();
  });
  const tabOpened = useTabOpened();
  useShortcut("switch-view", () => {
    if (!shown || !file.data || !isReadable(file.data)) return;
    if (!hasTwoViews(file.data.kind)) return;
    actions.switchView();
    tabOpened();
  });
  const closeFind = () => {
    bar.close();
    root
      ?.querySelector<HTMLElement>(READER_FOCUS)
      ?.focus({ preventScroll: true });
  };
  useCloseWithin(root, (event) => {
    if (!bar.open) return;
    event.preventDefault();
    closeFind();
  });
  const slot = useCommentsSlot();
  const [menuHost, setMenuHost] = useState<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const commenting =
    slot !== null && slot !== undefined && iconKindOf(path) === "markdown";
  const documentKind = useDocumentKindOf({ taskId, path }, source);
  const name = fileName(path);
  const versions = (
    <VersionSelect document={versioned} path={path} onSwap={actions.swap} />
  );
  const notOnServer =
    source.kind === "task" ? (
      <>
        <NotSharedBanner taskId={taskId} name={pathInTaskFolder(path)} />
        <NotSentBanner taskId={taskId} path={path} copyPath={copy.path} />
      </>
    ) : null;
  if (file.data === undefined) {
    return <NotLoaded error={file.error} isAway={isAway} name={name} />;
  }
  const read = file.data;
  if (missing) return <div className="min-h-0 flex-1" />;
  if (read === null) {
    return (
      <FileNotShown
        name={name}
        why="READER.NOT_IN_TASK"
        action={{
          label: "Close tab",
          onPress: () => {
            actions.leaveOut(path);
          },
        }}
      />
    );
  }
  const age = formatAge(
    new Date(read.modifiedAt),
    new Date(file.dataUpdatedAt),
  );
  const more =
    onDelete === undefined ? null : <DocumentMenu onDelete={onDelete} />;
  const drawn = drawnKindOf(documentKind, isReadable(read));
  if (drawn !== null) {
    return (
      <div ref={setRoot} className="flex min-h-0 flex-1 flex-col">
        <ReaderHeader
          path={<PathButton path={shownPathOf(path)} control={copy.path} />}
          kind="text"
          more={more}
          age={age}
          givesWay={hasSeveralVersions(versioned)}
          versions={versions}
          view={place.view}
          lines={null}
          onViewChange={actions.setView}
          onClearLines={actions.clearLines}
        />
        {notOnServer}
        <DrawnDocument
          taskId={taskId}
          path={path}
          name={name}
          tabKey={readerKeyOf({ taskId, path })}
          kind={drawn}
          read={read}
          member={source.kind === "member" ? { isAway, canOpen } : null}
        />
      </div>
    );
  }
  if (!isReadable(read)) {
    return (
      <FileNotShown
        name={name}
        why="READER.CANNOT_SHOW"
        action={
          source.kind === "task"
            ? {
                label: `Open in ${links.editorName}`,
                onPress: () => {
                  openFile({ path, target: "editor" });
                },
              }
            : undefined
        }
      />
    );
  }
  const document: ReaderDocument = {
    id: readerKeyOf({ taskId, path }),
    name,
    path,
    text: read.content,
    fingerprint: read.fingerprint,
  };
  const commented = commenting && read.kind === "markdown";
  const body: BodyProps = {
    document,
    kind: read.kind,
    place,
    links,
    shown,
    live,
    onAnchorChange: (anchor) => {
      if (shown) actions.followAnchor(anchor);
    },
  };
  return (
    <FindProvider value={bar.state}>
      <div ref={setRoot} className="flex min-h-0 flex-1 flex-col">
        <ReaderHeader
          path={<PathButton path={shownPathOf(path)} control={copy.path} />}
          kind={read.kind}
          more={more}
          copy={copy.contents && <CopyButton control={copy.contents} />}
          link={copy.link && <CopyButton control={copy.link} />}
          age={age}
          origin={
            source.kind === "member" ? (
              <MemberChip name={source.owner.name} />
            ) : undefined
          }
          view={place.view}
          lines={place.lines}
          onViewChange={actions.setView}
          onClearLines={actions.clearLines}
          find={<FindButton pressed={bar.open} onToggle={bar.toggle} />}
          givesWay={hasSeveralVersions(versioned)}
          versions={versions}
          comments={
            commented ? (
              <HeaderComments
                taskId={taskId}
                path={path}
                open={menuOpen}
                onOpenChange={setMenuOpen}
                onHost={setMenuHost}
              />
            ) : null
          }
        />
        {notOnServer}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {bar.open && (
            <FindBar
              query={bar.query}
              current={bar.result.current}
              total={bar.result.total}
              pending={bar.result.pending}
              focusToken={bar.focus}
              onQuery={bar.setQuery}
              onNext={bar.next}
              onPrevious={bar.previous}
              onClose={closeFind}
            />
          )}
          {commented ? (
            <CommentedBody
              taskId={taskId}
              owner={source.kind === "member" ? "member" : "me"}
              path={path}
              slot={slot}
              body={body}
              menu={{
                host: menuHost,
                close: () => {
                  setMenuOpen(false);
                },
              }}
            />
          ) : (
            <ReaderBody {...body} comments={undefined} />
          )}
        </div>
      </div>
    </FindProvider>
  );
}
