import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSubject,
  firstNameFrom,
  formatFileSize,
  formatUsd,
  pdfMetaLine,
  renderReportReadyEmail,
  type ReportEmailCollege,
  type ReportEmailData,
} from "./reportReadyEmail";

const college = (name: string, over: Partial<ReportEmailCollege> = {}): ReportEmailCollege => ({
  name,
  city: "Normal",
  state: "AL",
  control: "Public",
  stickerInStateOnCampus: 28716,
  avgCostOfAttendance: 27732,
  ...over,
});

const base = (over: Partial<ReportEmailData> = {}): ReportEmailData => ({
  reportId: "1BE4664B208F",
  firstName: "Sam",
  preferences: { program: "Computer Science", credentialLevel: "Bachelor's Degree", incomeBracket: "$48,001 – $75,000", preferredStates: ["AL", "CA"] },
  colleges: [college("Alpha U"), college("Beta College")],
  pageCount: 12,
  fileSizeBytes: 348_160,
  dataYear: 2025,
  downloadUrl: "https://api.example.test/report/1BE4664B208F/download?token=abc&x=1",
  dashboardUrl: "https://web.example.test/profile?report=1BE4664B208F#reports_section",
  ...over,
});

const names = (n: number) => Array.from({ length: n }, (_, i) => college(`College ${i + 1}`));

test("subject: 1, 2 and >2 colleges", () => {
  assert.equal(buildSubject(names(1)), "Your comparison of College 1 is ready");
  assert.equal(buildSubject(names(2)), "Your comparison of College 1 and College 2 is ready");
  assert.equal(buildSubject(names(5)), "Your comparison of College 1, College 2 + 3 more is ready");
});

test("2 colleges → 2 rows, no '+ more' row", () => {
  const { html, text } = renderReportReadyEmail(base());
  assert.equal((html.match(/<tr>\s*<td style="padding:12px;/g) ?? []).length, 2);
  assert.doesNotMatch(html, /more college/);
  assert.doesNotMatch(text, /more college/);
});

test("5 colleges → 2 rows + '+ 3 more colleges'; 3 → '+ 1 more college'", () => {
  const five = renderReportReadyEmail(base({ colleges: names(5) }));
  assert.match(five.html, /\+ 3 more colleges/);
  assert.doesNotMatch(five.html, /College 3/);
  assert.match(five.text, /\+ 3 more colleges/);
  const three = renderReportReadyEmail(base({ colleges: names(3) }));
  assert.match(three.html, /\+ 1 more college</);
  assert.match(three.text, /\+ 1 more college$/m);
});

test("currency is US-grouped, missing → Not reported", () => {
  assert.equal(formatUsd(24310), "$24,310");
  assert.equal(formatUsd(1234567), "$1,234,567"); // not lakh-style 12,34,567
  assert.equal(formatUsd(null), null);
  const { html, text } = renderReportReadyEmail(
    base({ colleges: [college("A", { stickerInStateOnCampus: null }), college("B", { avgCostOfAttendance: 24310 })] }),
  );
  assert.match(html, /Not reported/);
  assert.match(html, /\$24,310/);
  assert.match(text, /Sticker price \(in-state, on campus\): Not reported/);
});

test("meta line: pages + size only, size-only fallback, KB/MB rules", () => {
  assert.equal(formatFileSize(348_160), "340 KB");
  assert.equal(formatFileSize(1_258_291), "1.2 MB");
  assert.equal(pdfMetaLine(1, 2048), "1 page · 2 KB");
  assert.equal(pdfMetaLine(null, 2048), "2 KB");
  const { html } = renderReportReadyEmail(base());
  assert.match(html, />12 pages · 340 KB</);
  assert.doesNotMatch(html, /expire/i);
  assert.doesNotMatch(html, /Created/);
});

test("footer has data year and report id; year omitted when unknown", () => {
  const { html, text } = renderReportReadyEmail(base());
  const footer = "Data: College Scorecard and IPEDS (2025). For information only, not financial advice. Report ID 1BE4664B208F";
  assert.ok(html.includes(footer));
  assert.ok(text.includes(footer));
  assert.match(renderReportReadyEmail(base({ dataYear: null })).text, /IPEDS\. For information/);
});

test("greeting falls back; empty preferences drop the context line", () => {
  const r = renderReportReadyEmail(
    base({ firstName: null, preferences: { program: null, credentialLevel: "", incomeBracket: null, preferredStates: [] } }),
  );
  assert.match(r.html, /Hi there, your report is ready/);
  assert.doesNotMatch(r.html, /Based on/);
  assert.match(renderReportReadyEmail(base()).html, /Based on: Computer Science · Bachelor&#39;s Degree · Household income \$48,001 – \$75,000 · Preferred states: AL, CA/);
});

test("dynamic values are HTML-escaped; URLs in attributes are escaped", () => {
  const r = renderReportReadyEmail(base({ firstName: "<b>x</b>", colleges: [college(`A&M "<script>"`), college("B")] }));
  assert.doesNotMatch(r.html, /<script>|<b>x<\/b>/);
  assert.match(r.html, /A&amp;M &quot;&lt;script&gt;&quot;/);
  assert.match(r.html, /href="https:\/\/api\.example\.test\/report\/1BE4664B208F\/download\?token=abc&amp;x=1"/);
});

test("plain text writes out both URLs; buttons are <a>, not <button>", () => {
  const r = renderReportReadyEmail(base());
  assert.match(r.text, /Download PDF: https:\/\/api\.example\.test\/report\/1BE4664B208F\/download\?token=abc&x=1/);
  assert.match(r.text, /View in dashboard: https:\/\/web\.example\.test\/profile\?report=1BE4664B208F#reports_section/);
  assert.doesNotMatch(r.html, /<button/);
  assert.match(r.html, /Sticker price and cost of attendance side by side\./);
});

test("subject strips newlines from college names", () => {
  assert.equal(buildSubject([college("A\r\nBcc: x"), college("B")]), "Your comparison of A Bcc: x and B is ready");
});

test("firstNameFrom", () => {
  assert.equal(firstNameFrom("Sam Lee", "s@x.com"), "Sam");
  assert.equal(firstNameFrom("s@x.com", "s@x.com"), null);
  assert.equal(firstNameFrom("  ", null), null);
});
