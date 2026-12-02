import test from "node:test";
import assert from "node:assert/strict";

process.env.REPORT_DOWNLOAD_TOKEN_SECRET ||= "test-report-download-secret";

// Required after the env is set: the secret is read at module load.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tok = require("./reportDownloadToken") as typeof import("./reportDownloadToken");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jwt = require("jsonwebtoken") as typeof import("jsonwebtoken");

test("round-trips report id and owner", () => {
  const { token } = tok.signReportDownloadToken("ABC123", 42, 60);
  assert.deepEqual(tok.verifyReportDownloadToken(token), { reportId: "ABC123", userId: 42 });
});

test("tampered token is rejected", () => {
  const { token } = tok.signReportDownloadToken("ABC123", 42, 60);
  const [h, p, s] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ reportRef: "OTHER1", uid: 7, type: "report_download" })).toString("base64url");
  assert.equal(tok.verifyReportDownloadToken(`${h}.${forged}.${s}`), null);
  assert.equal(tok.verifyReportDownloadToken(`${h}.${p}.${s.slice(0, -2)}xx`), null);
});

test("expired token is rejected", () => {
  const token = jwt.sign(
    { reportRef: "ABC123", uid: 42, type: "report_download", exp: Math.floor(Date.now() / 1000) - 10 },
    process.env.REPORT_DOWNLOAD_TOKEN_SECRET!,
    { algorithm: "HS256" },
  );
  assert.equal(tok.verifyReportDownloadToken(token), null);
});

test("legacy token without owner is rejected", () => {
  const token = jwt.sign({ reportRef: "ABC123", type: "report_download" }, process.env.REPORT_DOWNLOAD_TOKEN_SECRET!, {
    algorithm: "HS256",
    expiresIn: 60,
  });
  assert.equal(tok.verifyReportDownloadToken(token), null);
});

test("email TTL from env, default 72h", () => {
  const prev = process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS;
  delete process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS;
  assert.equal(tok.emailDownloadTtlSeconds(), 72 * 3600);
  process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS = "24";
  assert.equal(tok.emailDownloadTtlSeconds(), 24 * 3600);
  process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS = "junk";
  assert.equal(tok.emailDownloadTtlSeconds(), 72 * 3600);
  if (prev === undefined) delete process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS;
  else process.env.REPORT_DOWNLOAD_TOKEN_TTL_HOURS = prev;
});

test("BIGINT ids arrive as strings from pg: signed and verified as numbers", () => {
  const { token } = tok.signReportDownloadToken("ABC123", "4000" as unknown as number, 60);
  assert.deepEqual(tok.verifyReportDownloadToken(token), { reportId: "ABC123", userId: 4000 });
  // A link already emailed with uid as a string still works.
  const legacy = jwt.sign({ reportRef: "ABC123", uid: "4000", type: "report_download" }, process.env.REPORT_DOWNLOAD_TOKEN_SECRET!, {
    algorithm: "HS256",
    expiresIn: 60,
  });
  assert.deepEqual(tok.verifyReportDownloadToken(legacy), { reportId: "ABC123", userId: 4000 });
  assert.throws(() => tok.signReportDownloadToken("ABC123", "abc" as unknown as number, 60));
});
