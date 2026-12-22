import { MessageWithAction } from "~/components/message-with-action";
import { Button } from "~/components/ui/button";

type OtherMemberLineProps = {
  text: string;
  action: string;
  onAction: () => void;
};

export function OtherMemberLine({
  text,
  action,
  onAction,
}: OtherMemberLineProps) {
  return (
    <MessageWithAction
      text={text}
      action={
        <Button variant="sentence-link" size="inline" onClick={onAction}>
          {action}
        </Button>
      }
    />
  );
}
