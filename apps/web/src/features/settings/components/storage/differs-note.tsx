import type { KeepRuleName } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { Fragment } from "react";

import { Button } from "~/components/ui/button";
import {
  scopesThatDiffer,
  type StorageView,
} from "~/features/settings/lib/storage-view";

type DiffersNoteProps = { name: KeepRuleName; view: StorageView };

function joint(at: number, count: number): string {
  if (at === 0) {
    return " ";
  }
  return at === count - 1 ? " and " : ", ";
}

export function DiffersNote({ name, view }: DiffersNoteProps) {
  const scopes = scopesThatDiffer(view, name);
  if (scopes.length === 0) {
    return null;
  }
  return (
    <p className="mt-0.5 text-item-detail-muted">
      Different for
      {scopes.map((scope, at) => (
        <Fragment key={scope}>
          {joint(at, scopes.length)}
          <Button asChild variant="inline-link" size="inline">
            <Link to="/settings/storage" search={{ scope }}>
              {view.nameOf(scope)}
            </Link>
          </Button>
        </Fragment>
      ))}
    </p>
  );
}
