import type { ReactNode } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";

type FiguresCardProps = {
  title: string;
  description: string;
  empty: string | null;
  children: ReactNode;
};

export function FiguresCard({
  title,
  description,
  empty,
  children,
}: FiguresCardProps) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="@container">
          {empty === null ? (
            children
          ) : (
            <p className="text-item-detail-muted">{empty}</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
