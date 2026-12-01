#!/usr/bin/env node
/**
 * Load the latest production backup into the LOCAL Docker database.
 *
 *   npm run db:refresh                      download the newest nightly dump from the server, then load it
 *   npm run db:refresh -- --file path.dump  load a dump you already have (skips the download)
 *
 * What it does:
 *   1. Downloads the newest /root/db-backups/us_degrees-*.dump from the server with scp
 *      (you may be asked for the server password) into .local-db/ (git-ignored).
 *   2. Starts the Docker database (docker compose up -d db) and waits until it is ready.
 *   3. Recreates the local database `us_degrees`, owned by a NON-superuser role `usdegrees`,
 *      exactly like production, so row-level security and permission problems show up
 *      locally instead of on the live site.
 *   4. Restores the dump and prints a short summary.
 *
 * It only ever writes to the local Docker database. Production is only read (scp download).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

const SERVER = process.env.USDEGREES_SERVER || "root@2.25.110.253";
const REMOTE_GLOB = "/root/db-backups/us_degrees-*.dump";
const CONTAINER = "usdegrees-db";
const DB = "us_degrees";
const APP_ROLE = "usdegrees";
const APP_PASSWORD = "usdegrees_local"; // local-only, matches .env.example
const LOCAL_DIR = path.resolve(".local-db");

function run(cmd, args, { capture = false, allowFail = false } = {}) {
  const r = spawnSync(cmd, args, {
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    shell: false,
  });
  if (r.error) {
    console.error(`\n✖ Could not run "${cmd}": ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0 && !allowFail) {
    console.error(`\n✖ "${cmd} ${args.join(" ")}" failed (exit ${r.status}).`);
    process.exit(r.status ?? 1);
  }
  return capture ? (r.stdout || "").trim() : r.status;
}

const psql = (sql, db = "postgres") =>
  run("docker", ["exec", CONTAINER, "psql", "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], {
    capture: true,
  });

function step(n, text) {
  console.log(`\n[${n}/5] ${text}`);
}

// ---------- 1. get the dump ----------
// Accept "--file x.dump" or just "x.dump" (PowerShell drops npm's "--", so
// "npm run db:refresh -- --file x" can arrive here as a bare path).
const args = process.argv.slice(2);
const fileArgIdx = args.indexOf("--file");
const fileGiven =
  fileArgIdx !== -1 ? args[fileArgIdx + 1] : args.find((a) => a.toLowerCase().endsWith(".dump"));
let dumpPath;
step(1, "Getting the backup");
if (fileGiven !== undefined) {
  dumpPath = path.resolve(fileGiven || "");
  if (!existsSync(dumpPath)) {
    console.error(`✖ File not found: ${dumpPath}`);
    process.exit(1);
  }
  console.log(`Using ${dumpPath}`);
} else {
  mkdirSync(LOCAL_DIR, { recursive: true });
  console.log(`Finding the newest backup on ${SERVER} (you may be asked for the server password)...`);
  const remote = run("ssh", [SERVER, `ls -1t ${REMOTE_GLOB} | head -n 1`], { capture: true });
  if (!remote.endsWith(".dump")) {
    console.error(`✖ No backup found on the server matching ${REMOTE_GLOB}`);
    process.exit(1);
  }
  dumpPath = path.join(LOCAL_DIR, "latest.dump");
  console.log(`Downloading ${remote} (password may be asked again)...`);
  // Relative target: on Windows, scp can read "D:\..." as a host named "D".
  run("scp", [`${SERVER}:${remote}`, path.relative(process.cwd(), dumpPath).split(path.sep).join("/")]);
}
const sizeMb = (statSync(dumpPath).size / 1024 / 1024).toFixed(1);
if (statSync(dumpPath).size === 0) {
  console.error("✖ The backup file is empty.");
  process.exit(1);
}
console.log(`Backup ready: ${sizeMb} MB`);

// ---------- 2. start docker db ----------
step(2, "Starting the local database (Docker)");
const dockerOk = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
if (!dockerOk) {
  console.error("✖ Docker is not running. Start Docker Desktop, wait until it says 'running', then try again.");
  process.exit(1);
}
run("docker", ["compose", "up", "-d", "--wait", "db"]);

// ---------- 3. recreate database ----------
step(3, `Recreating the local "${DB}" database`);
psql(`DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
    CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${APP_PASSWORD}';
  END IF;
END $$;`);
psql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB}' AND pid <> pg_backend_pid();`);
psql(`DROP DATABASE IF EXISTS ${DB};`);
psql(`CREATE DATABASE ${DB} OWNER ${APP_ROLE};`);
psql(`ALTER SCHEMA public OWNER TO ${APP_ROLE};`, DB);

// ---------- 4. restore ----------
step(4, "Restoring the backup (about a minute)");
run("docker", ["cp", dumpPath, `${CONTAINER}:/tmp/restore.dump`]);
const restoreStatus = run(
  "docker",
  [
    "exec", CONTAINER, "pg_restore",
    "-U", "postgres", "-d", DB,
    "--no-owner", "--no-privileges", `--role=${APP_ROLE}`,
    "/tmp/restore.dump",
  ],
  { allowFail: true },
);
run("docker", ["exec", CONTAINER, "rm", "-f", "/tmp/restore.dump"]);
psql(`ALTER DATABASE ${DB} SET search_path = public, extensions;`);

// ---------- 5. summary ----------
step(5, "Checking the result");
const tables = psql(`SELECT count(*) FROM pg_tables WHERE schemaname = 'public';`, DB);
const schools = psql(`SELECT count(*) FROM public.schools;`, DB);
console.log(`Tables in public: ${tables}`);
console.log(`Rows in schools: ${schools}`);

if (restoreStatus !== 0) {
  console.warn(
    "\n⚠ pg_restore reported errors (see above). If they are only about extensions or the\n" +
      "  'extensions' schema already existing, the data is fine. Anything else: ask for help.",
  );
}
console.log(
  `\n✔ Local database ready on 127.0.0.1:5433  (db ${DB}, user ${APP_ROLE}, password ${APP_PASSWORD})` +
    "\n  Your .env needs: DB_HOST=127.0.0.1  DB_PORT=5433  DB_NAME=us_degrees  DB_USER=usdegrees  DB_PASSWORD=usdegrees_local",
);
