export function EmptyState() {
  return (
    <div className="empty-state">
      <svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect x="8" y="16" width="48" height="36" rx="3" stroke="var(--border-active)" strokeWidth="1.5" />
        <path d="M8 24h48" stroke="var(--border-active)" strokeWidth="1.5" />
        <circle cx="16" cy="20" r="2" fill="var(--text-dim)" />
        <circle cx="22" cy="20" r="2" fill="var(--text-dim)" />
        <circle cx="28" cy="20" r="2" fill="var(--text-dim)" />
        <path d="M24 38l6-6 4 4 6-8" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.5" />
        <circle cx="48" cy="44" r="8" fill="var(--bg)" stroke="var(--accent)" strokeWidth="1.5" opacity="0.6" />
        <path d="M48 41v3.5l2 2" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
      </svg>
      <p className="empty-title">No deployments yet</p>
      <p className="empty-sub">Paste a Git URL above and hit Deploy to get started.</p>
    </div>
  );
}
