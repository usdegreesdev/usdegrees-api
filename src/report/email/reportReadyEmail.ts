/**
 * "Your report is ready" email — typed data in, { subject, html, text } out.
 * Pure: no DB, no env, no clock. The data is loaded by buildReportEmailData
 * (reportEmailData.ts); this file only formats and renders it.
 *
 * Layout is table-based with inline CSS (Gmail web/mobile + Outlook), max
 * 600px, bulletproof <a> buttons. Every dynamic value goes through esc().
 */

export interface ReportEmailCollege {
  name: string;
  city: string | null;
  state: string | null;
  control: "Public" | "Private" | null;
  /** IPEDS sticker price, in-state tuition + living on campus (same sum the PDF prints). */
  stickerInStateOnCampus: number | null;
  /** College Scorecard average cost of attendance (COSTT4_A). */
  avgCostOfAttendance: number | null;
}

export interface ReportEmailPreferences {
  program: string | null;
  credentialLevel: string | null;
  incomeBracket: string | null;
  preferredStates: string[];
}

export interface ReportEmailData {
  reportId: string;
  firstName: string | null;
  preferences: ReportEmailPreferences;
  /** All compared colleges in the order the user compared them. */
  colleges: ReportEmailCollege[];
  pageCount: number | null;
  fileSizeBytes: number | null;
  dataYear: number | null;
  downloadUrl: string;
  dashboardUrl: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export const PREHEADER = "Sticker price and cost of attendance side by side.";
const MAX_ROWS = 2;
const NOT_REPORTED = "Not reported";

// ---------------------------------------------------------------- formatters

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** $24,310, or null when missing (caller renders "Not reported"). */
export function formatUsd(v: number | null | undefined): string | null {
  return v == null || !Number.isFinite(v) ? null : usd.format(v);
}

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip CR/LF so a college name can never inject an extra header line. */
function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim();
}

export function formatPages(n: number | null | undefined): string | null {
  if (n == null || !Number.isInteger(n) || n <= 0) return null;
  return n === 1 ? "1 page" : `${n} pages`;
}

const MB = 1024 * 1024;
/** 340 KB below 1 MB (no decimals), otherwise 1.2 MB. */
export function formatFileSize(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** "12 pages · 340 KB"; only the size if the page count is unknown; null if neither. */
export function pdfMetaLine(pages: number | null, bytes: number | null): string | null {
  const parts = [formatPages(pages), formatFileSize(bytes)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function buildSubject(colleges: Pick<ReportEmailCollege, "name">[]): string {
  const names = colleges.map((c) => oneLine(c.name));
  let who: string;
  if (names.length === 0) who = "colleges";
  else if (names.length === 1) who = names[0];
  else if (names.length === 2) who = `${names[0]} and ${names[1]}`;
  else who = `${names[0]}, ${names[1]} + ${names.length - 2} more`;
  return `Your comparison of ${who} is ready`;
}

/** First word of display_name; null if empty or it is just the email address. */
export function firstNameFrom(displayName: string | null, email: string | null): string | null {
  const name = displayName?.trim();
  if (!name || (email && name.toLowerCase() === email.toLowerCase()) || name.includes("@")) return null;
  return name.split(/\s+/)[0] || null;
}

export function greeting(firstName: string | null): string {
  const name = firstName?.trim();
  return name ? `Hi ${name}, your report is ready` : "Hi there, your report is ready";
}

/** Non-empty preference fragments, in display order. Empty array → omit the line. */
export function preferenceParts(p: ReportEmailPreferences): string[] {
  const parts: string[] = [];
  if (p.program?.trim()) parts.push(p.program.trim());
  if (p.credentialLevel?.trim()) parts.push(p.credentialLevel.trim());
  if (p.incomeBracket?.trim()) parts.push(`Household income ${p.incomeBracket.trim()}`);
  const states = p.preferredStates.map((s) => s.trim()).filter(Boolean);
  if (states.length) parts.push(`Preferred states: ${states.join(", ")}`);
  return parts;
}

export function moreCollegesLabel(totalColleges: number): string | null {
  const n = totalColleges - MAX_ROWS;
  if (n <= 0) return null;
  return n === 1 ? "+ 1 more college" : `+ ${n} more colleges`;
}

/** "Normal, AL · Public" — missing parts are left out. */
export function collegeSubline(c: ReportEmailCollege): string {
  const place = [c.city, c.state].filter((x) => x && String(x).trim()).join(", ");
  return [place, c.control].filter(Boolean).join(" · ");
}

export function footerText(dataYear: number | null, reportId: string): string {
  const year = dataYear != null && Number.isFinite(dataYear) ? ` (${dataYear})` : "";
  return `Data: College Scorecard and IPEDS${year}. For information only, not financial advice. Report ID ${reportId}`;
}

// ------------------------------------------------------------------ render

const C = {
  text: "#1f2937",
  muted: "#6b7280",
  border: "#e5e7eb",
  headBg: "#f9fafb",
  primary: "#2563eb",
  bg: "#f3f4f6",
};
const FONT = "Arial, Helvetica, sans-serif";

function moneyCell(v: number | null): string {
  const f = formatUsd(v);
  return f
    ? `<span style="color:${C.text};font-weight:bold;">${esc(f)}</span>`
    : `<span style="color:${C.muted};">${NOT_REPORTED}</span>`;
}

function button(href: string, label: string, primary: boolean): string {
  const bg = primary ? C.primary : "#ffffff";
  const fg = primary ? "#ffffff" : C.primary;
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:separate;">
  <tr><td align="center" bgcolor="${bg}" style="background-color:${bg};border:2px solid ${C.primary};border-radius:6px;mso-padding-alt:12px 8px;">
    <a href="${esc(href)}" target="_blank" style="display:block;padding:12px 8px;font-family:${FONT};font-size:15px;font-weight:bold;line-height:20px;color:${fg};text-decoration:none;border-radius:6px;">${esc(label)}</a>
  </td></tr></table>`;
}

export function renderReportReadyEmail(d: ReportEmailData): RenderedEmail {
  const subject = buildSubject(d.colleges);
  const hello = greeting(d.firstName);
  const prefs = preferenceParts(d.preferences);
  const rows = d.colleges.slice(0, MAX_ROWS);
  const more = moreCollegesLabel(d.colleges.length);
  const meta = pdfMetaLine(d.pageCount, d.fileSizeBytes);
  const footer = footerText(d.dataYear, d.reportId);

  const th = `padding:10px 12px;border-bottom:1px solid ${C.border};background-color:${C.headBg};font-family:${FONT};font-size:12px;line-height:16px;color:${C.muted};font-weight:bold;text-align:left;vertical-align:bottom;`;
  const td = `padding:12px;border-bottom:1px solid ${C.border};font-family:${FONT};font-size:14px;line-height:20px;color:${C.text};vertical-align:top;`;

  const collegeRows = rows
    .map((c) => {
      const sub = collegeSubline(c);
      return `<tr>
  <td style="${td}"><span style="font-weight:bold;">${esc(c.name)}</span>${sub ? `<br><span style="font-size:12px;line-height:18px;color:${C.muted};">${esc(sub)}</span>` : ""}</td>
  <td style="${td}text-align:right;white-space:nowrap;">${moneyCell(c.stickerInStateOnCampus)}</td>
  <td style="${td}text-align:right;white-space:nowrap;">${moneyCell(c.avgCostOfAttendance)}</td>
</tr>`;
    })
    .join("\n");

  const moreRow = more
    ? `<tr><td colspan="3" style="${td}color:${C.muted};text-align:center;">${esc(more)}</td></tr>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<title>${esc(subject)}</title>
<!--[if mso]><style>table,td{font-family:Arial,Helvetica,sans-serif !important;}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(PREHEADER)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="${C.bg}" style="background-color:${C.bg};">
<tr><td align="center" style="padding:24px 12px;">
  <!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="600"><tr><td><![endif]-->
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="#ffffff" style="max-width:600px;background-color:#ffffff;border:1px solid ${C.border};border-radius:8px;">
    <tr><td style="padding:28px 24px 8px 24px;font-family:${FONT};">
      <h1 style="margin:0;font-family:${FONT};font-size:22px;line-height:30px;color:${C.text};font-weight:bold;">${esc(hello)}</h1>
      ${prefs.length ? `<p style="margin:8px 0 0 0;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};">Based on: ${esc(prefs.join(" · "))}</p>` : ""}
    </td></tr>
    <tr><td style="padding:16px 24px 0 24px;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid ${C.border};border-collapse:collapse;">
        <tr>
          <th scope="col" style="${th}">College</th>
          <th scope="col" style="${th}text-align:right;">Sticker price<br>(in-state, on campus)</th>
          <th scope="col" style="${th}text-align:right;">Avg. cost of<br>attendance</th>
        </tr>
${collegeRows}
${moreRow}
      </table>
    </td></tr>
    <tr><td style="padding:24px 24px 0 24px;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
          <td width="50%" valign="top" style="padding-right:6px;">${button(d.downloadUrl, "Download PDF", true)}</td>
          <td width="50%" valign="top" style="padding-left:6px;">${button(d.dashboardUrl, "View in dashboard", false)}</td>
        </tr>
      </table>
    </td></tr>
    ${meta ? `<tr><td style="padding:10px 24px 0 24px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">${esc(meta)}</td></tr>` : ""}
    <tr><td style="padding:24px 24px 24px 24px;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr>
        <td style="border-top:1px solid ${C.border};padding-top:14px;font-family:${FONT};font-size:11px;line-height:16px;color:${C.muted};">${esc(footer)}</td>
      </tr></table>
    </td></tr>
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const money = (v: number | null) => formatUsd(v) ?? NOT_REPORTED;
  const lines: string[] = [hello, ""];
  if (prefs.length) lines.push(`Based on: ${prefs.join(" · ")}`, "");
  for (const c of rows) {
    const sub = collegeSubline(c);
    lines.push(sub ? `${c.name} (${sub})` : c.name);
    lines.push(`  Sticker price (in-state, on campus): ${money(c.stickerInStateOnCampus)}`);
    lines.push(`  Avg. cost of attendance: ${money(c.avgCostOfAttendance)}`);
    lines.push("");
  }
  if (more) lines.push(more, "");
  lines.push(`Download PDF: ${d.downloadUrl}`);
  lines.push(`View in dashboard: ${d.dashboardUrl}`);
  if (meta) lines.push("", meta);
  lines.push("", "----", footer);

  return { subject, html, text: lines.join("\n") };
}
