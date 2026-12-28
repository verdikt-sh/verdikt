import type { OrganisationServerUpdate } from "@repo/sdk";

import { type Message, type MessageCode, messageOf } from "~/lib/messages";

type Way = OrganisationServerUpdate["way"];
type Progress = NonNullable<OrganisationServerUpdate["progress"]>;

function failureCode(way: Way, failure: Progress["failure"]): MessageCode {
  switch (failure) {
    case "image-missing": {
      return "SERVER_UPDATE.IMAGE_MISSING";
    }
    case "not-ready": {
      return way === "cloud-run"
        ? "SERVER_UPDATE.REVISION_NOT_READY"
        : "SERVER_UPDATE.NOT_READY";
    }
    case "stopped": {
      return "SERVER_UPDATE.STOPPED";
    }
    case "interrupted":
    case "unknown":
    case null: {
      return "SERVER_UPDATE.FAILED";
    }
  }
}

function progressCode(way: Way, { phase, failure }: Progress): MessageCode {
  switch (phase) {
    case "updating": {
      return "SERVER_UPDATE.UPDATING";
    }
    case "migrating": {
      return "SERVER_UPDATE.MIGRATING";
    }
    case "done": {
      return "SERVER_UPDATE.DONE";
    }
    case "late": {
      return "SERVER_UPDATE.LATE";
    }
    case "failed": {
      return failureCode(way, failure);
    }
  }
}

export function isUpdating({ progress }: OrganisationServerUpdate): boolean {
  return progress?.phase === "updating" || progress?.phase === "migrating";
}

export function hasEnded({ progress }: OrganisationServerUpdate): boolean {
  return progress?.phase === "done" || progress?.phase === "failed";
}

export function serverUpdateMessage({
  organisation,
  version,
  way,
  offered,
  progress,
}: OrganisationServerUpdate): Message | null {
  if (progress !== null) {
    const { from, to } = progress;
    return messageOf(progressCode(way, progress), { organisation, from, to });
  }
  return offered === null || version === null
    ? null
    : messageOf("SERVER_UPDATE.OFFERED", {
        organisation,
        from: version,
        to: offered.version,
      });
}
