# Moving to a new database without losing any data

The app uses PostgreSQL, so a new PostgreSQL database is a drop-in replacement: **no code changes**, only two
environment variables change. Your data is copied, then **proven identical** (every table, every row) before you switch.
The old database is never modified or deleted, so you can go back at any moment.

## 1. Choose the new database

Pick a managed PostgreSQL that gives you all of these (they matter more than the brand):

| Need | Why it matters for live quizzes |
|---|---|
| **Singapore region** (`ap-southeast-1`) | Your site runs in Singapore (`vercel.json` → `sin1`). Every query pays the distance between site and database. |
| **Always-on (no "scale to zero" / pause)** | A sleeping database needs seconds to wake up: the first students of a quiz wait. |
| **Connection pooler** | Hundreds of simultaneous students must not open hundreds of database connections. |
| **Automatic backups / point-in-time restore** | A safety net on top of the backup scripts below. |

Good fits: **Supabase (Pro plan, Singapore)**, **Neon (paid plan, Singapore, scale-to-zero turned off)**, or AWS RDS /
DigitalOcean managed Postgres in Singapore. Free plans are fine for testing but typically sleep or pause; check each
provider's current plan limits before a real exam. Firebase and MongoDB are not recommended here: every query in the
app is written for SQL, so switching means rewriting and re-testing all of it, which is the riskiest thing you can do
to data you cannot lose.

Create the project, then copy **two** connection strings from its dashboard:

* **Direct** connection (port 5432, no pooler) → used for migrations and for copying data.
* **Pooled** connection (the provider's "transaction pooler") → used by the website.

## 2. Prepare your computer (one time)

Install the PostgreSQL client tools, **version at least that of your current database** (check with
`select version();`; Neon is usually 16 or 17): macOS `brew install postgresql@17`, Windows: the official installer
(tick "Command Line Tools"). Then `git clone` this repository and open a terminal in it.

## 3. Pick a quiet time and pause the site

No exam running. In Vercel → Settings → Environment Variables add `MAINTENANCE` = `1`, then redeploy.
Every page now says "back in a few minutes" (health check stays up), so nothing can be saved to the old database
while you copy it.

## 4. Copy and verify

```bash
OLD_DATABASE_URL="<current DIRECT url>" NEW_DATABASE_URL="<new DIRECT url>" bash scripts/db-copy.sh
```

It refuses to run unless the new database is empty. It must end with **`VERIFIED: the new database is an exact copy`**
and every table must say `identical`. If anything says `MISMATCH`, stop: nothing has been switched yet and nothing was lost.
You can re-check at any time with `bash scripts/db-verify.sh` (same two variables).

## 4b. Supabase only: close the public API (required)

Supabase publishes every table in the `public` schema through a web API that anyone with the project's public key
can call. Without this step your student names, emails, answer keys and webcam photos would be readable by them.
In Supabase → **SQL Editor** → New query, paste the whole of `scripts/supabase-lockdown.sql`, run it, and check that
every table in the result shows `true`. The app is not affected (it connects directly, not through that API).
Run it again after any future migration that adds tables. The Supabase API keys (`sb_publishable_...`, `sb_secret_...`)
are **not used by this app**: never put them in Vercel or in git, and revoke any that were shared.

## 5. Switch

In Vercel set:

* `DATABASE_URL` = the new **pooled** URL, with these options on the end: `?pgbouncer=true&connection_limit=5&pool_timeout=20`
  (if the URL already has a `?`, join with `&`)
* `DIRECT_URL` = the new **direct** URL

Delete `MAINTENANCE`, then redeploy. The build runs `prisma migrate deploy`, which must say *No pending migrations*.

## 6. Check it worked

Open `/admin`, log in (same account and password; they were copied), check the student and exam counts, open one
exam's results, and open `/api/health` (must show `"ok":true`). Then try a student login.

## 7. Keep the old database, and roll back if needed

Do **not** delete the old database for at least 30 days. To go back, set `DATABASE_URL` / `DIRECT_URL` to the old values
and redeploy. (Anything saved on the new database after the switch would then be missing, so decide quickly.)

---

## Backups from now on

```bash
DATABASE_URL="<DIRECT url>" npm run db:backup          # writes backups/quiztaker-<date>.dump (restorable file)
NEW_DATABASE_URL="<empty db DIRECT url>" npm run db:restore -- backups/quiztaker-<date>.dump
```

Take one **before every exam day** and **before any deployment that adds a migration**, keep the files somewhere
other than the database provider, and treat them as private: they contain student names, emails and webcam photos.
`db:restore` was tested to produce a database identical to the original.

## Keeping it fast (checklist)

1. **Same region everywhere**: database in Singapore, `vercel.json` has `"regions": ["sin1"]`. A database in another
   continent adds roughly a quarter of a second to *every* query.
2. **Pooled URL for the website** (`pgbouncer=true&connection_limit=5`), direct URL only for migrations and copies.
3. **No sleeping database during exams**: use a plan without scale-to-zero, or point a free uptime monitor
   (e.g. UptimeRobot, every 5 minutes) at `https://<your-site>/api/health`, which keeps it warm.
4. **Generate every paper before the exam** (Manage → Generate papers) and use *Publish* only when students are ready.
5. **Test with load before the real exam**: `npm run test:load` against a *test* copy of the site
   (100 students, heartbeats, violations, photos, submit; it prints response times and fails if any request errors or
   the heartbeat p95 exceeds 1 second).
6. If something is slow, look at *Vercel → Logs* for the duration of `/api/attempt/...` requests and at the database
   provider's dashboard (connections, CPU). Heartbeats should take tens of milliseconds, not seconds.
7. Previews never touch the database structure: the build skips migrations on Vercel *preview* deployments.
   For extra safety give Preview its own small database.
