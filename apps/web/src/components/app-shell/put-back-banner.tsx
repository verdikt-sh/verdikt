import { TriangleAlert } from "lucide-react";

import { usePutBackSeen, useWasPutBack } from "~/api/checkpoint.queries";
import { Banner } from "~/components/ui/banner";
import { messageOf } from "~/lib/messages";

export function PutBackBanner({ taskId }: { taskId: string }) {
  const wasPutBack = useWasPutBack(taskId);
  const seen = usePutBackSeen();
  if (!wasPutBack) {
    return null;
  }
  const { text, detail } = messageOf("FLOW.CODE_PUT_BACK");
  return (
    <Banner
      tone="warning"
      role="status"
      edge="around"
      icon={<TriangleAlert aria-hidden="true" />}
      title={text}
      detail={detail}
      actions={[
        {
          label: "Dismiss",
          onClick: () => {
            seen.mutate({ taskId });
          },
        },
      ]}
    />
  );
}
