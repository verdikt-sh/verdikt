type ClaudeIconProps = { className?: string };

export function ClaudeIcon({ className }: ClaudeIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className={className}
    >
      <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M7.5 4.2l9 15.6M16.5 4.2l-9 15.6" />
    </svg>
  );
}
