# Deploy to Vercel (with Postgres)

The build runs `prisma migrate deploy`, so the database tables are created/updated automatically on every deploy.

## 1. Create the database (free)
Use **Neon** (Vercel dashboard → Storage → Create → Neon, or neon.tech). You need two connection strings:
- **Pooled** (host contains `-pooler`) → `DATABASE_URL`, and append `&pgbouncer=true`
- **Direct** (no `-pooler`) → `DIRECT_URL`

## 2. Import the project
Vercel → Add New → Project → import `SarbajitPbappy/QuizTaker`.
The code is on branch `claude/upbeat-pascal-f1r53v`: either merge it into your main branch, or set it as the **Production Branch** (Project → Settings → Git).

## 3. Environment variables (Project → Settings → Environment Variables)
| Name | Value |
|---|---|
| `DATABASE_URL` | pooled Postgres URL |
| `DIRECT_URL` | direct Postgres URL |
| `ADMIN_EMAIL` | super-admin login email (defaults to `MAIL_FROM`) |
| `ADMIN_PASSWORD` | initial super-admin password (change it after first login) |
| `CRON_SECRET` | any long random string: enables the daily cleanup job |
| `SESSION_SECRET` | long random string (e.g. `openssl rand -base64 48`) |
| `GEMINI_API_KEY` | Gemini API key from https://aistudio.google.com/apikey |
| `APP_URL` | your final URL, e.g. `https://quiztaker.vercel.app` (no trailing slash) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | SMTP login of `bappy.cse0640.c@diu.edu.bd` (app password) |

Optional: `MAIL_FROM`, `AI_MODEL` (default `gemini-3.5-flash-lite`; try `gemini-3.5-flash` for stricter grading), `ALLOWED_EMAIL_DOMAIN`.

**Gemini quota:** a Google AI Pro subscription does not raise Gemini *API* limits. Without billing the API runs on the free tier, whose daily/per-minute limits are low and may not cover 50 papers plus grading in one go. Enable billing on the key's Google Cloud project (pay-per-use, cheap for this workload) before the real exam.

## 4. Deploy, then verify
1. Open `/admin`, log in, check **Settings**: it must say "SMTP is configured".
2. Students → upload the student-list PDF.
3. Create the exam, press **Generate unique papers for all students**, then **Publish**.
4. Log in as a test student at `/` and take the exam end to end before the real session.

## Notes
- AI generation/grading calls can take 30–60 s. Routes request up to 300 s (`maxDuration`); this needs a plan/runtime that allows it (Vercel Fluid Compute, on by default for new projects). Always **pre-generate papers** before the exam so students never wait.
- Local development needs a Postgres too: put a local/Neon URL in `.env`, run `npx prisma migrate deploy`, then `npm run dev`.

## Upgrading an existing deployment to multi-admin
Push/deploy as usual: the build applies the new migration, keeps all students/exams, and enrolls every existing student in every existing exam.
Then log in at `/admin` with **email = `ADMIN_EMAIL` (or `MAIL_FROM`)** and your existing `ADMIN_PASSWORD`; existing exams are assigned to that super admin. Change the password under Account, then add teachers under Teachers. Add `CRON_SECRET` in Vercel so the cleanup job runs.
