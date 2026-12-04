import { TriangleAlert } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";

export function NotificationsBlockedNotice({
  message,
  onOpenSystemSettings,
}: {
  message: string;
  onOpenSystemSettings: (() => void) | null;
}) {
  return (
    <Card tone="warning" size="list" className="mb-6">
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <TriangleAlert
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-warning"
        />
        <p className="min-w-0 text-row">
          <span className="font-medium">{message}</span> You still see them
          inside Verdikt, but not while you are in another app.
          {onOpenSystemSettings !== null && (
            <>
              {" "}
              <Button
                variant="info-link"
                size="inline"
                onClick={onOpenSystemSettings}
              >
                Open System Settings →
              </Button>
            </>
          )}
        </p>
      </div>
    </Card>
  );
}
