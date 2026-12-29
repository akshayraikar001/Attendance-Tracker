# Dayline — Attendance Tracker

Dayline manages employees, attendance, shift timings, leave approvals and Excel reports. You can enter attendance manually or import In/Out messages from a WhatsApp group through **Chatery**.

Built with React 18, Vite, JavaScript, CSS, Node.js, Express and MySQL/MariaDB. No email provider is needed for account signup.

## 1. Install the requirements

- **Node.js 20.19+ (20.x), 22.13+ (22.x), or 24+** and npm (`node --version`, `npm --version`).
- **Git** to clone the project.
- **Docker Desktop / Docker Compose**, or an existing MySQL 8+ / MariaDB 10.6+ server.
- For WhatsApp: a separate **Chatery** service and a phone that belongs to the attendance group.

Run the Dayline commands below from the project root. Windows users can use PowerShell; the optional local MariaDB helper requires Bash/Linux.

## 2. Download and configure Dayline

```bash
git clone <your-dayline-repository-url> Dayline
cd Dayline
# If your changes are on a feature branch, check out that branch first.
npm ci
```

Copy `.env.example` to `.env` using your editor or file manager. On macOS/Linux use `cp .env.example .env`; in PowerShell use `Copy-Item .env.example .env`.

For the included Docker database, keep these values:

```dotenv
PORT=3001
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=attendance
DB_PASSWORD=attendance_dev
DB_NAME=attendance_tracker
COOKIE_SECURE=false
DB_LOCAL_MANAGED=false
```

These credentials are for the local development database, **not** the Dayline sign-in form. `.env` is ignored by Git; configure it on each machine. Use your own credentials for a shared server.

## 3. Start the database

### Option A: Docker (simplest)

```bash
docker compose up -d
docker compose ps
```

Wait until MySQL reports **healthy**. It stores data in the `attendance_data` volume. `docker compose stop` keeps the data; `docker compose down -v` deletes that volume.

### Option B: an existing MySQL/MariaDB server

Run `server/database.sql` through your database administrator or SQL client. It creates the database and application user. Set the matching host, port, database, username and password in `.env`. Skip Docker.

For the optional Linux-only development database on port 3307, see [development and tests](docs/DEVELOPMENT.md).

Then create or upgrade Dayline's tables:

```bash
npm run db:setup
```

This command preserves existing accounts, employees and attendance. Run it when installing or upgrading. Optional fictional sample data is available with `npm run db:setup -- --seed`; use this only on an empty demo database.

## 4. Start Dayline and create your account

```bash
npm run dev
```

Open **http://localhost:5173**. The backend runs on port **3001**. Keep the terminal running.

1. Choose **Create account**.
2. Enter your name, email, password and password confirmation. Passwords must have at least 10 characters.
3. The first account becomes **Admin**. All later accounts are created by an administrator under **User management**. Select **Employee** and link an employee record for a read-only personal panel.
4. Add employees, departments and their phone numbers. Configure timings under **Settings**.

There is no default application password or Gmail verification step. Existing installations should sign in with their saved account. Use **Account → Sign out** to log out.

Employee access, Keycloak configuration, and the admin **Time away** log are documented in [Employee access](docs/EMPLOYEE_ACCESS.md).

For local Dayline with the hosted Keycloak test realm, see [Keycloak local setup](docs/KEYCLOAK_LOCAL_SETUP.md), including the importable client file and `npm run keycloak:check` command.

## 5. Connect WhatsApp through Chatery

Manual attendance works without Chatery. WhatsApp imports require **both Dayline and Chatery to be running**.

### Install Chatery separately

In a second terminal, outside the Dayline folder:

```bash
git clone https://github.com/farinchan/chatery_whatsapp.git Chatery
cd Chatery
# Version checked against this integration:
git checkout a5f31a55db0872c1f7e053d09794749f7ad865fb
npm ci
```

This pinned Chatery revision needs the connector patches shipped with Dayline.
Apply them in order from the Chatery folder before starting it:

```bash
git apply "/path/to/Attendance-Tracker/docs/chatery-sender-recovery.patch"
git apply "/path/to/Attendance-Tracker/docs/chatery-history-recovery.patch"
git apply "/path/to/Attendance-Tracker/docs/chatery-edited-messages.patch"
git apply "/path/to/Attendance-Tracker/docs/chatery-group-review.patch"
```

Replace `/path/to/Attendance-Tracker` with the actual Dayline checkout. The
patches cover sender identity, phone history, edited messages and group review;
see [connector recovery details](docs/WHATSAPP_SENDER_RECOVERY.md) and
[WhatsApp setup](docs/WHATSAPP.md) when upgrading an existing patched connector.

Copy Chatery's `.env.example` to `.env`, then configure:

```dotenv
PORT=3010
API_KEY=replace-with-your-own-long-random-key
```

Start it and leave it running:

```bash
npm start
```

In **Dayline's** `.env`, set:

```dotenv
CHATERY_URL=http://127.0.0.1:3010
CHATERY_API_KEY=the-same-key-you-set-in-chatery
CHATERY_MANAGED_PATH=
```

Replace the example keys with the same actual value in both files. Restart Dayline after changing `.env`. Chatery must support paginated message history (`cursor` and `hasMore`); older installations without that API cannot reliably catch up on history.

Optional: set `CHATERY_MANAGED_PATH` to the absolute path of your local Chatery folder to let Dayline start it when needed. Otherwise start Chatery yourself as above. If Chatery runs on another computer, use a URL reachable **from the Dayline server**; `127.0.0.1` always means that same computer.

### Link the phone and choose the group

1. Sign in to Dayline as an Admin and open **WhatsApp** in the sidebar.
2. Click **Link WhatsApp / refresh QR**.
3. On your phone, open **WhatsApp → Linked devices → Link a device** and scan the QR code.
4. Wait for the green **Connected** indicator, then click **Load my groups**.
5. Select your attendance group and timezone, for example `Insight - Attendance` and `Asia/Kolkata`.
6. Match each employee's phone in **Employees**, including country code: `+919999999999`. If WhatsApp supplies an unresolved sender identity, review/link it in the WhatsApp module.
7. Enable importing, choose whether attendance should be auto-approved, and click **Save WhatsApp settings**.
8. Send a test message from a linked employee's phone, then click **Sync latest messages** or wait for auto-sync.

Examples: `In time 10:50`, `In time 2:05`, `Out time 6:55`, `IN`, `OUT`. Without AM/PM, the parser uses its office-hours rules and message timestamp. Plain `IN`/`OUT` use the message time in the selected timezone. See [WhatsApp behavior and examples](docs/WHATSAPP.md).

Only the selected group's messages are imported. Attendance imports do not send replies. Administrators can explicitly send private monthly employee reports from Reports → Send Emp Report. Leave requests use the same linked device and group but require **Allow Leave Approval** and always need manual approval.

The phone pairing is stored in Chatery's `sessions/` directory, not in the Dayline repository. Closing the terminals normally keeps pairing. Retain that directory; logging out/unlinking or deleting it requires scanning again. WhatsApp can also revoke a linked device.

## Everyday use

- **Attendance:** add/edit In time and Out time, clear saved times, use a direct status, bulk-mark Present, Absent, Half day or Attended or preview/reset a selected date range.
- **Calendar:** see daily counts and absentee names; use the three dots for a preview.
- **Settings:** workspace, department and employee timings, recurring weekday shifts, time display and attendance timezone. One-hour break deduction is off by default.
- **Automatic Out time:** when enabled, after the configured cutoff (default 8 PM), an eligible entry with In time but no Out time receives the configured time (default 7:05 PM) and a note. Existing Out times and overnight shifts are preserved. The backend must run; eligible overdue entries are checked on startup when catch-up is enabled.
- **Reports:** daily, monthly, single-day attendance details, employee summaries and Excel export.
- **Leave Approval:** review leave/half-day requests and manually approve or reject. Existing attendance requires explicit overwrite.

## Use on another laptop or shared server

**Yes, this project can run elsewhere**, but cloning code does not copy your database, `.env` or paired WhatsApp device.

For a fresh installation, repeat steps 1–5 and create a new account. To keep your existing workspace:

1. Back up the existing MySQL/MariaDB database using your database tool or `mysqldump`.
2. Install Dayline and a compatible Chatery version on the new machine.
3. Restore the database, configure the new `.env`, then run `npm run db:setup`.
4. Start both services, sign in with your existing Dayline account, link the phone again if needed, and verify the selected group and timezone.
5. Stop the old Dayline instance before running automatic imports against the same workspace on the new one.

To access one shared workspace from multiple laptops, keep a single Dayline backend, database and Chatery service on an always-on server. The other laptops only need a browser.

For a production build:

```bash
npm ci
npm run db:setup
npm run build
npm start
```

The backend serves the built app on port **3001**. Use your server's hostname/IP instead of `localhost` from other computers. Configure networking and an HTTPS reverse proxy for remote access; set `COOKIE_SECURE=true` when using HTTPS. Keep MySQL and Chatery accessible to the backend and use a process manager/service to restart the Node processes. This repository does not provision hosting automatically.

## Troubleshooting

| Problem | Check |
| --- | --- |
| Database unavailable | Start MySQL; check `.env` host/port/credentials; run `npm run db:setup`; restart Dayline. |
| Endpoint not found after an update | Restart the backend from the updated checkout and rebuild if using `npm start`. |
| Chatery offline or connection refused | Start Chatery; verify `CHATERY_URL` from the backend machine. |
| Chatery unauthorized | Match Chatery's `API_KEY` with Dayline's `CHATERY_API_KEY`, then restart both services. |
| No groups or QR | Confirm Chatery is running and the phone is linked; refresh QR/load groups in Dayline. |
| Message missing | Check group, timezone, import switch, original enable date, sender phone and pending sync progress. Chatery must actually have received the message history. |
| Message visible but no attendance | Check auto-approval; otherwise approve manually. Review unknown senders, ambiguous times and conflicts. |
| Old changes still on screen | Refresh the view. In development keep API port 3001, or also update the proxy in `client/vite.config.js`. |
| Fresh clone has no previous users/data | Restore the old database; Git only contains the application code. |

## Project organization and tests

```text
client/src/       React app: pages, layouts, common components, hooks, services, styles
server/src/       Express app: controllers, services, integrations, configuration, database
shared/           Date, time, phone, report and note helpers shared across the app
server/test/      Unit tests
tests/           UI and database/API integration tests (see below)
scripts/          Optional local development database helper
docs/             Architecture, WhatsApp behavior and development instructions
```

See [architecture and file responsibilities](docs/ARCHITECTURE.md) and [test commands and requirements](docs/DEVELOPMENT.md). Quick checks:

```bash
npm test
npm run test:ui
npm run build
```

Database integration tests have separate local prerequisites described in the development guide. Never commit `.env`, database backups or Chatery session credentials.

Location check-ins for field employees: see [Location tracking setup](docs/LOCATION_TRACKING.md).

## Attendance updates

- **Leave dates:** “today”, “tomorrow”/“tommorw”, “today and tomorrow” and consecutive lists like “15,16” suggest both From/To dates. Relative dates use the original message timestamp in the selected timezone. Old pending requests with missing dates are rechecked when listed; approved/rejected requests are unchanged. Separate dates like “15,18” still need review rather than marking the days between them.
- **Bulk attendance:** select employees and dates, then choose either a status (Present, Absent, Half day or Attended) or **In / out time**. Time mode applies an In time, an Out time, or both to every selected employee-day, calculates worked hours and attendance metrics when both sides are available, and supports open In-only entries. Out time requires a saved or supplied In time. With overwrite off, only missing time fields are filled; status edits preserve saved times and overnight flags. Preview is required before applying; existing records and holidays are skipped by default. Reset attendance remains available separately.
- **Employee leaving date:** In Employees, choose Inactive and enter **Left company on**. This records the actual date the employee left. Returning an employee to Active clears the leaving date. Existing inactive employees have no guessed date; edit them to add their real date.
- **Monthly reports and review controls:** Monthly reports offer the existing time export and a status-only Excel export (P/A/H for Present/Absent/Half day, Holiday for holidays, AT/IP/dash for other states), with counts and no time columns. Settings > Report settings controls the daily average on screen and in time Excel exports; printed reports omit times and hours. Half-day recorded hours are optional (off by default). Bulk attendance and reset display colored attendance badges for the From date. Already reviewed dismisses a pending leave without touching attendance, retains its audit record and is available in the Already reviewed filter. Sidebar navigation through Location tracking is unchanged; lower duplicate actions are removed, and the Account dropdown displays username/role plus left-aligned action icons.
- **Automatic absence:** Settings → Timings → Whole workspace → Automatically mark absent after day end. Off by default. Once enabled, completed local days are checked every minute and on startup. Active employees with no attendance are marked Absent with a short note; holidays, existing entries and dates before activation are skipped. Overnight shifts wait until their end time. Long offline catch-up runs in batches of up to 31 days. Re-enabling starts from that day, without filling the disabled period. Editing an automatically marked Absent record opens In / out time; entering times recalculates its status and removes the obsolete absence note. Ordinary direct status entries can still retain times with a manually chosen status.
- **Late WhatsApp imports:** an untouched automatic absence can be replaced by a valid In message according to the existing auto-approval/manual approval settings. A manually changed absence still requires explicit overwrite.

After updating, run `npm run db:setup` and restart the backend. The new `auto_absences` table stores processing/ownership markers so clearing an automatic absence does not recreate it on the next check. No existing attendance is deleted by setup.

### Message history and automatic Out time

Run `npm run db:setup` after updating to add the message-history column. Clear messages now hides them in cleared history without deleting duplicate protection or attendance. Use **Show cleared history** in WhatsApp to view them.

Automatic WhatsApp import checks today and the previous three complete days in the configured group timezone. Valid delayed IN/OUT messages may fill missing times during that window. Automatic replacement of an existing older time or manual attendance is blocked; review those conflicts explicitly. Edited messages and unknown senders still require review. Existing sync frequency and message limits still apply.

In **Settings → Timings**, configure automatic Out time: enable/disable, **Check after** (default 8 PM), **Save Out time as** (default 7:05 PM), and whether to catch up missed checks after reopening (default on). The saved time must not be later than the cutoff. Only records with an earlier In time and missing Out time qualify; overnight shifts are excluded. Checks require the server to be running and use the attendance timezone.

### Daily WhatsApp controls and preserved attendance times

Changing an employee's direct status keeps saved In/Out times visible in attendance and reports. An In time without an Out time remains In progress with no measured hours, even when Direct status is selected. With both times, a chosen direct status remains authoritative and measured hours are retained. Bulk status changes follow the same In-only rule. Use the explicit Clear buttons in the attendance editor to remove times, or Reset attendance to remove an entry.

WhatsApp messages are grouped by full date in the selected group timezone. Today is expanded by default; older dates are collapsed. Use **Sync today**, choose a **Sync date**, **Sync all history**, or select day checkboxes for bulk sync/clear. Clearing archives messages and preserves attendance and duplicate protection. Open a day and choose **Load more messages** to view additional pages. The top navigation shows WhatsApp connection status, refreshed every 15 seconds. The WhatsApp panel shows Connection/Import and any remaining batch progress. Day-specific sync respects existing approval settings and the three-day catch-up window; older messages require manual approval unless they match an existing verified recovery. Large jobs continue in batches, and a new selection waits until the current job finishes.

### Send monthly employee reports

Open **Reports → Send Emp Report** as an administrator. Only active employees appear and only active employees can be sent a report. Choose a month, **PDF** or **Excel**, and **With times** or **Status only**. Select employees, optionally download a preview, then click **Send selected reports** and confirm the recipients. Only selected employees receive a private WhatsApp document containing their own month. The message reads “Hi Akshay, Kindly Review your October Attendence”, using the employee’s first name and selected month name. Their saved employee phone number must include the country code; the shared WhatsApp device must be connected. Attendance importing may remain paused.

File names use the first name, surname initial and month, for example **Akshay R Oct Attendence.pdf**. The report itself includes the full month/year. Both formats colour attendance statuses. With times contains date, status, Comp-off, In/Out times and hours, without overtime or comments; the PDF also shows total hours. Status only contains date, status and Comp-off. Both formats show normal Present separately from the single Comp-off day-equivalent amount, including 0.5 for holiday Half day. Credited Excel statuses have a purple border. Notes and overtime are omitted. Saved direct statuses and times are respected.

The **Attendance report sent** column is persisted per employee/month/format/detail option. Sent means the connector confirmed a WhatsApp message ID, not delivered/read confirmation. Refresh status to retrieve the latest result. **Allow resending** is enabled by default, so previously attempted reports can be selected again with another recipient confirmation; active sends remain protected. The upper report tabs scroll horizontally. Network timeouts or interrupted sends show **Not confirmed**: check WhatsApp before resending, as the message may already have reached the employee. Closing the screen stops the remaining batch; an already submitted send can still finish.

Run `npm run db:setup` after updating and restart the backend to install `employee_report_sends`. Reports are generated on demand and passed inline to Chatery; no public download URLs or report files are retained. The existing connector must support `data:` document URLs (supported by the installed Baileys connector). Files above the connector's default JSON limit are rejected before sending; choose Excel or simple attendance in that case. A bundled DejaVu font and its license support PDF text without depending on machine fonts.

Automatic notes now display **!! Auto Out time Added** and **Auto from WA**. Existing saved notes are shortened on read/export without rewriting attendance or WhatsApp ownership records. Employee report and summary omit Late/Early columns; employee exports also omit Method. Attendance calculations remain unchanged.

Checks: `npm run test:employee-reports` (isolated database/mock sender), `npm run test:employee-reports:ui`, and `npm test`. These tests do not send actual employee messages.

Edited WhatsApp messages require manual approval; enable **Allow edited messages** in WhatsApp settings. Use **Edit entry** to correct pending attendance. See [connector setup and corrections](docs/WHATSAPP.md#edited-messages-and-corrections).

- Report settings: “Include half-day overtime in daily working average” optionally adds max(0, recorded half-day minutes − configured half-day minimum) to Present-day minutes, divided by measured Present days. Off by default; mutually exclusive in Settings with including all half-day hours. With no measured Present days the average is blank. Applies to monthly reports on screen and time Excel exports; printed reports omit all times and hours. Attendance status and payroll overtime are unchanged.

### Attended counts and comp-off

Report UI **Attended** counts still show only saved Attended statuses. Comp-off has two automatic sources:

1. Work marked **Present** on a named holiday or weekly off earns 1 comp-off Present day. Work marked **Half day** earns 0.5 comp-off Present day. The saved status remains visible on the holiday, but holiday work does not increase the normal Present or Half day counts. Absent earns nothing.
2. A **Present** record on a non-holiday with completed hours at or above `round(full-day hours × 1.8)` creates a pending long-hours request. Admin approval adds exactly 1 comp-off Present day; rejection adds nothing. A holiday Present day uses its holiday credit instead, so one work date cannot earn both. The threshold is shown read-only in Settings → Comp-off for whole workspace, department and individual employee and follows the applicable Timings rule.

Comp-off balance is calculated separately for each calendar month and never carries forward. The Comp-off sidebar page shows monthly balances, approvals and credit history. Admins can add or remove monthly balance using dated signed Present or Half day count adjustments; the date determines the month. The monthly report excludes holiday work from the normal Present and Half day counts and shows its comp-off credit beneath Present (for example, 11 and +1=12). Approved non-holiday long-hours work still counts as normal Present and adds 1 more through comp-off. Monthly Excel shows normal Present without comp-off and one **Comp-off** column in day equivalents; Half day remains the normal count. Credited dates keep their status colors with a white border on screen and a purple border in Excel. Editing work or holidays recalculates eligibility and automatic holiday credit.

Browser Print / Save as PDF uses dedicated sheets instead of squeezing the screen tables onto paper. Daily and employee print sheets have Employee/Date, Status and Comp-off columns. Monthly print offers **Compact** (the default: one card per employee), **Weekly** (all employees in Monday–Sunday sections with date ranges and monthly totals), and **Calendar** (one landscape month grid with all employees as rows, fixed-width date and total columns, and distinct status colors matching its legend). Choose the template beside Print. All omit In/Out times, hours, overtime and notes. The Comp-off page uses compact labels and scrollable tables with spacing for narrow screens.

WhatsApp comp-off leave requests still require manual leave approval. A Comp-off or Half comp-off attendance entry uses 1 or ½ day from that same month's balance, skips holidays and cannot replace recorded work or existing comp-off. There is no credit transfer between months.

`shared/comp-off.js` calculates the threshold, credits and monthly balance. `server/src/controllers/comp-off.js` stores long-hours decisions in `comp_off_decisions` and signed manual adjustments in `comp_off_entries`; `server/src/controllers/leave.js` checks monthly balance during leave approval. `client/src/pages/settings/CompOffSettings.jsx` shows the read-only threshold; `client/src/pages/comp-off/CompOff.jsx` handles decisions and adjustments. Run `npm run db:setup` to add the decision table and adjustment kind column. No new dependencies or ports.

Debian commands from this project: `npm run db:setup`, `npm test`, `npm run test:export`, `npm run test:leave`, `npm run test:leave:ui`, `npm run test:ui`, and `npm run build`. Open the app with `/root/.local/bin/attendance-tracker`; API health is `curl -fsS http://127.0.0.1:3001/api/health`.
