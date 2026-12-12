import type { DocumentKind } from "@repo/sdk";
import { cva, type VariantProps } from "class-variance-authority";
import {
  File,
  FileCode,
  FileCodeCorner,
  FileImage,
  FileText,
  FileType,
  type LucideIcon,
} from "lucide-react";
import { useId } from "react";

import { cn } from "~/lib/cn";

const BARS = [40, 62, 48, 80, 66, 92, 58, 74, 50, 86, 70, 96] as const;

function MarkdownSheet({ excerpt }: { excerpt: string }) {
  return (
    <>
      <p className="mt-1 line-clamp-4 text-thumbnail-muted">{excerpt}</p>
      <svg
        aria-hidden="true"
        viewBox="0 0 120 10"
        preserveAspectRatio="none"
        className="mt-2 block h-2.5 w-full text-foreground"
      >
        <rect
          width="110"
          height="3"
          rx="1.5"
          fill="currentColor"
          fillOpacity="0.08"
        />
        <rect
          y="7"
          width="90"
          height="3"
          rx="1.5"
          fill="currentColor"
          fillOpacity="0.08"
        />
      </svg>
    </>
  );
}

function HtmlSheet({ excerpt }: { excerpt: string }) {
  return (
    <>
      <p className="mt-1 line-clamp-2 text-thumbnail-muted">{excerpt}</p>
      <svg
        aria-hidden="true"
        viewBox="0 0 141 100"
        preserveAspectRatio="none"
        className="mt-2 block h-9 w-full text-foreground"
      >
        {BARS.map((bar, index) => (
          <rect
            key={index}
            x={index * 12}
            y={100 - bar}
            width="9"
            height={bar}
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.12"
          />
        ))}
      </svg>
    </>
  );
}

function FileSheet() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 40"
      preserveAspectRatio="none"
      className="mt-2 block h-9 w-full text-foreground"
    >
      <rect
        width="120"
        height="40"
        rx="3"
        fill="currentColor"
        fillOpacity="0.06"
      />
    </svg>
  );
}

type FileIconKind = DocumentKind | "text";

const FILE_ICONS: Record<FileIconKind, { Icon: LucideIcon; tint: string }> = {
  markdown: { Icon: FileText, tint: "text-document-markdown" },
  html: { Icon: FileCodeCorner, tint: "text-document-html" },
  image: { Icon: FileImage, tint: "text-document-image" },
  pdf: { Icon: FileType, tint: "text-document-pdf" },
  "other-file": { Icon: File, tint: "text-document-file" },
  text: { Icon: FileCode, tint: "text-muted-foreground" },
};

const KINDS: Record<
  DocumentKind,
  {
    name: string;
    Sheet: (props: { excerpt: string }) => React.ReactNode;
  }
> = {
  markdown: { name: "Markdown", Sheet: MarkdownSheet },
  html: { name: "HTML", Sheet: HtmlSheet },
  image: { name: "Image", Sheet: FileSheet },
  pdf: { name: "PDF", Sheet: FileSheet },
  "other-file": { name: "File", Sheet: FileSheet },
};

const kindIconVariants = cva(
  "flex shrink-0 items-center justify-center rounded-md border bg-background",
  {
    variants: {
      size: {
        card: "size-6",
        row: "size-7",
      },
    },
  },
);

type DocumentKindIconProps = {
  kind: DocumentKind;
  size: NonNullable<VariantProps<typeof kindIconVariants>["size"]>;
  className?: string;
};

type FileKindIconProps = {
  kind: FileIconKind;
  tone: "kind" | "muted" | "current";
  className?: string;
};

const TONES = {
  muted: "text-muted-foreground",
  current: "",
} as const;

function FileKindIcon({ kind, tone, className }: FileKindIconProps) {
  const { Icon, tint } = FILE_ICONS[kind];
  return (
    <Icon
      aria-hidden="true"
      data-slot="file-kind-icon"
      className={cn(tone === "kind" ? tint : TONES[tone], className)}
    />
  );
}

function DocumentKindIcon({ kind, size, className }: DocumentKindIconProps) {
  const { name } = KINDS[kind];
  const { tint } = FILE_ICONS[kind];
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      data-slot="document-kind-icon"
      className={cn(kindIconVariants({ size }), tint, className)}
    >
      <FileKindIcon kind={kind} tone="current" className="size-3.5" />
    </span>
  );
}

const documentFrameVariants = cva(
  "flex flex-col divide-y overflow-hidden rounded-lg border",
  {
    variants: {
      layout: {
        card: "h-full bg-card",
        list: "",
      },
    },
  },
);

type DocumentFrameProps = React.ComponentProps<"div"> &
  Required<VariantProps<typeof documentFrameVariants>>;

function DocumentFrame({ layout, className, ...props }: DocumentFrameProps) {
  return (
    <div
      data-slot="document-frame"
      className={cn(documentFrameVariants({ layout }), className)}
      {...props}
    />
  );
}

type DocumentThumbnailProps = {
  kind: DocumentKind;
  title: string;
  excerpt: string;
};

function DocumentThumbnail({ kind, title, excerpt }: DocumentThumbnailProps) {
  const fade = useId();
  const { Sheet } = KINDS[kind];
  return (
    <div
      data-slot="document-thumbnail"
      className="relative h-31 shrink-0 overflow-hidden bg-muted/50 px-4 pt-3.5"
    >
      <div className="h-full rounded-t-md border border-b-0 bg-background px-3.5 pt-3 shadow-xs">
        <div className="truncate text-thumbnail-title">{title}</div>
        <Sheet excerpt={excerpt} />
      </div>
      <svg
        aria-hidden="true"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-8 w-full text-card"
      >
        <defs>
          <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.9" />
          </linearGradient>
        </defs>
        <rect width="1" height="1" fill={`url(#${fade})`} />
      </svg>
    </div>
  );
}

export {
  DocumentFrame,
  DocumentKindIcon,
  DocumentThumbnail,
  type FileIconKind,
  FileKindIcon,
};
