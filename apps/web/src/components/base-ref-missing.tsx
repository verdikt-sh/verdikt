import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Card } from "~/components/ui/card";
import { MESSAGES } from "~/lib/messages";

const { text, detail } = MESSAGES["FLOWS.BASE_REF_MISSING"];

export function BaseRefMissing({ children }: { children: ReactNode }) {
  return (
    <Card tone="warning" size="list" role="note">
      <div className="flex items-start gap-2 px-2.5 py-2">
        <TriangleAlert
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0 text-warning"
        />
        <div className="min-w-0 text-row">
          <p className="font-medium">{text}</p>{" "}
          <p className="text-row-muted">
            {detail} {children}
          </p>
        </div>
      </div>
    </Card>
  );
}
