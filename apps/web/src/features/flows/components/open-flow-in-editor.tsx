import { Button } from "~/components/ui/button";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";

export function OpenFlowInEditor({ flowId }: { flowId: string }) {
  const editor = useOpenFlowInEditor();
  if (editor === null) {
    return null;
  }
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        editor.open(flowId);
      }}
    >
      Open in {editor.editor}
    </Button>
  );
}
