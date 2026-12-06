# QuizTaker

AI-generated, AI-graded, proctored quizzes. Every student gets a different paper; login is by student ID (plus an emailed code if enabled).

## Setup
```bash
cp .env.example .env     # fill in values (see below)
npm install
npx prisma db push
npm run dev              # http://localhost:3000   (admin: /admin)
```

### What you must provide (`.env`)
| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password for `/admin` |
| `SESSION_SECRET` | Long random string; signs cookies and hashes OTP codes |
| `ANTHROPIC_API_KEY` | Claude API key (question generation + grading). `AI_MODEL` defaults to `claude-opus-5-5` |
| `APP_URL` | Public site URL used in emailed exam links |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | SMTP login of the sender mailbox. All mail is sent from `bappy.cse0640.c@diu.edu.bd` (`MAIL_FROM`, also editable in Admin → Settings). Use that mailbox's app password. Without `SMTP_HOST`, mail is only logged (dev mode). |
| `DATABASE_URL` | SQLite file by default. For Postgres change `provider` in `prisma/schema.prisma` and set the URL. |

## Workflow
1. **Settings** – toggle *Email enabled*. Off: ID-only login. On: students with an email get an emailed 6-digit code at login and an exam link; students without an email still log in by ID.
2. **Students** – upload CSV/XLSX with columns `id,name,email` (email optional). Adding or changing an email later (re-upload or *Edit email*) automatically sends the link of every published exam to the new address.
3. **Exams** – upload slides/PDF/DOCX, describe the pattern, marks distribution and evaluation criteria. *Generate unique papers* pre-generates a different paper per student (otherwise generated on first start). *Publish* emails the link to every student with an email.
4. **Results** – AI grade per question, feedback, proctoring timeline; override score, re-grade, disqualify/reinstate, allow retake.

## Anti-cheating
Per-student papers · answer keys never sent to the browser · server-side timer · single active session per student · fullscreen enforcement · tab/window-switch detection · copy/cut/paste/context-menu/print blocking · PrintScreen / screenshot-shortcut / DevTools-shortcut detection · content blurred when the window loses focus · per-student watermark · paste-burst detection · violation strikes with optional auto-disqualify · full event log.

**Limits:** a browser cannot truly detect a screenshot or a phone photographing the screen. Detections are signals for review, not proof; the default is flag-then-review. For high-stakes exams add physical/webcam supervision.
