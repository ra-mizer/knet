# K-Net — K Network Project Center

Production-coordination platform for large-scale film shoots: scheduling, logistics,
staff management, communication, documents and finance in one place.
Planning docs and brand source files are kept locally in `dev/` and are not part of the repo.

## Stack

| Part | Tech |
| --- | --- |
| Backend | Django 6 + Django REST Framework (`backend/`) |
| Frontend | React 19 + TypeScript on Vite (`frontend/`) |
| Database | SQLite in development, PostgreSQL in production |
| Auth | Django session auth with CSRF protection |

In development, Vite (port 5173) proxies `/api`, `/admin` and `/media` to Django
(port 8000), so the browser sees a single origin.

## Roles

| Role | Summary |
| --- | --- |
| Site Manager | All permissions, Django admin access, adds trackers, creates Directors and Assistants |
| Director | Manages staff, schedule, resources, documents, finance; creates Assistants and Staff |
| Assistant | Same permissions as Director |
| Staff | Views shared info; own schedule, tasks and receipts |
| Talent | Cast/talent: the Talent Portal only |

Permissions are enforced in the API (`backend/accounts/permissions.py`, serializers).
The frontend hides pages to match, but the server is the source of truth.

## Getting started

### Backend

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows; use `source .venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
cp .env.example .env          # then set DJANGO_SECRET_KEY
python manage.py migrate
python manage.py seed_demo    # optional demo accounts (DEBUG only)
python manage.py runserver
```

### Frontend

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

### Demo accounts

Don't run `seed_demo` on the alpha/trial database: it re-creates the demo accounts below.

After `seed_demo`, every account uses the password `knet-demo-2026`:

- `coachk@knet.test`, `babes@knet.test` (Directors)
- `rachel@knet.test` (Site Manager)
- `jared@knet.test` (Assistant, Logistics)
- `jimmy@knet.test` (Staff, Tech), plus other staff in Tech, Logistics and Film Crew

`python manage.py load_miami` adds Miami-area locations and vendors to Locations and the Resources
Directory, and renames the example documents for Miami (safe to run again; it updates existing entries
by name). `--remove-tampa` also deletes Tampa-area locations and resources; add `--dry-run` to see what
would change without saving.

`python manage.py load_sarasota_hollywood` adds Sarasota and Hollywood, Florida vendors to the Resources
Directory (safe to run again; listings already there are not overwritten). `--dry-run` previews.

`python manage.py load_battle_house_weeks` puts every Battle House Live influencer in their latest week of
season 1 (creating the show, and any missing influencers with dummy contact details). Safe to run again;
`--dry-run` previews.

`python manage.py load_call_sheet` loads the Battle House Live call sheet: the crew into the Directory (with
job titles, site roles and departments; made-up `@example.com` emails and 555 numbers where the sheet has none),
the Crew Hotel, Cast House 2.0 and Segment House into Locations, and the day's shoot schedule every day from Oct 9
to Oct 23. Safe to run again (it replaces its own schedule items); `--remove-filming` also deletes the placeholder
"Filming" events in those dates, and `--dry-run` previews.

`python manage.py import_influencers <file.csv>` adds or updates Influencer Roster entries from a CSV
(needs a `name` column; matches existing influencers by name).

`python manage.py seed_demo --reset` deletes the demo accounts and demo content and re-creates them
(production settings, departments and non-demo accounts are kept).

## Sign-up and email verification

Anyone can create an account at `/signup` (first and last name, email, phone, a password with at
least 10 characters including a capital letter, a number and a special character, and agreement to
the privacy statement). New accounts are Staff and can't log in until they open the link in the
verification email; the link logs them in and works once, for 3 days. Accounts that Directors and
Assistants add themselves don't need verifying. Sign-up and resend are rate-limited per IP, and a
hidden form field catches simple bots.

Emails are sent from `SUPPORT_EMAIL` (support.knet@gmail.com) through Gmail. Turn on 2-Step
Verification for that Google account, create an app password (Google Account > Security > App
passwords) and put it in `EMAIL_APP_PASSWORD`. Without it, emails are printed to the `runserver`
console. Set `SITE_URL` to the public address so the links in emails point to the right place.

The **Invite Crew** page (Staff / Crew > Invite Crew) shows a QR code and link to the sign-up
page for the address K-Net is running at, with download, share and print options.

## Managing people and schedules

- **Site Manager Dashboard** (`/site-manager`, Site Managers only): add users, change anyone's role
  or department inline, remove accounts, add or delete departments, and see who hasn't verified
  their email yet (resend the link or mark them verified). Nobody can change their own role.
- **Only Site Managers delete accounts** (deleting deactivates: no sign-in, records kept, restorable
  in the admin). Directors and Assistants use **Request removal**, which emails every Site Manager
  and lists the request on the Site Manager Dashboard to delete or dismiss.
- **Director Dashboard** (`/staff-manager`, Directors, Assistants and Site Managers): the master
  staff list, departments, per-person schedules and tasks.
- **Block scheduling:** "Schedule a block" (Director Dashboard and Scheduling) adds the same hours
  over one or more date ranges on chosen weekdays, e.g. Oct 5–30, weekdays, 9 to 5
  (`POST /api/events/block/`). Each day is its own event sharing a `block` ID, so one day can be
  edited on its own or the whole block deleted (`DELETE /api/events/block/<id>/`).
- The footer's **Dev Login** link is the Django admin (Site Managers only).

## Talent Portal

Cast and talent get their own logins, which open only the Talent Portal (`/talent`): their calendar, the
menu, their tasks, announcements and messages. Nobody else can open the portal, and talent logins are
refused by every other part of the API (`backend/talent/access.py`; new endpoints are closed to them unless
added to its list).

Directors, Assistants and Site Managers run it from **Director Dashboard > Talent Portal**:

- **Talent Calendar:** items for all talent or for people you pick. They never show on the crew's schedule.
  Crew schedule items that name someone from the roster also show on that person's calendar, without the notes.
- **Text Talent:** sends each person a Slack direct message and keeps a copy in their portal, with who got it.
  People are matched to Slack by their login email (or roster email if they have no login).
- **Rankings & Stats:** each person's ranking, votes and challenges won for their show and season. Each sees only
  their own, on their home page. Challenges played counts the Challenge Planner's Complete challenges they were in.
- **Talent Media:** see below.
- **Talent Logins:** create a login, give a new password, or turn a login off. Passwords are shown once.

Everyone on the Cast/Talent roster is a Talent user, with or without a login. The Site Manager Dashboard lists
them with everyone else, and **Add user > Role: Talent** gives someone on the roster a login or adds a new person.

**Profile:** talent edit their own bio, links, contact details, emergency contacts, allergies, diet, needs, agents and
travel, and add up to three pictures and any documents. One picture can be their profile picture, shown wherever K-Net
lists them; it's the same one the crew sets under Cast/Talent and they can upload on Account (`talent/pictures.py`). It's the same record the crew sees and edits under Cast/Talent.
Emergency contacts, disabilities and documents marked for directors and assistants are hidden from other staff. Talent
see their lodging but only the crew changes it, along with their name and show. Everyone new is put on a show (season
optional).

**Media:** talent send photos, videos and audio (up to 500 MB each) from their Media page. The **media team** gets them
on the Staff Hub and at `/talent-media`, as do Directors, Assistants and Site Managers. Put someone on the media team
with the checkbox when you edit them. Files are private, stored in `DATA_DIR/private/talent-media`, and travel in 4 MB
pieces, because the live server ends any request after a minute. Uploads stop when the disk is nearly full.

**Instagram:** the portal's home page shows the three latest posts once `INSTAGRAM_ACCESS_TOKEN` is set, and a link to
the account until then. The account must be a professional (Business or Creator) one. At developers.facebook.com, make
an app with "Instagram API with Instagram Login", add the account, and generate its access token there (permission
`instagram_business_basic`). K-Net checks for posts every 30 minutes and renews the 60-day token itself, as long as
someone opens the portal now and then.

**The black bar at the top** (trial and investor links): Site Managers can hide it with its arrow, e.g. to record a
video. Only their own browser is affected.

Tasks are assigned in Task Management. Each announcement goes to crew and talent, crew only, or talent only.

## Slack notifications

K-Net can post announcements and alerts to Slack channels and send people a direct message
when they're assigned a task. Messages are a short summary plus a link back to K-Net, so
role-restricted details (finance, emergency contacts, CrewFinder locations) stay in the app.
It's off unless `SLACK_BOT_TOKEN` is set.

1. At https://api.slack.com/apps, create an app ("From scratch") in the production's workspace.
2. Under **OAuth & Permissions**, add the bot scopes `chat:write`, `users:read` and
   `users:read.email`, then **Install to Workspace** and copy the Bot User OAuth Token (`xoxb-…`).
3. In `backend/.env`, set `SLACK_BOT_TOKEN`, `SLACK_ANNOUNCEMENTS_CHANNEL` (and optionally
   `SLACK_ALERTS_CHANNEL`), and `SITE_URL` (the app's public address, for links).
4. In Slack, invite the bot to each channel: `/invite @<app name>`.
5. Check it: `python manage.py slack_check --post --email you@example.com`.

People are matched to Slack by email. If someone's Slack email differs from their K-Net email,
a Site Manager can enter their Slack member ID in the Django admin. Everyone can turn task
messages off on their Account page.

## Deploying (Railway)

K-Net runs as one Railway service built from the `Dockerfile`: the React app is built, and Django
(gunicorn + WhiteNoise) serves the API, the admin and the app. `railway.json` sets the health check
(`/api/health/`). Each deploy runs `migrate` before starting.

The project needs:
- a **PostgreSQL** service, with its `DATABASE_URL` referenced in the app's variables;
- a **volume** mounted at `/data` on the app service, for uploads (profile pictures, documents);
- these app variables: `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` (the Railway or custom domain),
  `DJANGO_CSRF_TRUSTED_ORIGINS` (`https://` + that domain), `SITE_URL` (same), `DATA_DIR=/data`,
  `EMAIL_APP_PASSWORD`, `SUPPORT_EMAIL`, `SLACK_INVITE_URL`, and optionally the Slack bot settings.

**Moving the data:** `python manage.py export_bundle knet-bundle.json` writes every record and
uploaded file to one file; `python manage.py import_bundle knet-bundle.json` (or `-` for standard
input) loads it into a fresh, migrated database. It refuses if accounts already exist. The bundle
contains personal data and password hashes; delete it after use.

## Checks

```bash
cd backend && python manage.py test
cd frontend && npm run lint && npm run build
```

## Branding

- Dark red `#880101`, red `#D60000`, black `#000000`
- Font: Tw Cen MT (Regular / Bold / Italic), used when installed (it ships with Microsoft
  Office). Jost from Google Fonts is the fallback everywhere else; embedding Tw Cen MT itself
  needs a web font license from Monotype.
