import type { ReactNode } from "react";

import { ExternalLink } from "~/components/ui/external-link";
import { InlineCode } from "~/components/ui/inline-code";
import {
  type InlinePiece,
  inlinePieces,
} from "~/features/comments/lib/inline-markdown";

type CommentBodyProps = {
  body: string;
  links?: boolean;
};

function rendered(pieces: readonly InlinePiece[], links: boolean): ReactNode[] {
  return pieces.map((piece, index) => {
    const key = `${index}`;
    switch (piece.kind) {
      case "text": {
        return piece.text;
      }
      case "code": {
        return <InlineCode key={key}>{piece.text}</InlineCode>;
      }
      case "strong": {
        return (
          <strong key={key} className="font-semibold">
            {rendered(piece.children, links)}
          </strong>
        );
      }
      case "em": {
        return <em key={key}>{rendered(piece.children, links)}</em>;
      }
      case "del": {
        return <s key={key}>{rendered(piece.children, links)}</s>;
      }
      case "link": {
        return links ? (
          <ExternalLink key={key} href={piece.href}>
            {rendered(piece.children, links)}
          </ExternalLink>
        ) : (
          <span key={key}>{rendered(piece.children, links)}</span>
        );
      }
    }
  });
}

export function CommentBody({ body, links = false }: CommentBodyProps) {
  return rendered(inlinePieces(body), links);
}
