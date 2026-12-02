import jwt, { SignOptions, VerifyOptions } from "jsonwebtoken";
import { REPORT_DOWNLOAD_TOKEN_SECRET as SECRET } from "../config/reportDownloadSecret";

/** Dashboard "Download" button: the URL is opened immediately, so keep it short. */
const DASHBOARD_EXPIRES_IN_SECONDS = 12 * 60;
/** Emailed links sit in an inbox; lifetime is configurable (hours). */
const DEFAULT_EMAIL_TTL_HOURS = 72;
const TOKEN_TYPE = "report_download";
const VERIFY_OPTIONS: VerifyOptions = { algorithms: ["HS256"] };

interface ReportDownloadTokenPayload {
  reportRef: string;
  /** usdusers.id of the owner — the download route re-checks ownership with it. */
  uid: number;
  type: typeof TOKEN_TYPE;
}

export interface ReportDownloadClaims {
  reportId: string;
  userId: number;
}

export function emailDownloadTtlSeconds(): number {
  const hours = Number.parseFloat(process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS ?? "");
  const h = Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_EMAIL_TTL_HOURS;
  return Math.round(h * 3600);
}

/**
 * Issue a single-purpose token authorizing download of one report's PDF by
 * its owner. Payload holds only ids (no email or other personal data).
 * Defaults to the short dashboard lifetime; pass `ttlSeconds` for email links.
 */
export function signReportDownloadToken(
  reportReferenceId: string,
  userId: number,
  ttlSeconds: number = DASHBOARD_EXPIRES_IN_SECONDS,
): { token: string; expiresAt: Date } {
  const payload: ReportDownloadTokenPayload = {
    reportRef: reportReferenceId,
    uid: userId,
    type: TOKEN_TYPE,
  };
  const options: SignOptions = { algorithm: "HS256", expiresIn: ttlSeconds };
  const token = jwt.sign(payload, SECRET, options);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  return { token, expiresAt };
}

/** Verify a download token; returns the report + owner it authorizes, or null if invalid/expired/tampered. */
export function verifyReportDownloadToken(token: string): ReportDownloadClaims | null {
  try {
    const payload = jwt.verify(token, SECRET, VERIFY_OPTIONS) as Partial<ReportDownloadTokenPayload>;
    if (payload.type !== TOKEN_TYPE) return null;
    if (typeof payload.reportRef !== "string" || !payload.reportRef) return null;
    // Tokens minted before owner binding have no uid: treat as invalid.
    if (typeof payload.uid !== "number" || !Number.isInteger(payload.uid)) return null;
    return { reportId: payload.reportRef, userId: payload.uid };
  } catch {
    return null;
  }
}
