export function NotifierName({ name }: { name: string }) {
  return (
    <span title={name} className="min-w-0 truncate font-mono text-row">
      {name}
    </span>
  );
}
