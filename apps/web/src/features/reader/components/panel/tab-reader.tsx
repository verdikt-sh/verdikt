import type { FileContent } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";

import { useCommentThreads, useUnreadThreadIds } from "~/api/comment.queries";
import {
  CommentSurfaceProvider,
  type DocumentOwner,
} from "~/components/app-shell/comment-surface";
import { FindBar } from "~/components/find-bar";
import { useFileContent } from "~/features/reader/api/file.queries";
import { CodeReader } from "~/features/reader/components/code-reader";
import { FindButton } from "~/features/reader/components/find/find-button";
import { FindProvider } from "~/features/reader/components/find/find-context";
import { AddToDocumentsButton } from "~/features/reader/components/header/add-to-documents-button";
import { CopyButton } from "~/features/reader/components/header/copy-button";
import { DocumentMenu } from "~/features/reader/components/header/document-menu";
import { MemberChip } from "~/features/reader/components/header/member-chip";
import { PathButton } from "~/features/reader/components/header/path-button";
import {
  type DocumentListing,
  ReaderHeader,
  type ShownKind,
} from "~/features/reader/components/header/reader-header";
import { HtmlReader } from "~/features/reader/components/html-reader";
import { MarkdownReader } from "~/features/reader/components/markdown-reader";
import { CommentBubble } from "~/features/reader/components/panel/comment-bubble";
import { useCommentsSlot } from "~/features/reader/components/panel/comments-slot";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import { HeaderComments } from "~/features/reader/components/panel/header-comments";

import "~/features/reader/components/find/find.css";
import { useFindBar } from "~/features/reader/hooks/use-find-bar";
import { useOpenFile } from "~/features/reader/hooks/use-open-file";
import type { PanelActions } from "~/features/reader/hooks/use-panel-actions";
import type { ShownPlace } from "~/features/reader/hooks/use-panel-state";
import { useReaderCopy } from "~/features/reader/hooks/use-reader-copy";
import { useSelectionBubble } from "~/features/reader/hooks/use-selection-bubble";
import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import {
  documentKindOf,
  fileName,
  iconKindOf,
  shownPathOf,
} from "~/features/reader/lib/file-path";
import { languageOf } from "~/features/reader/lib/highlight/languages";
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
import { documentFrameUrl } from "~/lib/host";
import { MESSAGES } from "~/lib/messages";
import { readerKeyOf } from "~/lib/task-panels";
import { terminalHasFocus } from "~/lib/terminal-focus";

type TabReaderProps = {
  taskId: string;
  path: string;
  source: ReaderSource;
  listing: DocumentListing | null;
  onAddDocument?: ((path: string) => void) | undefined;
  onDelete?: ((opener: HTMLElement | null) => void) | undefined;
  shown: boolean;
  focusOnShow: boolean;
  place: ShownPlace;
  links: ReaderLinks;
  actions: PanelActions;
};

type Readable = FileContent & {
  kind: ShownKind;
  content: string;
  fingerprint: string;
};

type BodyProps = {
  document: ReaderDocument;
  kind: ShownKind;
  shown: boolean;
  place: ShownPlace;
  links: ReaderLinks;
  onAnchorChange: (anchor: string | null) => void;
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

function contentsOf(file: FileContent | null | undefined) {
  return file === null || file === undefined || !isReadable(file)
    ? null
    : { text: file.content, markdown: file.kind === "markdown" };
}

function isReadable(file: FileContent): file is Readable {
  return (
    file.kind !== "other" &&
    !file.tooLarge &&
    file.content !== null &&
    file.fingerprint !== null
  );
}

function ReaderBody({
  document,
  kind,
  place,
  links,
  shown,
  comments,
  onAnchorChange,
}: BodyProps & { comments: ReaderComments | undefined }) {
  switch (kind) {
    case "markdown": {
      return (
        <MarkdownReader
          document={document}
          view={place.view}
          lines={place.lines}
          initialAnchor={place.at}
          onAnchorChange={onAnchorChange}
          links={links}
          comments={comments}
        />
      );
    }
    case "html": {
      return place.view === "rendered" && documentFrameUrl !== null ? (
        <HtmlReader
          title={document.name}
          tabKey={document.id}
          html={document.text}
          fingerprint={document.fingerprint}
          shown={shown}
        />
      ) : (
        <CodeReader document={document} language="html" lines={place.lines} />
      );
    }
    case "text": {
      return (
        <CodeReader
          document={document}
          language={languageOf(document.name)}
          lines={place.lines}
        />
      );
    }
  }
}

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

function NotLoaded({
  error,
  source,
  name,
}: {
  error: Error | null;
  source: ReaderSource;
  name: string;
}) {
  if (error === null) return <div className="min-h-0 flex-1" />;
  if (
    source.kind === "member" &&
    exceptionCodeOf(error) === "TEAM.DOCUMENT_UNAVAILABLE"
  ) {
    return (
      <FileNotShown name={name} why="READER.MEMBER_DOCUMENT_UNAVAILABLE" />
    );
  }
  return (
    <p className="px-4 py-3 text-row-muted">
      {MESSAGES["FILES.NOT_LOADED"].text}
    </p>
  );
}

function useMissingAtFirstRead(
  file: { data: FileContent | null | undefined; isFetching: boolean },
  leaveOut: () => void,
): boolean {
  const [readOnce, setReadOnce] = useState(false);
  const read = file.data !== undefined && file.data !== null;
  if (!readOnce && read && !file.isFetching) setReadOnce(true);
  const missing = file.data === null && !readOnce;
  const left = useEffectEvent(leaveOut);
  useEffect(() => {
    if (missing) left();
  }, [missing]);
  return missing;
}

export function TabReader({
  taskId,
  path,
  source,
  listing,
  onAddDocument,
  onDelete,
  shown,
  focusOnShow,
  place,
  links,
  actions,
}: TabReaderProps) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const file = useFileContent({ taskId, path }, source);
  const missing = useMissingAtFirstRead(file, () => {
    actions.close(path);
  });
  useEffect(() => {
    if (!focusOnShow) return;
    root
      ?.querySelector<HTMLElement>('[role="document"]')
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
  const closeFind = () => {
    bar.close();
    root
      ?.querySelector<HTMLElement>('[role="document"]')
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
  const name = fileName(path);
  if (file.data === undefined) {
    return <NotLoaded error={file.error} source={source} name={name} />;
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
            actions.close(path);
          },
        }}
      />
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
          addToDocuments={
            listing !== "worktree" ||
            documentKindOf(path) === null ||
            onAddDocument === undefined ? null : (
              <AddToDocumentsButton
                onAdd={() => {
                  onAddDocument(path);
                }}
              />
            )
          }
          more={
            onDelete === undefined ? null : <DocumentMenu onDelete={onDelete} />
          }
          copy={copy.contents && <CopyButton control={copy.contents} />}
          link={copy.link && <CopyButton control={copy.link} />}
          age={formatAge(
            new Date(read.modifiedAt),
            new Date(file.dataUpdatedAt),
          )}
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
