import { Link } from "@tanstack/react-router";

import { useStorageChoices } from "~/api/server-storage.queries";
import { PageHeader } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { useOnlyOnServer } from "~/features/settings/api/device-storage.queries";
import { KIND_NAMES } from "~/features/settings/lib/device-kinds";
import type { NameOfScope } from "~/features/settings/lib/send-choices";
import { serverKeepsText } from "~/features/settings/lib/server-keeps";
import { DEFAULT_SCOPE } from "~/lib/storage-search";
import type { BrowseSearch } from "~/lib/storage-search";

type BrowseHeaderProps = {
  search: BrowseSearch;
  size: string | null;
  nameOf: NameOfScope;
};

function ServerRules({
  scope,
  nameOf,
}: {
  scope: string;
  nameOf: NameOfScope;
}) {
  const choices = useStorageChoices();
  const { organisations } = useOnlyOnServer(scope);
  return (choices.data?.scopes ?? [])
    .filter((settings) => organisations.includes(settings.scope))
    .map((settings) => (
      <span key={settings.scope} className="block">
        {serverKeepsText({
          name: nameOf(settings.scope),
          what: "conversations",
          keeps: settings.serverKeeps,
        })}
      </span>
    ));
}

function fromText(scope: string, nameOf: NameOfScope): string {
  if (scope === DEFAULT_SCOPE) {
    return "";
  }
  return scope === "personal" ? " of personal tasks" : ` from ${nameOf(scope)}`;
}

function ScopeShown({
  search: { scope, kind },
  nameOf,
}: {
  search: BrowseSearch;
  nameOf: NameOfScope;
}) {
  if (scope === DEFAULT_SCOPE && kind === null) {
    return null;
  }
  const of = kind === null ? "" : ` of ${KIND_NAMES[kind].toLowerCase()}`;
  return (
    <>
      {of}
      {fromText(scope, nameOf)}.{" "}
      <Button asChild variant="inline-link" size="inline">
        <Link
          from="/settings/storage/browse"
          to="."
          search={(current) => ({
            ...current,
            scope: DEFAULT_SCOPE,
            kind: null,
            select: "none" as const,
          })}
          replace
        >
          Show everything
        </Link>
      </Button>
    </>
  );
}

export function BrowseHeader({ search, size, nameOf }: BrowseHeaderProps) {
  const { scope, where } = search;
  return (
    <PageHeader
      title={where === "server" ? "Only on the server" : "Everything stored"}
      description={
        <>
          {size === null ? (
            "\u00A0"
          ) : (
            <>
              {size}
              <ScopeShown search={search} nameOf={nameOf} />
            </>
          )}
          {where === "server" ? (
            <ServerRules scope={scope} nameOf={nameOf} />
          ) : null}
        </>
      }
      action={
        <Button asChild variant="ghost" size="sm">
          <Link to="/settings/storage" search={{ scope }}>
            Back to Storage
          </Link>
        </Button>
      }
    />
  );
}
