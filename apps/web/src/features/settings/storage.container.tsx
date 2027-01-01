import type {
  DeviceStorageChoices,
  DeviceStorageOverview,
  FreeUpGroup,
} from "@repo/sdk";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { useStorageChoices } from "~/api/server-storage.queries";
import { useKnownConnections } from "~/api/server.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import { WarningDot } from "~/components/ui/warning-dot";
import { useFreeUp } from "~/features/settings/api/device-storage.mutations";
import {
  useFreeUpGroups,
  useStorageOverview,
} from "~/features/settings/api/device-storage.queries";
import { ListState } from "~/features/settings/components/list-state";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { AgentsKept } from "~/features/settings/components/storage/agents-kept";
import { CustomRules } from "~/features/settings/components/storage/custom-rules";
import { FamilyDot } from "~/features/settings/components/storage/family-dot";
import { KeepDialogs } from "~/features/settings/components/storage/keep-dialogs";
import {
  type KeepControls,
  KindRows,
} from "~/features/settings/components/storage/kind-rows";
import { NotRead } from "~/features/settings/components/storage/not-read";
import {
  BelongsToDevice,
  ScopeBar,
} from "~/features/settings/components/storage/scope-bar";
import { SentKinds } from "~/features/settings/components/storage/sent-kinds";
import {
  FreeUpDialog,
  WhyTheyStayDialog,
} from "~/features/settings/components/storage/storage-dialogs";
import {
  LimitBanner,
  StorageLimit,
} from "~/features/settings/components/storage/storage-limit";
import { StorageTotal } from "~/features/settings/components/storage/storage-total";
import { StoredSizeText } from "~/features/settings/components/storage/stored-size-text";
import { TeammatesGroup } from "~/features/settings/components/storage/teammates-group";
import { YourTasks } from "~/features/settings/components/storage/your-tasks";
import { useKeepRuleChange } from "~/features/settings/hooks/use-keep-rule-change";
import { useReadFailure } from "~/features/settings/hooks/use-read-failure";
import { useScopeName } from "~/features/settings/hooks/use-scope-name";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import {
  APP_ROWS,
  HISTORY_ROWS,
  type KindRow,
  TASK_ROWS,
} from "~/features/settings/lib/device-kinds";
import type { NameOfScope } from "~/features/settings/lib/send-choices";
import { STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import {
  sizeOfFamily,
  type StorageView,
  storageViewOf,
} from "~/features/settings/lib/storage-view";
import { whenSaved } from "~/features/settings/lib/when-saved";
import { useStorageMeasure } from "~/hooks/use-storage-measure";
import { formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

type Asked =
  | { type: "free-up"; opener: HTMLElement | null }
  | { type: "why"; kind: KindRow["kind"]; opener: HTMLElement | null };

function introOf({ scope, isDefault, name, organisations }: StorageView) {
  if (scope === "personal") {
    return `Tasks of no organization. They stay on ${THIS_DEVICE.device} and are never sent.`;
  }
  if (!isDefault) {
    return `Your choices for ${name} only. The rest follows your default.`;
  }
  return organisations.length === 0
    ? `What Verdikt keeps on ${THIS_DEVICE.device}.`
    : `What Verdikt keeps on ${THIS_DEVICE.device} and what it sends. Used everywhere you did not choose otherwise.`;
}

function hasScopes({ organisations, choices }: StorageView): boolean {
  return (
    organisations.length > 0 ||
    choices.scopes.some(
      ({ scope, chosenKeep, chosenSend }) =>
        scope === "personal" && chosenKeep.length + chosenSend.length > 0,
    )
  );
}

function StorageHeader({ intro, scope }: { intro: string; scope: string }) {
  return (
    <PageHeader
      title="Storage"
      description={intro}
      action={
        <Button asChild variant="outline" size="sm">
          <Link to="/settings/storage/browse" search={{ scope }}>
            Browse everything
          </Link>
        </Button>
      }
    />
  );
}

function UnreadableChoices() {
  const change = useStorageChange();
  return (
    <div className="mb-6">
      <Banner
        tone="warning"
        edge="around"
        fit="wrap"
        role="alert"
        icon={<WarningDot />}
        title={MESSAGES["DEVICE_STORAGE.UNREADABLE"].text}
        detail={MESSAGES["DEVICE_STORAGE.UNREADABLE"].detail}
        actions={[
          {
            label: "Reset the default settings",
            onClick: () => {
              change.mutate({ type: "reset", scope: DEFAULT_SCOPE });
            },
          },
        ]}
      />
    </div>
  );
}

function StorageSections({
  view,
  overview,
  isReachable,
  controls,
  onAsk,
  onLimit,
}: {
  view: StorageView;
  overview: DeviceStorageOverview | null;
  isReachable: boolean;
  controls: KeepControls;
  onAsk: (asked: Asked) => void;
  onLimit: (maxBytes: number | null, opener: HTMLElement | null) => void;
}) {
  const change = useStorageChange();
  const { scope, isDefault, choices, organisations } = view;
  const rows = (of: readonly KindRow[]): ReactNode => (
    <KindRows
      rows={of}
      view={view}
      overview={overview}
      controls={controls}
      onSeeWhy={(kind, opener) => {
        onAsk({ type: "why", kind, opener });
      }}
    />
  );
  const isShared = scope !== "personal" && organisations.length > 0;
  const teammates = sizeOfFamily(overview, { family: "members", scope });
  const hasLeftovers = typeof teammates === "number" && teammates > 0;
  return (
    <>
      {isDefault ? (
        <StorageLimit
          choices={choices}
          onLimit={onLimit}
          onAtLimit={(atLimit) => {
            change.mutate({ type: "device", settings: { atLimit } });
          }}
        />
      ) : null}
      <YourTasks view={view} overview={overview}>
        {rows(TASK_ROWS)}
      </YourTasks>
      <CustomRules key={scope} view={view} />
      {isShared ? <SentKinds view={view} isReachable={isReachable} /> : null}
      {isShared || (scope !== "personal" && hasLeftovers) ? (
        <TeammatesGroup view={view} overview={overview} controls={controls} />
      ) : null}
      <SettingGroup
        setting={STORAGE_SETTINGS["storage-history"]}
        mark={<FamilyDot family="history" />}
        note={
          <StoredSizeText
            size={sizeOfFamily(overview, { family: "history", scope })}
          />
        }
      >
        {rows(HISTORY_ROWS)}
      </SettingGroup>
      {isDefault ? (
        <>
          <SettingGroup
            setting={STORAGE_SETTINGS["storage-app"]}
            mark={<FamilyDot family="app" />}
            note={
              <StoredSizeText
                size={sizeOfFamily(overview, { family: "app", scope })}
              />
            }
          >
            {rows(APP_ROWS)}
          </SettingGroup>
          <AgentsKept agents={overview?.agents ?? []} />
        </>
      ) : (
        <BelongsToDevice noun={THIS_DEVICE.noun} />
      )}
    </>
  );
}

function StoragePage({
  choices,
  asked: scopeAsked,
  nameOf,
}: {
  choices: DeviceStorageChoices;
  asked: string;
  nameOf: NameOfScope;
}) {
  const view = storageViewOf({ choices, asked: scopeAsked, nameOf });
  return view === null ? null : <StorageOfScope view={view} />;
}

function StorageOfScope({ view }: { view: StorageView }) {
  const navigate = useNavigate();
  const freeable = useFreeUpGroups();
  const groups = freeable.data?.groups ?? null;
  const change = useStorageChange();
  const freeUp = useFreeUp({
    onError: (error) => {
      notifyFailure(error, "UNEXPECTED");
    },
  });
  const keep = useKeepRuleChange(view);
  const { connections } = useKnownConnections();
  const [asked, setAsked] = useState<Asked | null>(null);
  const { scope, isDefault, choices } = view;
  const canFree = groups !== null && groups.length > 0;
  const overview = useStorageOverview().data ?? null;
  const isReachable =
    connections?.find(({ orgId }) => orgId === view.orgId)?.link !==
    "unreachable";
  const close = (): void => {
    setAsked(null);
  };
  const askToFreeUp = (opener: HTMLElement | null): void => {
    void freeable.refetch();
    setAsked({ type: "free-up", opener });
  };
  const free = (picked: FreeUpGroup[]): void => {
    void whenSaved(freeUp.mutateAsync(picked), ({ bytes }) => {
      notify("DEVICE_STORAGE.FREED", { size: formatStoredBytes(bytes) });
    });
  };
  const limitTo = (
    maxBytes: number | null,
    opener: HTMLElement | null,
  ): void => {
    change.mutate({ type: "device", settings: { maxBytes } });
    const isPassed =
      maxBytes !== null && (overview?.totalBytes ?? 0) > maxBytes;
    if (isPassed && choices.atLimit === "make-room" && canFree) {
      askToFreeUp(opener);
    }
  };
  return (
    <Page>
      <StorageHeader intro={introOf(view)} scope={scope} />
      {choices.isReadable ? null : <UnreadableChoices />}
      {hasScopes(view) ? (
        <ScopeBar
          view={view}
          isResetting={keep.isResetting}
          onReset={keep.reset}
          onScope={(chosen) => {
            void navigate({
              to: "/settings/storage",
              search: { scope: chosen },
              resetScroll: false,
            });
          }}
        />
      ) : null}
      <NotRead />
      {isDefault && overview !== null ? (
        <LimitBanner
          choices={choices}
          overview={overview}
          canFree={canFree}
          onFreeUp={askToFreeUp}
        />
      ) : null}
      <StorageTotal
        view={view}
        overview={overview}
        groups={groups ?? []}
        isFreeing={freeUp.isPending}
        onFreeUp={askToFreeUp}
      />
      <StorageSections
        view={view}
        overview={overview}
        isReachable={isReachable}
        controls={keep}
        onAsk={setAsked}
        onLimit={limitTo}
      />
      {asked?.type === "free-up" ? (
        <FreeUpDialog
          groups={groups ?? []}
          read={{
            isFetching: freeable.isFetching,
            hasFailed: freeable.isError,
            onRetry: () => {
              void freeable.refetch();
            },
          }}
          opener={asked.opener}
          onClose={close}
          onConfirm={free}
        />
      ) : null}
      {asked?.type === "why" ? (
        <WhyTheyStayDialog
          kind={asked.kind}
          organisationId={isDefault ? null : scope}
          opener={asked.opener}
          onClose={close}
        />
      ) : null}
      <KeepDialogs keep={keep} view={view} />
    </Page>
  );
}

export function StorageContainer() {
  useStorageMeasure();
  const { scope } = useSearch({ from: "/settings/storage" });
  const choices = useStorageChoices();
  const failure = useReadFailure(choices);
  const nameOf = useScopeName();
  if (choices.data !== undefined) {
    return <StoragePage choices={choices.data} asked={scope} nameOf={nameOf} />;
  }
  return (
    <Page>
      <PageHeader title="Storage" />
      {failure === null ? (
        <div className="flex h-60">
          <LoadingIndicator />
        </div>
      ) : (
        <ListState
          text={MESSAGES["DEVICE_STORAGE.NOT_LOADED"].text}
          failed
          retrying={choices.isFetching}
          onRetry={() => {
            void choices.refetch();
          }}
        />
      )}
    </Page>
  );
}
