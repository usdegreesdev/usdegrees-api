| Branch | Purpose |
|--------|---------|
| `develop` | Active development — all feature work happens here |
| `test`    | Staging environment — merged from develop. |
| `main`    | Production — merged from test only after passing QA. |

**Rules:**
- Never push directly to `test` or `main`
- `test → main` merge only after QA sign-off

---

## Scripts

```bash
npm run dev      # Start dev server with hot reload (ts-node + nodemon)
npm run build    # Compile TypeScript to dist/
npm start        # Run compiled output (production)
```

## Local Database (Docker)

On your computer the API uses its **own copy** of the production database, running in Docker. Nothing you do locally can change the live site.

| What | Value |
|------|-------|
| Where it runs | Docker container `usdegrees-db`, on `127.0.0.1:5433` |
| Database / user / password | `us_degrees` / `usdegrees` / `usdegrees_local` (local only, not a secret) |
| Where the data comes from | Last night's production backup on the server (`/root/db-backups/`) |
| Downloaded backup file | `.local-db/latest.dump` (git-ignored, never commit it) |

### First-time setup

**Step 1: Install and start Docker Desktop.** Wait until it says "Engine running".

**Step 2: Copy the example settings** (skip if you already have a `.env`):

```bash
cp .env.example .env
```

Then fill in the other values (JWT, Firebase, SMTP, ...) from your lead. The database lines are already correct for local use.

**Step 3: Download and load the data.**

```bash
npm run db:refresh
```

- It asks for the **server password** (up to twice: once to find the backup, once to download it). If you don't have server access, ask your lead for a `.dump` file and run `npm run db:refresh -- path/to/file.dump` instead.
- It takes 1–2 minutes. At the end it prints the number of tables and schools. If you see ✔ **Local database ready**, it worked.

**Step 4: Start the API.**

```bash
npm run dev
```

### Everyday commands

```bash
npm run db:up        # start the local database (after a reboot)
npm run db:down      # stop it (your data is kept)
npm run db:refresh   # throw away the local copy and load a fresh one from last night's backup
npm run db:psql      # open a SQL prompt on the local database
```

### Good to know

- **Broke your local data?** Run `npm run db:refresh`. You get a clean copy again.
- **Want newer data?** The server makes a new backup every night at 02:30 UTC. `db:refresh` always takes the newest one.
- The local copy contains real user details (emails, profiles). Don't share the `.dump` file or screenshots of user tables.
- **Never** put the production database password in your local `.env`.
- `Docker is not running` error: start Docker Desktop and try again.
- Port 5433 already in use: something else is running there. Stop it, or ask your lead.

---

## Deploying to Production

The API runs on our own server, behind https://launch.usdegrees.com. Pushing code to GitHub does **not** update the live API by itself. You have to run the deploy script on the server.

### How it works (in one minute)

| What | Where |
|------|-------|
| Server | `root@2.25.110.253` |
| Code on the server | `/var/www/usdegrees/api` (a normal Git checkout) |
| Branch that goes live | `main` |
| Process manager (PM2) app name | `usdegrees-api` |
| Production settings | `/var/www/usdegrees/api/.env` (on the server only, never in Git) |
| Deploy script | `/root/deploy-api.sh` |

The server runs the **compiled** code in `dist/`, not the TypeScript in `src/`. Pulling new code changes nothing until `dist/` is rebuilt and the app is restarted. The deploy script does both for you.

### Before you start

- Ask your lead to add your SSH key to the server. You can't deploy without it.
- Your changes must already be merged into `main` on GitHub (see the branch rules at the top of this file).
- Check that the code passes on your own machine first:

  ```bash
  npm ci
  npm test
  npm run build
  ```

  If any of these fail on your machine, they will fail on the server too. Fix them first.

### Step-by-step deploy

**Step 1: Merge your work into `main` and push it.**

```bash
git checkout main
git pull origin main
git merge test            # only after QA sign-off
git push origin main
```

**Step 2: Connect to the server.**

```bash
ssh root@2.25.110.253
```

**Step 3: Run the deploy script.**

```bash
/root/deploy-api.sh
```

It takes a minute or two. The API is down for a few seconds while it restarts. The script does this, in order:

1. Stops if someone has changed files directly on the server, or if `.env` is missing.
2. Pulls the latest `main` branch.
3. Installs packages (`npm ci`).
4. Backs up the current `dist/` build.
5. Compiles the new version (`npm run build`). **If it fails, it puts the old build back and stops.** The API stays up.
6. Restarts the app with PM2.
7. Calls `/health` to check that the API is working.
8. Prints the commit that is now live.

**Step 4: Read the last lines of the output.**

- It printed the live commit and exited normally: the deploy worked. Go to Step 5.
- It shows an **error**, or the health check failed: copy the full output and send it to your lead **immediately**. The site may not be able to load data.

**Step 5: Check that it works.**

1. Check the health endpoint. The port is in `.env` (`PORT`); the default is 8000.

   ```bash
   curl http://127.0.0.1:8000/health      # should print {"status":"ok"}
   ```

2. Open https://launch.usdegrees.com and load `/search` and `/compare`. If colleges and data show, the site is talking to the API correctly.
3. Check that the live commit is the one you pushed:

   ```bash
   cd /var/www/usdegrees/api && git log -1 --oneline
   ```

4. Check the logs for errors:

   ```bash
   pm2 logs usdegrees-api --lines 50 --nostream
   ```

**Step 6: Log out of the server.**

```bash
exit
```

### Useful commands on the server

```bash
pm2 list                                       # are the apps "online"?
pm2 logs usdegrees-api --lines 100 --nostream  # recent logs
pm2 restart usdegrees-api                      # restart without rebuilding
```

### Common problems

| Problem | What to do |
|---------|------------|
| Change doesn't show up | Did you push to `main` **and** run the script? Check `git log -1 --oneline` on the server. |
| Script says "local changes" | Someone edited files on the server. Don't delete them. Run `git status`, then ask your lead. |
| Build (`tsc`) fails on the server | Run `npm run build` on your machine. Fix the error, push again, and re-run the script. |
| New environment variable needed | Ask your lead to add it to `.env` on the server, then re-run the script. |
| Logs say `GEMINI_API_KEY ... not defined` | This is expected while the key isn't set. Reports still work, but with simpler summary text. |

### Rules

- **Never** edit code directly on the server. Change it in Git, push, then deploy.
- **Never** print, copy or commit `.env` or the Firebase credential files. They contain keys.
- **Never** run `npm audit fix --force` on the server.
- The GitHub Actions "Deploy API to VPS" workflow does **not** deploy to this server right now. Always use the script.
- The website is a separate repo (`US-DEGREE-WEB`) with its own deploy script (`/root/deploy-frontend.sh`). If your change also needs frontend changes, deploy that too.

---

## Key Technical Decisions

- **Service layer** separates all business logic from route handlers
- **Repository pattern** keeps all SQL in typed repository classes
- **Calculator functions** are pure and independently unit-testable
- **Zod schemas** validate all incoming requests at the route level
- **Response shape** is standardized across all endpoints — `{ data, meta, error }`
- **Heavy endpoints** (listing page, compare) use Redis-compatible caching
