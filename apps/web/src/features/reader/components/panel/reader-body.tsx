import type { FileContent } from "@repo/sdk";

import { CodeReader } from "~/features/reader/components/code-reader";
import type { ShownKind } from "~/features/reader/components/header/reader-header";
import { HtmlReader } from "~/features/reader/components/html-reader";
import { MarkdownReader } from "~/features/reader/components/markdown-reader";
import type { ShownPlace } from "~/features/reader/hooks/use-panel-state";
import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import { languageOf } from "~/features/reader/lib/highlight/languages";
import type {
  ReaderDocument,
  ReaderLinks,
} from "~/features/reader/lib/reader-document";
import { documentFrameUrl } from "~/lib/host";

type ReadFile = Omit<FileContent, "modifiedAt">;

type Readable<File extends ReadFile> = File & {
  kind: ShownKind;
  content: string;
  fingerprint: string;
};

export type BodyProps = {
  document: ReaderDocument;
  kind: ShownKind;
  shown: boolean;
  live: boolean;
  place: ShownPlace;
  links: ReaderLinks;
  onAnchorChange: (anchor: string | null) => void;
};

export function contentsOf(file: FileContent | null | undefined) {
  return file === null || file === undefined || !isReadable(file)
    ? null
    : { text: file.content, markdown: file.kind === "markdown" };
}

export function isReadable<File extends ReadFile>(
  file: File,
): file is Readable<File> {
  return (
    file.kind !== "other" &&
    !file.tooLarge &&
    file.content !== null &&
    file.fingerprint !== null
  );
}

export function ReaderBody({
  document,
  kind,
  place,
  links,
  shown,
  live,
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
          live={live}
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
