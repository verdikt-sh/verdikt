import type { SecretOverview } from "@repo/sdk";
import { CircleAlert, KeyRound } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { MESSAGES, messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type SecretNoticesProps = {
  list: SecretOverview;
  reading: boolean;
  keeping: boolean;
  onReadAgain: () => void;
  onEnterAgain: () => void;
  onKeepInFile: () => void;
};

function NoPlace({
  list,
  keeping,
  onKeepInFile,
}: {
  list: SecretOverview;
  keeping: boolean;
  onKeepInFile: () => void;
}) {
  if (!list.fileOffered) {
    const noKeyring = messageOf("SECRET.NO_KEYRING", {
      device: THIS_DEVICE.device,
    });
    return (
      <Banner
        tone="muted"
        role="status"
        edge="around"
        icon={<KeyRound aria-hidden="true" />}
        title={noKeyring.text}
        detail={noKeyring.detail}
      />
    );
  }
  const offered = messageOf(
    list.unreadable ? "SECRET.FILE_INSTEAD" : "SECRET.FILE_OFFERED",
    {
      device: THIS_DEVICE.device,
      keyring: THIS_DEVICE.keyring,
      file: list.file,
    },
  );
  return (
    <Banner
      tone="warning"
      role="status"
      edge="around"
      icon={<WarningDot />}
      title={offered.text}
      detail={offered.detail}
      actions={[
        {
          label: "Keep them in the file",
          onClick: onKeepInFile,
          busy: keeping,
        },
      ]}
    />
  );
}

function Unreadable({
  enterable,
  reading,
  onReadAgain,
  onEnterAgain,
}: {
  enterable: boolean;
  reading: boolean;
  onReadAgain: () => void;
  onEnterAgain: () => void;
}) {
  const { text, detail, action } =
    MESSAGES[enterable ? "SECRET.UNREADABLE_LOST" : "SECRET.UNREADABLE"];
  return (
    <Banner
      tone="destructive"
      role="alert"
      edge="around"
      icon={<CircleAlert aria-hidden="true" />}
      title={text}
      detail={detail}
      actions={[
        { label: action, busy: reading, onClick: onReadAgain },
        ...(enterable ? [{ label: "Enter again", onClick: onEnterAgain }] : []),
      ]}
    />
  );
}

export function SecretNotices({
  list,
  reading,
  keeping,
  onReadAgain,
  onEnterAgain,
  onKeepInFile,
}: SecretNoticesProps) {
  const isPlaceless =
    list.place === null && (!list.unreadable || list.fileOffered);
  if (!list.unreadable && !isPlaceless) {
    return null;
  }
  return (
    <div className="mb-9 flex flex-col gap-3">
      {list.unreadable && (
        <Unreadable
          enterable={list.place !== null}
          reading={reading}
          onReadAgain={onReadAgain}
          onEnterAgain={onEnterAgain}
        />
      )}
      {isPlaceless && (
        <NoPlace list={list} keeping={keeping} onKeepInFile={onKeepInFile} />
      )}
    </div>
  );
}
