import { Info } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { CodeReader } from "~/features/reader/components/code-reader";
import { RenderedView } from "~/features/reader/components/markdown/rendered-view";
import { useAnchors } from "~/features/reader/hooks/use-anchors";
import {
  type ParsedState,
  useParsedDocument,
} from "~/features/reader/hooks/use-parsed-document";
import { useResolvedPaths } from "~/features/reader/hooks/use-resolved-paths";
import type {
  SourceComments,
  SourceMark,
} from "~/features/reader/lib/anchor/line-marks";
import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import type { LineRange } from "~/features/reader/lib/line-range";
import type { ParsedDocument } from "~/features/reader/lib/markdown/block";
import type {
  ReaderDocument,
  ReaderLinks,
  ReaderView,
} from "~/features/reader/lib/reader-document";
import { messageOf } from "~/lib/messages";

type MarkdownReaderProps = {
  document: ReaderDocument;
  view: ReaderView;
  lines: LineRange | null;
  initialAnchor: string | null;
  onAnchorChange: (anchor: string | null) => void;
  links: ReaderLinks;
  comments?: ReaderComments | undefined;
};

const NONE_UNREAD: ReadonlySet<string> = new Set();

function SourceInstead({
  document,
  lines,
  why,
  comments,
}: {
  document: ReaderDocument;
  lines: LineRange | null;
  why: "READER.TOO_LARGE" | "READER.NOT_RENDERED";
  comments: SourceComments | undefined;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Banner
        tone="muted"
        role="status"
        icon={<Info aria-hidden="true" />}
        title={messageOf(why).text}
      />
      <CodeReader
        document={document}
        language="markdown"
        lines={lines}
        comments={comments}
      />
    </div>
  );
}

function parsedOf(parsed: ParsedState): ParsedDocument | "unparsable" | null {
  switch (parsed.status) {
    case "ready": {
      return parsed.document;
    }
    case "too-large":
    case "failed": {
      return "unparsable";
    }
    case "parsing": {
      return null;
    }
  }
}

function sourceCommentsOf({
  comments,
  parsed,
  marks,
}: {
  comments: ReaderComments | undefined;
  parsed: ParsedState;
  marks: readonly SourceMark[];
}): SourceComments | undefined {
  if (comments === undefined || parsed.status === "parsing") return undefined;
  const lost = parsed.status !== "ready";
  return {
    marks,
    selected: comments.selected,
    unread: comments.unread,
    outdated: lost ? comments.threads.length > 0 : comments.outdated,
    onSelect: comments.onSelect,
    onHost: comments.onHost,
    onEnd: comments.onEnd,
    selectedOutdated: lost
      ? comments.threads.some((thread) => thread.id === comments.selected)
      : comments.selectedOutdated,
  };
}

function viewCommentsOf(comments: ReaderComments | undefined) {
  return {
    selected: comments?.selected ?? null,
    unread: comments?.unread ?? NONE_UNREAD,
    draft: comments?.draft ?? null,
    onSelect: comments?.onSelect ?? null,
    onCapture: comments?.onCapture ?? null,
    onHost: comments?.onHost ?? null,
    outdated: comments?.outdated ?? false,
    onEnd: comments?.onEnd ?? null,
    selectedOutdated: comments?.selectedOutdated ?? false,
  };
}

export function MarkdownReader({
  document,
  view,
  lines,
  initialAnchor,
  onAnchorChange,
  links,
  comments,
}: MarkdownReaderProps) {
  const hasThreads = (comments?.threads.length ?? 0) > 0;
  const parsed = useParsedDocument(
    view === "rendered" || hasThreads ? document : null,
  );
  const targets = useResolvedPaths(
    view === "rendered" && parsed.status === "ready"
      ? {
          key: `${document.id}\n${document.fingerprint}`,
          paths: parsed.document.paths,
        }
      : null,
    links.resolvePaths,
  );
  const { marks, sourceMarks } = useAnchors({
    fingerprint: document.fingerprint,
    parsed: parsedOf(parsed),
    source: document.text,
    comments,
    view,
  });
  const sourceComments = sourceCommentsOf({
    comments,
    parsed,
    marks: sourceMarks,
  });
  if (view === "source") {
    return (
      <CodeReader
        document={document}
        language="markdown"
        lines={lines}
        comments={sourceComments}
      />
    );
  }
  switch (parsed.status) {
    case "too-large": {
      return (
        <SourceInstead
          document={document}
          lines={lines}
          why="READER.TOO_LARGE"
          comments={sourceComments}
        />
      );
    }
    case "failed": {
      return (
        <SourceInstead
          document={document}
          lines={lines}
          why="READER.NOT_RENDERED"
          comments={sourceComments}
        />
      );
    }
    case "parsing": {
      return <div className="min-h-0 flex-1" />;
    }
    case "ready": {
      return (
        <RenderedView
          key={document.fingerprint}
          id={document.id}
          name={document.name}
          fingerprint={document.fingerprint}
          parsed={parsed.document}
          lines={lines}
          initialAnchor={initialAnchor}
          onAnchorChange={onAnchorChange}
          links={links}
          targets={targets}
          marks={marks}
          {...viewCommentsOf(comments)}
        />
      );
    }
  }
}
