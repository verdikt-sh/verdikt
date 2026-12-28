import { Link } from "@tanstack/react-router";
import { CloudOff } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type NotSentLineProps = { title: string; said: string };

export function NotSentLine({ title, said }: NotSentLineProps) {
  return (
    <Card
      size="list"
      role="group"
      aria-label={UNSENT_TEXTS.mark}
      className="mb-6"
    >
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 px-4 py-3">
        <div className="flex min-w-0 flex-1 basis-64 gap-2.5">
          <span className="flex h-4.5 items-center">
            <CloudOff
              aria-hidden="true"
              className="size-3.5 shrink-0 text-warning"
            />
          </span>
          <div className="min-w-0">
            <div className="text-item-title">{title}</div>
            <p role="status" className="mt-0.5 text-item-detail-muted">
              {said}
            </p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/settings/organization/not-sent">See why</Link>
        </Button>
      </div>
    </Card>
  );
}
