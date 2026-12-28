import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";

import { Card } from "~/components/ui/card";
import { MESSAGES } from "~/lib/messages";

const { text, detail, action } = MESSAGES["AGENTS.NOT_FOUND"];

export function NoAgentNotice() {
  return (
    <Card tone="warning" size="list" className="mx-2 mt-auto mb-2 shrink-0">
      <div className="flex items-start gap-2 px-2.5 py-2">
        <TriangleAlert
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0 text-warning"
        />
        <div className="min-w-0 text-row">
          <div className="font-medium">{text}</div>
          <div className="text-row-muted">
            {detail}{" "}
            <Link
              to="/first-launch"
              className="text-foreground underline underline-offset-2"
            >
              {action}
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}
