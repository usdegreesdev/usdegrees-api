/**
 * Loads everything the "report is ready" email shows, as typed data
 * (rendering lives in reportReadyEmail.ts).
 *
 * Cost figures come from fetchTuitionDetail — the exact function the PDF's
 * Tuition & Costs page uses — and read the raw cost components, NOT the
 * schools[].sticker_price formatter field (which actually holds Scorecard
 * average cost of attendance under a "sticker" label).
 */
import * as fs from "fs";
import pool from "../../db/client";
import { fetchTuitionDetail } from "../services/payload/costs";
import { BRACKET_TO_LABEL, fetchNetPriceAndSector, type IncomeBracket } from "../services/payload/netPrice";
import { getReportPdfPath } from "../services/pdf.service";
import { loadDataVintage } from "../utils/dataVintage";
import { countPdfPages } from "../utils/pdfMeta";
import { emailDownloadTtlSeconds, signReportDownloadToken } from "../../utils/reportDownloadToken";
import { reportDashboardUrl, reportDownloadUrl } from "../../utils/reportLinks";
import { firstNameFrom, type ReportEmailCollege, type ReportEmailData } from "./reportReadyEmail";

/** The email's "data year": the Scorecard year of the cost figures it prints. */
const DATA_YEAR_METRICS = ["cost_of_attendance", "tuition_in_state"];

interface ReportRow {
  id: number;
  page_count: number | null;
  pdf_size: number | null;
  has_pdf: boolean;
  pdf_storage_path: string | null;
  display_name: string | null;
  email: string | null;
  preferred_degree_level: string | null;
  household_income_range: string | null;
  preferred_states: string[] | null;
}

export function programSummary(programs: string[]): string | null {
  if (programs.length === 0) return null;
  if (programs.length === 1) return programs[0];
  const n = programs.length - 1;
  return `${programs[0]} + ${n} more program${n === 1 ? "" : "s"}`;
}

/** "Public, 4-year" → "Public". Unknown → null. */
function controlFromSector(sector: string): "Public" | "Private" | null {
  if (sector.startsWith("Public")) return "Public";
  if (sector.startsWith("Private")) return "Private";
  return null;
}

/**
 * page_count / pdf_size for rows written before page_count existed: computed
 * from the stored PDF once, then saved back. Failures leave them null.
 */
async function backfillPdfMeta(row: ReportRow): Promise<{ pageCount: number | null; size: number | null }> {
  let pageCount = row.page_count;
  let size = row.pdf_size;
  if (pageCount != null && size != null) return { pageCount, size };

  try {
    let pdf: Buffer | null = null;
    if (row.has_pdf) {
      const r = await pool.query<{ pdf_data: Buffer }>("SELECT pdf_data FROM usdreports WHERE id = $1", [row.id]);
      pdf = r.rows[0]?.pdf_data ?? null;
    } else if (row.pdf_storage_path) {
      const p = getReportPdfPath(row.pdf_storage_path);
      if (fs.existsSync(p)) pdf = await fs.promises.readFile(p);
    }
    if (!pdf || pdf.length === 0) return { pageCount, size };

    size = size ?? pdf.length;
    pageCount = pageCount ?? (await countPdfPages(pdf));
    await pool.query(
      `UPDATE usdreports
          SET page_count = COALESCE(page_count, $2),
              pdf_size   = COALESCE(pdf_size, $3)
        WHERE id = $1`,
      [row.id, pageCount, size],
    );
  } catch (err) {
    console.warn(`report pdf meta backfill failed for report row ${row.id}`, err);
  }
  return { pageCount, size };
}

async function loadCollege(unitid: number, name: string, city: string | null, state: string | null): Promise<ReportEmailCollege> {
  const [tuition, np] = await Promise.all([
    fetchTuitionDetail(unitid, null),
    fetchNetPriceAndSector(unitid, null),
  ]);
  return {
    name,
    city,
    state,
    control: controlFromSector(np.sector),
    stickerInStateOnCampus: tuition.sticker_in_state_on_campus.published
      ? tuition.sticker_in_state_on_campus.total
      : null,
    avgCostOfAttendance: tuition.scorecard_avg_coa,
  };
}

/**
 * Everything the email needs for one report owned by `userId`.
 * Returns null when the report doesn't exist or isn't this user's.
 */
export async function buildReportEmailData(reportId: string, userId: number): Promise<ReportEmailData | null> {
  const { rows } = await pool.query<ReportRow>(
    `SELECT r.id, r.page_count, r.pdf_size, (r.pdf_data IS NOT NULL) AS has_pdf, r.pdf_storage_path,
            u.display_name, u.email, u.preferred_degree_level, u.household_income_range,
            COALESCE(
              (SELECT array_agg(s.state_code ORDER BY s.state_code) FROM usdusers_preferred_states s WHERE s.user_id = u.id),
              ARRAY[]::text[]
            ) AS preferred_states
       FROM usdreports r
       JOIN usdusers u ON u.id = r.user_id
      WHERE r.report_reference_id = $1 AND r.user_id = $2
      LIMIT 1`,
    [reportId, userId],
  );
  const row = rows[0];
  if (!row) return null;

  const collegesResult = await pool.query<{
    unitid: number;
    name: string;
    city: string | null;
    state: string | null;
    program_name: string | null;
  }>(
    `SELECT rc.unitid, s.name, s.city, s.state, rc.program_name
       FROM usdreport_colleges rc
       JOIN schools s ON s.unitid = rc.unitid
      WHERE rc.report_id = $1
      ORDER BY rc.display_order`,
    [row.id],
  );
  const compared = collegesResult.rows;

  const [firstTwo, meta, vintage] = await Promise.all([
    // Only the rows the email prints need cost lookups.
    Promise.all(compared.slice(0, 2).map((c) => loadCollege(Number(c.unitid), c.name, c.city, c.state))),
    backfillPdfMeta(row),
    loadDataVintage(pool),
  ]);
  const rest: ReportEmailCollege[] = compared.slice(2).map((c) => ({
    name: c.name,
    city: c.city,
    state: c.state,
    control: null,
    stickerInStateOnCampus: null,
    avgCostOfAttendance: null,
  }));

  // CIP titles end with "." and contain commas, so never comma-join them:
  // one program → its name; several → first + "+ N more programs".
  const programs = [
    ...new Set(
      compared
        .map((c) => c.program_name?.trim().replace(/\.+$/, ""))
        .filter((p): p is string => !!p),
    ),
  ];
  const bracket = row.household_income_range as IncomeBracket | null;
  const dataYear = DATA_YEAR_METRICS.map((m) => vintage.years[m]).find((y) => Number.isFinite(y)) ?? null;

  const { token } = signReportDownloadToken(reportId, userId, emailDownloadTtlSeconds());

  return {
    reportId,
    firstName: firstNameFrom(row.display_name, row.email),
    preferences: {
      program: programSummary(programs),
      credentialLevel: row.preferred_degree_level,
      incomeBracket: bracket && bracket in BRACKET_TO_LABEL ? BRACKET_TO_LABEL[bracket] : null,
      preferredStates: row.preferred_states ?? [],
    },
    colleges: [...firstTwo, ...rest],
    pageCount: meta.pageCount,
    fileSizeBytes: meta.size,
    dataYear,
    downloadUrl: reportDownloadUrl(reportId, token),
    dashboardUrl: reportDashboardUrl(reportId),
  };
}
