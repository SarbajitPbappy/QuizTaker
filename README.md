# QuizTaker

AI-generated, AI-graded, proctored quizzes. Every student gets a different paper; login is by student ID (plus an emailed code if enabled).

## Run locally
Needs Node 20+ and Docker (or any Postgres).
```bash
git clone https://github.com/SarbajitPbappy/QuizTaker.git && cd QuizTaker
git checkout claude/upbeat-pascal-f1r53v
docker compose up -d                 # local Postgres
cp .env.local.example .env           # then put your GEMINI_API_KEY in .env
npm install
npx prisma migrate deploy            # creates the tables
npm run dev                          # http://localhost:3000  (admin: /admin, password from .env)
```
With `SMTP_HOST` empty, login PINs and exam links are printed in the terminal running `npm run dev` instead of being emailed. For real email, see below.

### What you must provide (`.env`)
| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password for `/admin` |
| `SESSION_SECRET` | Long random string; signs cookies and hashes OTP codes |
| `GEMINI_API_KEY` | Google Gemini API key (question generation + grading), from https://aistudio.google.com/apikey. `AI_MODEL` defaults to `gemini-3.5-flash-lite` (try `gemini-3.5-flash` for stronger grading); if a model is retired the app falls back to others automatically. A Google AI Pro subscription does not include API quota: the free API tier has low limits, so enable billing before the real exam. |
| `APP_URL` | Public site URL used in emailed exam links |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | SMTP login of the sender mailbox. All mail is sent from `bappy.cse0640.c@diu.edu.bd` (`MAIL_FROM`, also editable in Admin → Settings). Use that mailbox's app password. Without `SMTP_HOST`, mail is only logged (dev mode). |
| `DATABASE_URL`, `DIRECT_URL` | PostgreSQL (pooled / direct). See `DEPLOY.md` for the Vercel deployment steps. |

## Accounts and roles
- **Super admin**: supervises everything: invites and manages teachers, global settings (email on/off, sender, site URL), the audit log, and sees every section, exam, result and photo. A super admin does **not** run classes: they cannot create exams or upload class lists (teachers do that). To run an exam yourself, invite a separate teacher account with another email.
- **Teacher**: creates and runs their own exams, uploads their own class lists, enrolls students, grades and reviews; sees only their own students, exams, results and webcam photos.
- **Invitations**: a super admin invites a teacher by email (Teachers tab). The teacher receives a one-time code and a link and chooses their own password; nobody else ever knows it. Codes work once, expire (invitation 48 h, reset 2 h), and are locked after 5 wrong guesses. "Forgot password?" on the login page emails a reset code; a super admin can also resend an invitation or send a reset code. **Email (SMTP) must be configured** for this to work.
- **Emails to students come from the teacher.** In the Account tab a teacher connects their own mailbox with a Google **app password** (Google account → Security → 2-Step Verification → App passwords). The password is tested with a real email to the teacher before it is saved, stored encrypted (key from `MAIL_SECRET_KEY`, or derived from `SESSION_SECRET`: if that secret changes, teachers must re-enter their password) and never shown again. Then exam links and login PINs of that teacher's students are sent from the teacher's own address: PINs use the exam's teacher when the student used the exam link, otherwise the one teacher whose list the student is on. Without a connected mailbox (or if it stops working) mail goes from the site's mailbox with the teacher's name and Reply-To, so students always receive their PIN. Teacher invitations and password resets always use the site's mailbox. Requires `SMTP_HOST`. If the school's IT disables app passwords for an account, that teacher stays on the fallback. Test with `npm run test:mail` (starts a fake SMTP server that requires logins).
- First start: the super admin is created from `ADMIN_EMAIL` + `ADMIN_PASSWORD`; change that password in the Account tab.
- **Sections**: every class list is uploaded (or students are added) into a named **section** such as `67 B`, chosen by the teacher. Super admins see a **sections overview** (teacher, section, number of students and exams) and open one section at a time instead of one giant list; **Move** hands a section (optionally with its exams) to another teacher, and **Assign** gives students that are on nobody's list to a teacher. **Every exam must be created for one of the teacher's own sections** (a dropdown of the sections they have uploaded; a teacher with no sections yet is asked to upload a class list first), and a whole section can be enrolled into the exam with one click.
- **Each teacher has a private student list.** A teacher only ever sees, searches, edits and enrolls students from their own list. A student is one account (one login by ID); if two teachers teach the same student, both lists point to that one record. Linking an ID that already exists requires the correct name (so IDs cannot be guessed to read other teachers' students), a shared student can only be edited by a super admin (a teacher can still change their own section label), and a teacher's "Remove" only removes the student from their own list and exams.
- Each exam has its own **enrolled** list. Students are always taken from the **exam owner's** list. A student only sees exams they are enrolled in. A super admin can transfer an exam to another teacher.

## Deleting (by role)
Every delete asks for a typed confirmation and is written to the audit log (the audit log itself cannot be deleted).
| | Teacher | Super admin |
|---|---|---|
| Exam (with all papers, answers, results, photos) | own exams, type the title | any exam, type the title |
| Student | **Remove** from their own list and exams (results are kept) | **Delete** everywhere (type the student ID) |
| Section | own sections (not while it has exams); students are only taken off the list | any teacher's section, same rules |
| A student's attempt / webcam photos | on their own exams | on any exam |
| Teacher account | no | yes, once the teacher owns no exams and has no students (move them first); super admin accounts cannot be deleted this way |

## Workflow
1. **Settings** – toggle *Email enabled*. Off: ID-only login. On: students with an email get an emailed 6-digit code at login and an exam link; students without an email still log in by ID.
2. **Students** – upload the teacher-portal student-list **PDF** (lines like `263-10-051 Name`) or a CSV/XLSX with `id,name,email`. Students without an email register one themselves at first login: ID → enter a university email, or a personal one if they have none → temporary PIN sent there → email saved permanently (only after the PIN is verified). Later logins send the PIN to the saved email. Admin can edit/clear an email; a new or changed email automatically gets the link of every published exam. Any valid address is accepted; ones outside the university domain (`ALLOWED_EMAIL_DOMAIN`) are marked **personal** on the student list so the teacher can check them.
3. **Exams** – upload slides/PDF/DOCX, describe the pattern, marks distribution and evaluation criteria. *Generate unique papers* pre-generates a different paper per student (otherwise generated on first start). *Publish* emails the link to every student with an email.
**Schedule (optional)** – give an exam an opening and/or closing date and time when creating it, or later on its page. Students see the times but cannot start early; at the closing time all running attempts end, including late starters. Leave empty for no limit. The exam still has to be published. Changing the times does not re-send invite emails. Times in emails use `APP_TIMEZONE` (default `Asia/Dhaka`).
4. **Full report** – the report page (Results → "Full report") has one page per student: their unique paper, answers, marks, webcam photos, and the reason for disqualification with the exact violations. Click "Print / Save as PDF". "Quick PDF" is a one-page marks list.
5. **Results** – MCQs graded exactly on the server, written answers by AI; feedback, proctoring timeline; override score, re-grade, *Grade all ungraded*, disqualify/reinstate, allow retake. **Download PDF** lists every student who attempted: ID, name, email, marks. Attempts left open past the deadline are auto-closed using the last autosave.

## Anti-cheating
Per-student papers · answer keys never sent to the browser · server-side timer · single active session per student · same exam cannot be open in two tabs · fullscreen enforcement · tab/window-switch detection · content hidden when the window loses focus, the cursor leaves the page, or a screenshot key is pressed (stays hidden until the student clicks Return) · screenshot signals: PrintScreen, Cmd+Shift+3/4/5/6, Win/Cmd+Shift+S, Ctrl+Shift+S · copy/cut/paste/context-menu/print blocking · DevTools shortcuts · automated browsers and extra monitors refused (extra monitors also detected mid-exam) · **webcam (optional, per exam: off unless you tick "Require webcam"): preview shown to the student, a photo every 30-50 s saved for the teacher, exam cannot start without camera permission, camera turned off or covered counts as a violation, optional face count where the browser supports it** · phones and tablets are allowed (they need the camera) · network-address change and long offline gaps logged · per-student watermark with timestamp · paste-burst detection · atomic violation strikes (max one per 2.5 s) with optional auto-disqualify · full event timeline for the teacher.

**Limits:** a browser cannot truly detect a screenshot or a phone photographing the screen. Detections are signals for review, not proof; the default is flag-then-review. For high-stakes exams add physical/webcam supervision.

## Handwritten (maths) answers
Add questions of type `math` by describing them in the exam pattern (e.g. "3 maths questions, 5 marks each, students photograph their written solution"). Students write on paper and photograph it with an **in-page camera** (never the phone's camera app, so the exam is never left): **One photo** (a retake replaces it) or **Several pages** (batch). Photos are stamped with the student ID and time, re-encoded (metadata removed), uploaded at once and can be deleted/retaken until submission. Gemini reads the photos and grades them against a stepwise rubric; teachers see the pages in the attempt view and the full report. By default only the live camera is allowed; tick "Allow gallery upload" on the exam to also accept gallery photos (marked "gallery" in reports). Test: `npm run test:math`.

## Export, then free space
On each exam page a **Storage** card shows how much space the webcam and handwritten photos use. Download the full report (PDF) first; then, once the exam is closed, **Free space** deletes the photos after you type the exam title. Scores, answers and violation logs always stay. If nobody does it, the daily cron removes the photos of closed exams `AUTO_PURGE_AFTER_EXPORT_DAYS` days after the export (default 7, `0` turns this off). Teachers can still delete a whole exam, a class/section, a student or one attempt at any time; super admins see the database size under Settings.

## Webcam privacy
Photos are stored in the database (about 10 KB each) only for the teacher's review and are deleted with the exam. Tell students beforehand that their camera will be used, and delete the exam (or the student) once results are final. Camera access needs HTTPS, which Vercel provides.

## Operations
- `GET /api/health` – uptime check (200 when the app and database respond). Point an uptime monitor at it.
- `GET /api/cron/cleanup` – daily job (see `vercel.json`) that deletes expired PINs/rate-limit rows, old mail logs and webcam photos older than `SNAPSHOT_RETENTION_DAYS` (default 365 days; exam papers, answers and results are never deleted by it). Requires `CRON_SECRET`: set it in Vercel → Settings → Environment Variables (any long random string), redeploy, and Vercel Cron sends it automatically.
- Settings tab (super admin) lists missing/weak server configuration. Admin actions are recorded in the Audit tab.
- `npm test` runs unit tests; `npm run test:e2e` runs the access-control end-to-end test against a running server (set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DATABASE_URL`); `npm run typecheck`; CI (`.github/workflows/ci.yml`) also builds against a fresh Postgres, applying every migration.
- Backups: use your database provider's point-in-time recovery (Neon keeps history; check your plan's window).

## Performance and data safety
- Moving to a new database with zero data loss: see **MIGRATE_DATABASE.md** (`scripts/db-copy.sh` copies and proves the copy identical; `scripts/db-backup.sh` / `db-restore.sh` for backups).
- The live-exam endpoints are tuned for few round trips: a heartbeat is 2 queries, opening a paper 1, a violation report 3. Submitting is instant; AI grading runs in the background and failed papers are retried automatically.
- `npm run test:load` simulates a class taking an exam at the same time (use a TEST copy, never a live exam).
- `MAINTENANCE=1` shows a maintenance page and blocks all writes (used during database moves).
