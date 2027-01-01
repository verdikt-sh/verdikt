import type { StoredBar } from "~/features/insights/lib/stored-bar";
import { formatStoredBytes } from "~/lib/format";

export function StoredBars({
  label,
  rows,
}: {
  label: string;
  rows: readonly StoredBar[];
}) {
  const most = Math.max(1, ...rows.map(({ bytes }) => bytes));
  return (
    <ul aria-label={label} className="text-item">
      {rows.map(({ key, name, bytes }) => (
        <li
          key={key}
          className="grid grid-cols-[2fr_3fr_4rem] items-center gap-2 py-1.5"
        >
          <span>{name}</span>
          <svg
            aria-hidden="true"
            width={`${String((bytes / most) * 100)}%`}
            className="block h-2 min-w-0.5 rounded-r-sm bg-primary"
          />
          <span className="text-right tabular-nums">
            {formatStoredBytes(bytes)}
          </span>
        </li>
      ))}
    </ul>
  );
}
