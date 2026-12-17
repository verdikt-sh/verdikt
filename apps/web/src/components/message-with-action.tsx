import type { ReactNode } from "react";

const PLACE = "{action}";

type MessageWithActionProps = { text: string; action: ReactNode };

export function MessageWithAction({ text, action }: MessageWithActionProps) {
  const at = text.indexOf(PLACE);
  if (at === -1) {
    return text;
  }
  return (
    <>
      {text.slice(0, at)}
      {action}
      {text.slice(at + PLACE.length)}
    </>
  );
}
