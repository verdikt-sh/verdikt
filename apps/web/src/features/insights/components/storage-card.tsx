import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { ReactNode } from "react";

import { LoadingIndicator } from "~/components/loading-indicator";
import { RetryButton } from "~/components/retry-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { MESSAGES } from "~/lib/messages";

type StorageCardProps = {
  title: string;
  description?: string;
  action?: ReactNode;
  foot: string;
  tooOld: string;
  isTall?: boolean;
  query: {
    data: unknown;
    error: unknown;
    isPending: boolean;
    isFetching: boolean;
    refetch: () => unknown;
  };
  children: ReactNode;
};

function CardAnswer({
  query: { data, error, isPending, isFetching, refetch },
  tooOld,
  foot,
  isTall = false,
  children,
}: Pick<
  StorageCardProps,
  "query" | "tooOld" | "foot" | "isTall" | "children"
>) {
  if (isPending) {
    return (
      <div className={isTall ? "min-h-80" : undefined}>
        <LoadingIndicator />
      </div>
    );
  }
  if (data === undefined) {
    return exceptionCodeOf(error) === "SERVER.TOO_OLD" ? (
      <p className="text-item-detail-muted">{tooOld}</p>
    ) : (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-item-detail-muted">
          {MESSAGES["SERVER_STORAGE.NOT_LOADED"].text}
        </p>
        <RetryButton
          busy={isFetching}
          onClick={() => {
            refetch();
          }}
        />
      </div>
    );
  }
  return (
    <>
      {children}
      <p className="pt-3 text-note-muted">{foot}</p>
    </>
  );
}

export function StorageCard({
  title,
  description,
  action,
  ...answer
}: StorageCardProps) {
  return (
    <Card size="sm">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          {action}
        </div>
        {description === undefined ? null : (
          <CardDescription>{description}</CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <CardAnswer {...answer} />
      </CardContent>
    </Card>
  );
}
