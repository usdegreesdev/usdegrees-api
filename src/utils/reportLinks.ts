/** URLs for a report: the signed API download link and the dashboard deep link. No domains are hardcoded. */

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Public base URL of this API (what the browser hits for /report/:id/download). */
export function publicApiBaseUrl(): string {
  return trimSlash(process.env.PUBLIC_APP_URL || "http://localhost:8000");
}

/** Public base URL of the Next.js site. FRONTEND_BASE_URL, else the older FRONTEND_URL. */
export function frontendBaseUrl(): string {
  return trimSlash(
    process.env.FRONTEND_BASE_URL || process.env.FRONTEND_URL || "http://localhost:3000",
  );
}

export function reportDownloadUrl(reportId: string, token: string): string {
  return `${publicApiBaseUrl()}/report/${encodeURIComponent(reportId)}/download?token=${encodeURIComponent(token)}`;
}

/**
 * Profile Reports section with this report pre-selected. Never expires.
 * `#reports_section` makes the collapsible card open itself (useCollapsible).
 */
export function reportDashboardUrl(reportId: string): string {
  return `${frontendBaseUrl()}/profile?report=${encodeURIComponent(reportId)}#reports_section`;
}

/** Dashboard Reports section without a report selected (for malformed ids). */
export function reportsDashboardUrl(): string {
  return `${frontendBaseUrl()}/profile#reports_section`;
}
