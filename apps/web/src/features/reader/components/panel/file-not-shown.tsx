import { FileX } from "lucide-react";

import { Button } from "~/components/ui/button";
import { type Message, messageOf } from "~/lib/messages";

type FileNotShownProps = {
  name: string;
  why:
    | "READER.NOT_IN_TASK"
    | "READER.CANNOT_SHOW"
    | "READER.PDF_NOT_READ"
    | "READER.MEMBER_DOCUMENT_UNAVAILABLE"
    | "READER.VARIANT_GONE";
  action?: { label: string; onPress: () => void } | undefined;
};

export function FileNotShown({ name, why, action }: FileNotShownProps) {
  const message: Message = messageOf(why, { file: name });
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <FileX aria-hidden="true" className="size-5 text-muted-foreground" />
      <p className="text-item-title">{message.text}</p>
      {message.detail !== undefined && (
        <p className="text-row-muted">{message.detail}</p>
      )}
      {action !== undefined && (
        <Button variant="outline" size="sm" onClick={action.onPress}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
