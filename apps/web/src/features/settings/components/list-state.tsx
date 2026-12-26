import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";

type ListStateProps = {
  text: string;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
};

export function ListState({ text, failed, retrying, onRetry }: ListStateProps) {
  return (
    <div role={failed ? "alert" : "status"}>
      <SettingLine
        title={<span className="text-muted-foreground">{text}</span>}
      >
        {failed && (
          <Button
            variant="outline"
            size="sm"
            aria-disabled={retrying}
            onClick={() => {
              if (!retrying) {
                onRetry();
              }
            }}
          >
            Try again
          </Button>
        )}
      </SettingLine>
    </div>
  );
}
