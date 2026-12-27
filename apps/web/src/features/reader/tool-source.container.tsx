import { ToolSource } from "~/features/reader/components/tool-source";
import { useShownToolDetail } from "~/hooks/use-shown-tool-detail";
import { useToolOnScreen } from "~/hooks/use-tool-on-screen";

export function ToolSourceContainer() {
  const { listed } = useToolOnScreen();
  const detail = useShownToolDetail(listed);
  return listed === null || detail === null ? null : (
    <ToolSource listed={listed} detail={detail} lines={null} />
  );
}
