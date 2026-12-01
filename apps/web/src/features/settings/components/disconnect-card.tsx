import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { SettingsRow } from "~/features/settings/components/settings-row";

type DisconnectCardProps = { onDisconnect: () => void };

export function DisconnectCard({ onDisconnect }: DisconnectCardProps) {
  return (
    <div className="mt-8">
      <Card size="list" role="group" aria-label="Disconnect">
        <SettingsRow
          title="Disconnect"
          description="Verdikt goes back to solo mode. What you made stays on this device."
        >
          <Button variant="destructive" size="sm" onClick={onDisconnect}>
            Disconnect
          </Button>
        </SettingsRow>
      </Card>
    </div>
  );
}
