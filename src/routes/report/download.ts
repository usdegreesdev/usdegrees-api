import { Router, Response } from "express";
import * as fs from "fs";
import {
  getReportPdfPath,
} from "../../report/services/pdf.service";
import { getReportPdfSourceForOwner } from "../../report/services/reportHistory.service";
import { verifyReportDownloadToken } from "../../utils/reportDownloadToken";
import { reportDashboardUrl, reportsDashboardUrl } from "../../utils/reportLinks";
import { reportDownloadRateLimit } from "../../middleware/rateLimit";
import { sendInternalError } from "../../utils/apiError";
import { ApiError, toParamString } from "./shared";

const router = Router();

// Same shape as report_reference_id (12 uppercase hex chars today); anything
// else is never echoed into a redirect URL.
const REPORT_ID_RE = /^[A-Za-z0-9]{1,64}$/;

/**
 * GET /report/:reportId/download?token=…
 *
 * Opened from email in a browser with no app session, so the signed token is
 * the only credential. It must be valid, name this reportId, and the report
 * must belong to the user it names. Any failure → 302 to the dashboard, where
 * the user can log in and download — never a raw error page.
 */
router.get(
  "/:reportId/download",
  reportDownloadRateLimit,
  async (req, res: Response<Buffer | ApiError | void>) => {
    const reportId = toParamString(req.params.reportId);
    const fallback = REPORT_ID_RE.test(reportId)
      ? reportDashboardUrl(reportId)
      : reportsDashboardUrl();

    try {
      const token = req.query.token;
      const claims = typeof token === "string" && token ? verifyReportDownloadToken(token) : null;
      if (!claims || claims.reportId !== reportId) {
        return res.redirect(302, fallback);
      }

      const source = await getReportPdfSourceForOwner(reportId, claims.userId);
      if (!source) {
        return res.redirect(302, fallback);
      }

      const filename = `report-${reportId}.pdf`;
      res.setHeader("Cache-Control", "private, no-store");

      if (source.pdfData && source.pdfData.length > 0) {
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Length", String(source.pdfData.length));
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.send(source.pdfData);
      }

      // Keep serving reports created before PDFs were stored in the database.
      if (source.pdfStoragePath) {
        const absolutePath = getReportPdfPath(source.pdfStoragePath);
        if (fs.existsSync(absolutePath)) {
          return res.download(absolutePath, filename);
        }
      }

      // No file (e.g. generation flagged / incomplete): dashboard explains it.
      res.removeHeader("Cache-Control");
      return res.redirect(302, fallback);
    } catch (error) {
      return sendInternalError(req, res, error, "report");
    }
  },
);

export default router;
