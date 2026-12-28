import type { OrganisationServerUpdate } from "@repo/sdk";
import { Check, Database, MonitorSmartphone } from "lucide-react";
import { useState } from "react";

import { BreakingChangesList } from "~/components/breaking-changes-list";
import { CommandToCopy } from "~/components/command-to-copy";
import { ConfirmDialog, type ConfirmFocus } from "~/components/confirm-dialog";
import { type DialogPoint, DialogPoints } from "~/components/dialog-points";
import { ExternalLink } from "~/components/ui/external-link";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { SERVER_UPDATE_GUIDE_URL } from "~/config/links";
import { hasBreakingNews } from "~/lib/breaking-news";
import { formatCount } from "~/lib/format";
import { openOutside } from "~/lib/open-outside";

type Offered = NonNullable<OrganisationServerUpdate["offered"]>;

type ServerUpdateDialogProps = {
  update: OrganisationServerUpdate;
  offered: Offered;
  focus: ConfirmFocus;
  onClose: () => void;
  onUpdate: () => void;
};

type ServerHost = Exclude<OrganisationServerUpdate["way"], "none">;

const SERVER_HOSTS = [
  { host: "compose", label: "Docker" },
  { host: "cloud-run", label: "Google Cloud" },
] as const satisfies readonly { host: ServerHost; label: string }[];

const BACKUP_COMMANDS = {
  compose:
    "docker compose exec -T postgres pg_dump -U verdikt verdikt > verdikt.sql",
  "cloud-run":
    "gcloud sql backups create --instance=verdikt-pg --project=<project>",
} as const satisfies Record<ServerHost, string>;

const UNBROKEN_POINT: DialogPoint = {
  icon: Check,
  tone: "success",
  text: "No breaking changes.",
};

const DATABASE_POINT: DialogPoint = {
  icon: Database,
  text: "The database only moves forward. Take a backup first: going back needs it.",
};

function updateCommand(host: ServerHost, version: string): string {
  return host === "compose"
    ? "git pull\ndocker compose up --detach --build --wait"
    : `PROJECT=<project> DOMAIN=<domain> ORG_NAME="<name>" \\\n  VERSION=${version} scripts/gcp/deploy.sh`;
}

function devicesPoint({ version, outdatedDevices }: Offered): DialogPoint {
  if (outdatedDevices === null) {
    return {
      icon: MonitorSmartphone,
      text: `Verdikt cannot tell whether every member's app works with ${version}. Ask them to update it too.`,
    };
  }
  return {
    icon: MonitorSmartphone,
    tone: "warning",
    text:
      outdatedDevices === 1
        ? `1 device runs a Verdikt too old for ${version}. It stops sharing until it updates.`
        : `${formatCount(outdatedDevices)} devices run a Verdikt too old for ${version}. They stop sharing until they update.`,
  };
}

function pointsOf(offered: Offered): DialogPoint[] {
  return [
    ...(hasBreakingNews(offered.breaking) ? [] : [UNBROKEN_POINT]),
    ...(offered.outdatedDevices === 0 ? [] : [devicesPoint(offered)]),
    DATABASE_POINT,
  ];
}

function ByHand({ version }: { version: string }) {
  const [host, setHost] = useState<ServerHost>("compose");
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        size="label"
        aria-label="Where the server runs"
        className="w-fit"
      >
        {SERVER_HOSTS.map((option) => (
          <SegmentedControlItem
            key={option.host}
            size="label"
            type="button"
            aria-current={option.host === host ? "page" : undefined}
            onClick={() => {
              setHost(option.host);
            }}
          >
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <CommandToCopy
        key={`${host}-backup`}
        label="1. Back up the database"
        command={BACKUP_COMMANDS[host]}
      />
      <CommandToCopy
        key={`${host}-update`}
        label="2. Update, from the folder of the repository"
        command={updateCommand(host, version)}
      />
      <p className="text-body-muted">
        The{" "}
        <ExternalLink href={SERVER_UPDATE_GUIDE_URL}>
          self-hosting guide
        </ExternalLink>{" "}
        also says how to turn on updates from here.
      </p>
    </div>
  );
}

export function ServerUpdateDialog({
  update: { organisation, version, way },
  offered,
  focus,
  onClose,
  onUpdate,
}: ServerUpdateDialogProps) {
  const from = version ?? "an unknown version";
  const byHand = way === "none";
  return (
    <ConfirmDialog
      title={`Update ${organisation}'s server to ${offered.version}?`}
      description={
        byHand
          ? `It runs ${from}. Run these commands where you deployed it.`
          : `It runs ${from}. This updates it for everybody.`
      }
      confirmLabel={byHand ? "Done" : "Update server"}
      variant="default"
      focus={focus}
      other={{
        label: "Release notes",
        onPick: () => {
          openOutside(offered.url);
        },
      }}
      onClose={onClose}
      onConfirm={byHand ? onClose : onUpdate}
    >
      <div className="-m-1 flex max-h-[60dvh] flex-col gap-3 overflow-y-auto p-1">
        {hasBreakingNews(offered.breaking) && (
          <BreakingChangesList {...offered.breaking} />
        )}
        <DialogPoints points={pointsOf(offered)} />
        {byHand ? (
          <ByHand version={offered.version} />
        ) : (
          <CommandToCopy
            label="Back up the database"
            command={BACKUP_COMMANDS[way]}
          />
        )}
      </div>
    </ConfirmDialog>
  );
}
