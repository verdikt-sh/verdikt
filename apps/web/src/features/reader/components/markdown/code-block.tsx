import { Check, Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { TokenLines } from "~/features/reader/components/token-line";
import { useTokens } from "~/features/reader/hooks/use-tokens";
import type { ColouredPart } from "~/features/reader/lib/engine/engine-protocol";
import type { Block } from "~/features/reader/lib/markdown/block";
import { useCopied } from "~/hooks/use-copied";
import { writeClipboard } from "~/lib/clipboard";
import { notify, notifyFailure } from "~/lib/notify";

type CodeBlockProps = {
  block: Extract<Block, { kind: "code" }>;
  part: ColouredPart;
};

export function CodeBlock({ block, part }: CodeBlockProps) {
  const { copied, markCopied } = useCopied();
  const tokens = useTokens(
    block.tree ? null : { ...part, language: block.language, code: block.code },
  );

  const copy = async () => {
    if (await writeClipboard({ text: block.code, html: null })) {
      markCopied();
      notify("READER.CODE_COPIED");
    } else {
      notifyFailure(null, "READER.CODE_NOT_COPIED");
    }
  };

  return (
    <div
      data-tree={block.tree ? "" : undefined}
      className="group/code relative"
    >
      <Card tone="code" size="snippet">
        <pre className="overflow-x-auto px-4 py-3.5 font-mono text-prose-code text-code-foreground">
          <code>
            <TokenLines code={block.code} tokens={tokens} />
          </code>
        </pre>
      </Card>
      <div className="absolute top-2 right-2.5 flex h-6 items-center gap-1">
        <span data-comment-slot="" data-find-skip="" className="flex" />
        <span className="relative flex h-6 min-w-18 items-center justify-end">
          {block.tree ? null : (
            <span
              aria-hidden="true"
              className="pr-1 text-chip text-muted-foreground select-none group-focus-within/code:invisible group-hover/code:invisible"
            >
              {block.label}
            </span>
          )}
          <span className="absolute right-0 opacity-0 group-hover/code:opacity-100 focus-within:opacity-100">
            <Button
              variant="outline"
              size="xs"
              aria-label="Copy code"
              title="Copy code"
              onClick={() => {
                void copy();
              }}
            >
              {copied ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
          </span>
        </span>
      </div>
    </div>
  );
}
