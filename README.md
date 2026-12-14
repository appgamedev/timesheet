# CircuitTrack

Time tracking, circuit management and Fieldglass timesheet preparation for utility pole inspection review work (Limitless and Gridzly).

## Run it

**Easiest:** open `dist/CircuitTrack.html` in Chrome or Edge. It is one self-contained file with no install and no internet needed.

**From source (for development):**

```bash
npm install
npm start        # http://localhost:8080
npm test         # calculation and import tests
npm run build    # rebuilds dist/CircuitTrack.html
```

Opening `index.html` straight from disk won't work, because browsers block ES modules on `file://`. Use `npm start` or the built file.

## On your phone

Open https://circuittrack.vercel.app and add it to your home screen. It then opens full-screen like an app and still loads with no signal:

- **iPhone (Safari):** Share → Add to Home Screen
- **Android (Chrome):** ⋮ menu → Add to Home screen / Install app

On phones there's a bottom tab bar (Home, Log, Timer, Timesheet, More), tables turn into cards, and dialogs slide up from the bottom. Sign in with the same account on your phone and computer and they share the same data.

## Features

- **Dashboard:** today's hours against 8, remaining hours, circuits worked, the active circuit, the week against 40, tracker hours, images per hour, project counts, plus six charts.
- **Log Time:** pick a date and circuit, type hours, press Enter. Day and week totals update straight away. Also has Repeat circuit, Copy previous day and quick-hour chips.
- **Timer:** start, pause, resume, stop, or switch circuits (switching stops the previous timer first). Only one timer can run at a time, sessions that run past midnight are split by date, edited sessions are checked for overlap, and stopped time goes onto that day's timesheet.
- **Weekly Timesheet:** Saturday–Friday weeks you can configure. You can edit hours inline. It flags missing days, days under or over 8 hours, possible duplicates and timer-plus-typed overlaps, and it never changes hours by itself. Exports to Excel or CSV, prints, and gives a weekly summary.
- **Calendar:** month and week views, coloured for no entries, under 8, exactly 8 and over 8. Click a day to see and edit its entries.
- **Circuits:** search, filter, sort, archive. Shows totals, a tracker comparison and images per hour for each circuit.
- **Productivity:** images ÷ review hours. Review time is recorded separately from timesheet hours. Includes a personal benchmark.
- **Reports:** daily activity, weekly, monthly, circuit completion, productivity and tracker comparison. Each one exports to Excel or CSV and prints.
- **Import Excel:** reads .xlsx and .csv files, finds the header row, lets you map columns, shows a preview you can edit, detects duplicates (including re-importing the same file) and lets you undo an import.

## Data rules

- Hours are stored as whole **hundredths of an hour**, so 1.59 + 3.21 + 3.20 comes out to exactly 8.00.
- All totals are calculated from saved entries. No total is stored separately.
- Circuit numbers and DOP are **text**. `0000305` and `0000309` are different circuits, and names only match exactly: "Kenny" never matches "Kenny Road".
- Hours stay on the date they were worked. Setting a completion date never moves them.
- Missing, pending or unavailable tracker hours are shown as "—" and are **never counted as zero**.
- **Daily** tracker values (on each entry) and **cumulative** circuit totals (on the circuit) are kept apart. A cumulative value is stored once and never added up day by day.
- On import, text such as "Started" or "No tracker hours" becomes a status or note, never a number. Original cell values are kept on each imported entry.

## Accounts and storage

- **Sign-in:** email and password through Supabase Auth (project `circuittrack`). Passwords go straight to Supabase and are never stored by the app.
- **Cloud data:** one row per record in `public.records`, with row-level security so each account can only read and write its own rows. Signed-out visitors have no access.
- **Sync:** each device keeps a copy in IndexedDB, so the app works offline. Changes upload within seconds and other devices pick them up when opened, when the connection comes back, and every minute. If two devices edit the same record, the last change wins.
- **Data saved before sign-in:** offered once after the first sign-in, then added to the account. Circuits with the same number and entries already in the account are not duplicated.
- **Sign out:** optionally removes this device's copy. The data stays in the account.
- **Backups:** Settings → Export backup still works as an extra copy you control.

### Supabase settings (one-time, in the dashboard)

- Authentication → URL Configuration → **Site URL** = `https://circuittrack.vercel.app`, and add it under **Redirect URLs**. Without this, email confirmation and password-reset links point to `localhost`.
- After creating your own account you can turn off new sign-ups: Authentication → Sign In / Providers → **Allow new users to sign up** = off.

## Code layout

```
index.html, css/app.css      app shell and Fluent-style design tokens (light and dark)
js/core/                     pure logic: hours, dates, model, calc, timer, importer, excel, store
js/views/                    one file per page
js/ui/                       DOM helpers, tables, modals, charts
vendor/                      Chart.js and ExcelJS (MIT), bundled for offline use
tests/                       node --test suite
scripts/                     build and dev server
```
