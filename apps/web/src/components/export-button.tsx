import { Button } from "~/components/ui/button";

type ExportButtonProps = { pending: boolean; onExport: () => void };

export function ExportButton({ pending, onExport }: ExportButtonProps) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="shrink-0"
      disabled={pending}
      onClick={onExport}
    >
      Export a copy
    </Button>
  );
}
