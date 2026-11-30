import {
  type LineRange,
  lineRangeText,
} from "~/features/reader/lib/line-range";
import { copiedHtml } from "~/features/reader/lib/markdown/copied-html";
import { useCopied } from "~/hooks/use-copied";
import {
  type CopyChoice,
  type DocumentContents,
  type DocumentCopyTarget,
  useDocumentCopy,
} from "~/hooks/use-document-copy";
import { useShortcut } from "~/hooks/use-shortcut";
import { terminalHasFocus } from "~/lib/terminal-focus";

type ReaderContents = { text: string; markdown: boolean };

type ReaderCopyTarget = Omit<DocumentCopyTarget, "contents" | "lines"> & {
  contents: ReaderContents | null;
  lines: LineRange | null;
};

export type ReaderCopy = {
  choices: readonly CopyChoice[];
  copied: boolean;
  copy: (choice: CopyChoice) => void;
};

function choiceOf(
  choices: readonly CopyChoice[],
  kind: CopyChoice["kind"],
): CopyChoice | undefined {
  return choices.find((choice) => choice.kind === kind);
}

function documentContentsOf(
  contents: ReaderContents | null,
): DocumentContents | null {
  if (contents === null) return null;
  const { text, markdown } = contents;
  return { text, html: markdown ? () => copiedHtml(text) : null };
}

export function useReaderCopy(target: ReaderCopyTarget): ReaderCopy {
  const choices = useDocumentCopy({
    ...target,
    contents: documentContentsOf(target.contents),
    lines: target.lines === null ? null : lineRangeText(target.lines),
  });
  const { copied, markCopied } = useCopied();
  const copy = async (choice: CopyChoice | undefined) => {
    if (choice?.disabledReason === null && (await choice.copy())) {
      markCopied();
    }
  };
  const copyByShortcut = (kind: CopyChoice["kind"]) => {
    if (target.shown && !terminalHasFocus()) {
      void copy(choiceOf(choices, kind));
    }
  };
  useShortcut("copy-contents", () => {
    copyByShortcut("contents");
  });
  useShortcut("copy-path", () => {
    copyByShortcut("path");
  });
  return {
    choices,
    copied,
    copy: (choice) => {
      void copy(choice);
    },
  };
}
