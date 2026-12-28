type AgentIconProps = { path: string | null; className?: string };

export function AgentIcon({ path, className }: AgentIconProps) {
  return path === null ? null : (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={path} />
    </svg>
  );
}
