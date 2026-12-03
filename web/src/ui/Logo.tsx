/** The app's mark: a ledger page with a paid dot. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <rect x="3" y="3" width="42" height="42" rx="13" fill="#2452A3" />
      <path d="M15 17h18M15 24h18M15 31h10" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
      <circle cx="32" cy="31" r="2.6" fill="#9DBBFF" />
    </svg>
  );
}
