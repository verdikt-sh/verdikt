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

export type CopyControl = {
  choice: CopyChoice;
  copied: boolean;
  copy: () => void;
};

export type ReaderCopy = Record<CopyChoice["kind"], CopyControl | null>;

function documentContentsOf(
  contents: ReaderContents | null,
): DocumentContents | null {
  if (contents === null) return null;
  const { text, markdown } = contents;
  return { text, html: markdown ? () => copiedHtml(text) : null };
}

function useCopyControl(
  choices: readonly CopyChoice[],
  kind: CopyChoice["kind"],
): { control: CopyControl | null; copy: () => Promise<void> } {
  const { copied, markCopied } = useCopied();
  const choice = choices.find((one) => one.kind === kind) ?? null;
  const copy = async () => {
    if (choice?.disabledReason === null && (await choice.copy())) {
      markCopied();
    }
  };
  return {
    control:
      choice === null
        ? null
        : {
            choice,
            copied,
            copy: () => {
              void copy();
            },
          },
    copy,
  };
}

export function useReaderCopy(target: ReaderCopyTarget): ReaderCopy {
  const choices = useDocumentCopy({
    ...target,
    contents: documentContentsOf(target.contents),
    lines: target.lines === null ? null : lineRangeText(target.lines),
  });
  const contents = useCopyControl(choices, "contents");
  const path = useCopyControl(choices, "path");
  const link = useCopyControl(choices, "link");
  const copyByShortcut = (copy: () => Promise<void>) => {
    if (target.shown && !terminalHasFocus()) {
      void copy();
    }
  };
  useShortcut("copy-contents", () => {
    copyByShortcut(contents.copy);
  });
  useShortcut("copy-path", () => {
    copyByShortcut(path.copy);
  });
  return {
    contents: contents.control,
    path: path.control,
    link: link.control,
  };
}
