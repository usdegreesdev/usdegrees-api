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

/**
 * usdusers.id is BIGINT, which node-postgres returns as a string ("4000")
 * even though our types say number. Normalise to a safe integer so the token
 * always carries a number, whichever form the caller holds.
 */
function toUserId(value: unknown): number | null {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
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
  const uid = toUserId(userId);
  if (uid === null) throw new Error("signReportDownloadToken: invalid userId");
  const payload: ReportDownloadTokenPayload = {
    reportRef: reportReferenceId,
    uid,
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
    // A numeric string is accepted so links already emailed (signed with the
    // BIGINT-as-string id) keep working.
    const userId = toUserId(payload.uid);
    if (userId === null) return null;
    return { reportId: payload.reportRef, userId };
  } catch {
    return null;
  }
}
