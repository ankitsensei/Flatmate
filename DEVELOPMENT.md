# FlatMate — Development Log

This file tracks what has been built, what was tested, and what still needs
manual action. Updated at the end of every phase.

---

## Phase 1 — Project setup ✅

**What was done**

- Inspected the workspace (an existing git repository with an Expo template).
- Created the Expo app with **Expo SDK 58** (React Native 0.88, React 19.3).
- Installed every dependency through `npx expo install` so versions match the SDK.
- Configured **TypeScript**, **Expo Router** (routes live in `src/app/`),
  **NativeWind v4** (Tailwind-based styling) and the ESLint config.
- Created the folder structure:

  ```
  src/
    app/          screens (Expo Router — one file per route)
    components/   reusable UI
    hooks/        React hooks
    lib/          business logic (scheduling, validation, supabase…)
    config/       environment configuration
    types/        TypeScript types
  ```

- Added the design tokens in `tailwind.config.js`: emerald primary, warm-white
  light surface, deep-charcoal dark surface, rounded cards, soft shadows.
- Added `.env.example` with placeholders for the values you will paste in later.

**Verified**

- `npx tsc --noEmit` → no type errors.
- `npx expo lint` → no lint errors.
- `npx expo export --platform web` → the app bundles successfully.

---

## Phase 2 — Backend: database, RLS, engine ✅

Supabase credentials are **not available yet**, so instead of pretending the
backend is connected, the whole backend was built and tested against a **real
local PostgreSQL 18 database** (`flatmate_test`). The SQL is identical to what
runs on Supabase (Supabase is PostgreSQL).

**Migrations created** (`supabase/migrations/`)

| File | Contents |
|---|---|
| `00001_schema.sql` | 15 tables, foreign keys, indexes, constraints, timestamps |
| `00002_security_helpers.sql` | `auth` schema emulation helpers used by tests |
| `00003_household_functions.sql` | create/join household, invitations, members, roles |
| `00004_task_functions.sql` | `save_task`, `materialize_assignments` (scheduling engine) |
| `00005_completion_rotation.sql` | `complete_task`, `undo_completion`, `manage_rotation` |
| `00006_activity.sql` | activity feed + `household_stats` (fair-share statistics) |
| `00007_rls.sql` | row-level security on every table |
| `00008_cover_and_swap.sql` | `assignment_covers` audit table, `cover_assignment`, `swap_assignment_members` |
| `00009_shared_completion_visibility.sql` | activity summaries name every participant; `household_stats` exposes `participations` |
| `00010_performed_at.sql` | exact `performed_at` timestamp, 1-year past completions, activity payload time |
| `00011_task_delete.sql` | permanent `delete_task`, with an audit entry that outlives the task |
| `00012_completion_push.sql` | pg_net push to other flatmates when a task is completed, with preferences and quiet hours |
| `00013_admin_task_management.sql` | admin-only task creation and deletion (trigger + RLS + `delete_task`) |

**Key architectural decisions (explained simply)**

1. **All writes go through database functions, not tables.**
   The app never inserts into `task_completions` directly. It calls
   `complete_task(...)`. This is where the duplicate check, the rotation
   advance and the audit entry live — so no client can bypass the rules.
2. **Row Level Security everywhere.** Even if someone copied the app's public
   key, PostgreSQL itself would refuse to show them another household's data.
3. **Concurrency safety.** `complete_task` takes a row lock on the task
   *before* it checks for duplicates. Two people tapping "done" at the same
   millisecond are forced to wait in a queue — one wins, the other is told
   "already completed".
4. **Rotation advances only on completion.** The rotation state has a `version`
   number that must increment exactly once per completion.
5. **Fair statistics.** A chore done by 2 people counts as 0.5 each, not 1.0
   each — so nobody is credited with work they did not do alone.
6. **Scheduling is windowed.** Assignments are generated from 180 days ago to
   90 days ahead, not forever, so the tables stay small.

**Test suite** (`supabase/tests/`, run with `./scripts/db-local.sh all`)

| File | Proves |
|---|---|
| `10_household.sql` | membership, roles, invitations, RLS isolation, last-admin guard |
| `20_scheduling.sql` | fixed weekly (incl. shared weekdays), daily shared, bounds, timezone, history preservation |
| `30_rotation.sql` | advance-on-completion, skip/swap/reassign, rotation history |
| `40_completions.sql` | assigned vs completed vs contributed, duplicates, corrections |
| `50_stats.sql` | fair-share math, overdue detection, activity feed |
| `60_coverage.sql` | cover / swap of one occurrence, audit trail, guard rails, RLS |
| `70_delete_and_push.sql` | admin-only create/delete permissions, cascades, audit, push recipients, opt-outs, quiet hours, deep-link payload |
| `90_concurrency.sh` | **simultaneous** completion requests racing in parallel |

**Verified**

- `./scripts/db-local.sh all` → **110+ assertions pass**.
- The whole suite was run **3 times in a row** to prove it is re-runnable.
- The concurrency test runs 5 real parallel database connections and proves:
  - two simultaneous completions of one assignment produce exactly one record;
  - four simultaneous rotation completions advance the turn exactly 4 times.

**Known limitations**

- The app is connected to the hosted Supabase project
  `amxtratgdmowqzmyvktq`; apply new migrations before using new features.
- Push notifications need a real device + Expo push credentials.
- Error monitoring is disabled until a provider is configured; development
  builds log through `captureException`.

---

## Phase 3 — Core application 🔄 (in progress)

### Done so far

**Auth UI (login + register)**

- Redesigned `AuthShell`: decorative emerald glow behind the content, logo tile
  + wordmark, display headline, and the form grouped inside a raised card.
  The column is capped at `max-w-md` and centred, so web does not stretch.
- Upgraded `Input`: emerald focus ring, and an eye toggle on every password
  field (show/hide before submitting).
- Sign-in / sign-up: keyboard `returnKeyType` behaviour (email → password →
  submit) and correct `textContentType` for iOS autofill.

**Bugs found while verifying (both fixed)**

1. **Web exported completely unstyled.** `metro.config.js` compiles
   `src/global.css`, but nothing imported it, so the web bundle shipped raw
   Tailwind class names with no CSS. Added `import '../global.css'` to
   `src/app/_layout.tsx` (+ a `declare module '*.css'` for TypeScript).
2. **Dark mode never worked on web.** `darkMode: "class"` reads an `<html
   class="dark">` that nothing sets, so the browser stayed light forever.
   Switched to `darkMode: "media"`, which follows the OS on both web and
   native (NativeWind's native runtime evaluates `prefers-color-scheme`
   against `Appearance`).

**Test suite**

- Root cause of the "empty render" failures: Testing Library v14's
  `fireEvent.press()` is **async** — calling it twice without `await`
  overlaps React `act()` scopes and the *next* render commits an empty tree.
  All `fireEvent` calls in `ui.test.tsx` are now awaited.
- Removed `bisect.test.tsx` (a debug file that had been committed by
  accident).

**Verified**

- `npx tsc --noEmit` clean; `npx jest` → **85/85 passing**; `npx expo lint`
  reports only pre-existing issues in other files.
- `npx expo export --platform web` succeeds (SSR-safe client).
- Sign-in and register screens screenshotted in **light and dark**, on the
  exported web build **and** on the iOS simulator (Expo Go, SDK 58).
  Register was screenshotted on web; natively it shares every component with
  the verified sign-in screen.

**Design pass — Midnight Categorical Dashboard (dark-only)**

- Replaced the old emerald/white theme with the near-black palette, coral
  primary, periwinkle secondary, butter accent and categorical task hues.
- Added Space Grotesk / Plus Jakarta Sans / JetBrains Mono via `expo-font`,
  generated 59 Solar bold icons locally, and rebuilt every shared primitive
  (`Card`, `AppText`, `Button`, `Input`, `Badge`, `Segmented`, `Sheet`,
  `EmptyState`, `DatePicker`, `Skeleton`, `CategoryIcon`).
- Added the custom tab bar (four tabs + coral FAB) and `MetricTile`, then
  restyled Home, Tasks, Stats, Activity, Profile, auth, onboarding, household
  and task screens.
- Fixed two bugs found while checking on the simulator:
  1. `AppText` treated `text-center`/`text-xs` as colour utilities, so centred
     headings fell back to black on the dark canvas. The detector now matches
     only real colour utilities.
  2. NativeWind `shadow-*` utilities can remount a subtree outside the router
     context ("Couldn't find a LinkingContext context"). The coloured aura is
     now a plain React Native style in `src/components/ui/aura.ts`; no
     `shadow-*` utility is used anywhere.
- `npx tsc --noEmit` clean, `npx expo lint` 0 errors / 1 pre-existing
  React-Hook-Form warning, `npx jest` **143/143 across 13 suites**,
  `npx expo-doctor` 20/20 checks. Home, Tasks, Stats (both periods), task
  detail (with history and rotation) and the New Task form were visually
  verified on the iOS simulator (Expo Go, SDK 58).
- The previously reported "Last 30 days" Stats crash was the old
  `trend[].date` / `trend[].day` mismatch; it is fixed and pinned by
  `src/app/(app)/(tabs)/__tests__/stats.test.tsx`, and the 30-day view was
  re-checked on the simulator. Zero-completion days now render as empty
  slots instead of minimum-height coral nubs.
- Polish found during those visual checks:
  - Task names use the new `entity` type variant — the display scale without
    the all-caps treatment, so user data is not shouted.
  - The title field validates on blur only once it has content; an
    auto-focused empty field that loses focus no longer opens with a red
    "Give the task a name" error.
  - Date tiles show `2 Dec 2026` instead of raw ISO dates.

**Shared daily completion (2 Dec 2026)**

- A "Shared daily" chore belongs to a group, so the completion sheet now
  pre-selects **everyone on today's assignment** and makes "Who did it?" a
  multi-select: add or remove people before confirming. It is optional —
  clearing the list credits whoever confirms.
- The selection is written as one `performed_by` plus the rest in
  `task_completion_contributors`; `household_stats` splits the point evenly,
  so Breakfast done by Adarsh + Anmol counts **0.5 each**.
- On shared tasks the detail screen and Home's "Recently done" row read
  contributors as co-doers ("Adarsh & Anmol"), not as helpers. Other schedules
  keep the single performer + optional "Who helped?" step.
- **Activity + Stats now read every participant (2 Dec 2026).** The
  completion row is inserted before its contributors, so the old activity
  trigger recorded only the performer ("Adarsh completed Breakfast"). A
  second trigger (`on_completion_contributor_inserted`) rewrites the entry
  after each contributor arrives, and the migration backfills entries that
  were recorded earlier. `household_stats` now also returns
  `participations` (performer **or** contributor) next to `led`, and the
  Stats leaderboard counts that — so Anmol is credited for a shared chore
  even when Adarsh was the recorded performer.
- Migration `00009_shared_completion_visibility.sql`; already applied to the
  cloud project on 2 Dec 2026 with `supabase/REPAIR_shared_completion.sql`.
  The feed for the existing Breakfast now reads
  `Adarsh & Anmol completed "Breakfast"`.
- Pinned by `src/components/task/__tests__/complete-sheet.test.tsx`,
  the Stats fixtures, and SQL assertions in
  `supabase/tests/40_completions.sql` / `50_stats.sql`.

**Multiple flats, switching and leaving (3 Dec 2026)**

- **Flat Settings no longer crashes.** `Leave {active.name}` compiles to a
  two-string array (`['Leave ', 'We4']`), and `Button` used to wrap only a
  single string child in `<Text>`. It now wraps every plain-text child, so
  the label renders and the screen works.
- **Your flats** on the Profile tab lists every membership with its role,
  marks the active one, and switches the whole app to a tapped flat.
- **Join another flat / Create another flat** open from Profile with a back
  control; joining refreshes the membership list and selects the new flat,
  instead of leaving the user on the old one. Creating selects the new flat
  too.
- **Leave this flat** switches to another remaining membership, or sends the
  user to onboarding when it was their last flat. If the database would
  refuse because they are the only admin, the button is disabled with an
  explanation (`ensure_one_admin` still enforces it server-side).
- Pinned by the `Button` array-label regression in `ui.test.tsx`, the
  `FlatSwitcher` tests, and the existing task-detail tests.

**Past completions with an exact time (3 Dec 2026)**

- The completion sheet now has a **When was it done?** picker: a month grid
  (today back 365 days), a Today/Yesterday shortcut, and hour/minute/AM-PM
  steppers. The default is today at the current clock time; a chore opened
  from a past occurrence defaults to that day at noon.
- Picking a date + time stores two things: `completion_date` (the day the
  chore counts against — schedules, stats, history) and `performed_at` (the
  exact instant it happened). The database still rejects future times and
  anything older than a year.
- If the date changes, the client drops the old `assignment_id` so the
  database finds or creates the occurrence for the chosen day instead of
  closing the wrong one.
- **Mark done** is now on the task detail screen as well as the task row, so
  a missed chore can be logged from the chore's own page.
- The exact time is shown in the detail hero, history rows, Home's
  "Recently done" list, and the Activity feed. Activity groups and sorts
  backfilled completions by when they actually happened, not when the button
  was tapped.
- Migration `00010_performed_at.sql` adds the column, backfills existing rows
  with `created_at`, recreates `complete_task` with an 8th
  `p_performed_at timestamptz` argument, and adds the time to the activity
  payload. Existing 7-argument callers still work because the new argument
  is last and optional.
- Built from existing components — no date-picker dependency.
- Pinned by `PerformedAtPicker` in `CompleteSheet`, the new picker
  assertions in `complete-sheet.test.tsx` / `task-detail.test.tsx`, the
  timezone round-trip tests in `scheduling.test.ts`, and
  `40_completions.sql`.

**Task deletion, admin-only management + completion notifications (3–5 Dec 2026)**

- **Delete task** is now admin-only. Admins see a visible **Danger zone** on
  the task detail page as well as **Delete task** in the **More** sheet; both
  open a destructive confirmation that spells out what disappears: the task,
  its schedule, assignments, completions, contributors and rotation history.
  Archiving remains the safe option and keeps history. The edit form also
  offers delete to admins.
- **Creating tasks is admin-only too.** The New FAB, the Tasks header button,
  empty-state create actions and `/task/new` are hidden or blocked for
  ordinary members, so the app never offers an action the database will
  reject.
- The database enforces the same rules: a `BEFORE INSERT` trigger on `tasks`
  (needed because `save_task` is `SECURITY DEFINER`), admin-only
  `tasks_insert` / `tasks_delete` policies, and an admin-only `delete_task`.
  Deletion logs `deleted the task "…"` to Activity before the row disappears,
  and foreign-key cascades clean up everything else. `entity_id` deliberately
  has no FK so the audit entry survives.
- The flat switcher and the active-household provider both de-duplicate by
  household id, so even a stale or malformed response cannot render two rows
  with the same React key (`We4` appears once).
- **Completing a task now pushes the other flatmates.** A trigger on
  `task_completions` builds one message per other member and posts the batch
  to Expo's push service through `pg_net` after the transaction commits.
  Completing, editing, or backfilling a completion therefore cannot fail just
  because a phone is unreachable.
- The notification says who acted and what they did, for example
  `Ankit completed "Lunch"` (or `Ankit marked "Groceries" done for Adarsh`).
  The body shows the exact `performed_at` time and flat name, and the data
  payload carries `taskId` so tapping the notification opens the task.
- Recipients respect `completion_notifications`, skip the person who pressed
  the button, include every registered device, and honour quiet hours
  (including windows that cross midnight) in the flat's timezone. Missing
  preference rows default to on.
- Push tokens are registered with the EAS `projectId` from `app.json`.
  Remote push needs a **development/release build** and FCM credentials;
  Expo Go on Android has not supported remote push since SDK 53.
- **Android push also needs the Firebase client config.** A build without
  `google-services.json` (and `expo.android.googleServicesFile` in `app.json`)
  can install and run, but `getExpoPushTokenAsync` cannot return a token, so
  `device_push_tokens` stays empty. See the FCM setup steps below.
- Pinned by `70_delete_and_push.sql` (admin-only create/delete permissions,
  cascades, audit, recipients, opt-out, quiet hours, deep-link data), the
  delete/danger-zone and non-admin assertions in `task-detail.test.tsx`, the
  non-admin create assertions in `tasks.test.tsx`, and `npx tsc --noEmit` /
  `npx jest` (165 tests).
- Verified on the Android emulator (5 Dec 2026): the task detail page shows the
  **Danger zone** with **Delete task permanently**, and the confirmation reads
  **Delete forever**. The admin-only create/delete rules were also applied to
  the hosted project and verified in `pg_trigger` / `pg_policies` /
  `pg_get_functiondef`.

**Lightweight build and faster startup (5 Dec 2026)**

Phase 1 of the performance plan — smaller APK and less work before the first
useful frame. Phase 2 (a single `household_day` RPC, collapsing Home's query
fan-out, and virtualised lists) is intentionally still open.

- **Sentry removed.** No DSN was configured, so the SDK was dead weight in the
  APK. `src/lib/monitoring/index.ts` is now a dev-only `console.warn`; production
  stays quiet until a real provider is wired in.
- **Fonts trimmed by subpath imports.** The root package imports pulled every
  weight and italic into the bundle. The app now imports only the four weights
  it uses, and `expo export` bundles **4 font files (392 KB)** instead of
  **35 files (3.47 MB)**.
- **Icons optimised.** `icon.png` went from **617 KB to 100 KB** and
  `android-icon-foreground.png` from **232 KB to 118 KB**, with no visible
  change at launcher sizes (both remain 1024×1024).
- **Completion sheets mount on demand.** `TaskCard` no longer creates a hidden
  `CompleteSheet` (Modal + NetInfo listener + offline-queue query) for every
  chore on screen; the first tap mounts it and it stays mounted for the exit
  animation.
- **Push registration is deferred.** `registerForPush` runs through
  `requestIdleCallback` after the first screen paints instead of competing with
  the dashboard's queries and permission prompt.
- **Query cache tuned.** The global stale window is 60 s with a 30 min garbage
  collection window; households, members, tasks, rotations and stats use 5 min
  because their mutations invalidate those keys explicitly. Home's loading gate
  now also waits for the completion query, so it cannot flash "nothing
  scheduled" before today's ticks arrive.
- **Release build settings.** `app.config.js` enables R8 and resource shrinking
  for Android release builds. The new `preview-arm64` EAS profile ships only
  `arm64-v8a` native libraries; the universal `preview` profile remains for
  x86_64 emulators.
- Verified with `npx tsc --noEmit`, `npx expo lint` (0 errors, one pre-existing
  React Hook Form warning), `npx jest` (**174 tests / 17 suites**),
  `npx expo-doctor` (**20/20**) and `npx expo export --platform android`.
- v12 (commit `b66de3e`) is **34.2 MB** (`34,208,122` bytes), arm64-v8a only:
  22.5 MB native libraries, 6.5 MB dex, 5.0 MB JS, 4 fonts (0.37 MB) and
  0.13 MB of PNG resources. Cold start on the Android emulator was
  **429–737 ms** across three runs (v11 was 406–677 ms). The 10 Dec size pass
  brought this down to **29.76 MB** in v14.

### App-size optimisation (10 Dec 2026)

A dependency and asset audit removed everything that had no remaining code
path. The rule was evidence first: if a package or file could not be proven
unused, it stayed.

**Removed**

- `expo-image-picker` and `expo-secure-store` had zero imports. Their config
  plugins, the iOS `NSPhotoLibraryUsageDescription` string and the Android
  `RECORD_AUDIO` permission went with them. Sessions already use AsyncStorage.
- `prettier-plugin-tailwindcss` was a dev dependency with no Prettier config
  or `prettier` package, so it could never run.
- Template artwork: `assets/expo.icon/`, `tabIcons/`, the Expo badges/logos,
  React logos, `android-icon-background.png`, `splash-icon.png`,
  `logo-glow.png` and `tutorial-web.png`. `assets/` is now **184 KB** and
  contains only the five generated brand files.
- `useRecentCompletions` (no callers), the unused `SearchLine` icon export,
  and the `reset-project` template script and its npm script.

**Kept on purpose**

- `react-native-reanimated` and `react-native-worklets`: NativeWind's
  `react-native-css-interop` static-requires Reanimated, and gesture-handler
  imports its Reanimated utilities. Expo Router also pulls
  `react-native-drawer-layout`, which declares both as peers. Removing them
  would fail the Android bundle, so they stay.
- `react-native-gesture-handler`, `react-native-screens` and
  `react-native-safe-area-context`, all required by Expo Router or its
  navigation stack.

**Release packaging**

`app.config.js` now sets three `expo-build-properties` options for Android
release builds:

- `enableBundleCompression: true` stores the Hermes bundle deflated in the
  APK. The current export is 6.44 MB uncompressed and 2.61 MB gzipped; the
  cost is a small amount of extra startup work.
- `gifEnabled: false` and `webpEnabled: false` drop the unused GIF and WebP
  decoders (~0.8 MB of native libraries). Profile photos are JPEG/PNG, so
  React Native `Image` still works normally.

**Measured/verified**

- `npx expo export --platform android`: 6,435,658-byte Hermes bundle after the
  dead-code prune (6,437,256 bytes before), 2,605,137 bytes gzipped.
- `npx tsc --noEmit` clean, `npx expo lint` 0 errors (the same one React Hook
  Form warning), Jest **182 tests / 18 suites**, `npx expo-doctor` **20/20**.
- The v14 APK is **29,758,741 bytes (28.4 MiB)**, down from v13's
  34,213,270 bytes — **4.45 MB (13%) smaller**. The JS asset alone dropped
  from 5.02 MB stored to 1.98 MB deflated, native libraries from 22.54 MB to
  21.76 MB and dex from 6.49 MB to 6.06 MB. See **Latest builds** for the
  full entry.

### Household activity page (10 Dec 2026)

The audit trail is now a first-class stack page instead of a hidden tab.

- **Route.** `/household/activity` opens from the Home feed's **Feed** link
  and from Flat settings → **Household activity**, with a normal back button.
  The old hidden `(tabs)/activity` route was removed; the feed lives in one
  shared `HouseholdActivityScreen` component. This also fixes the Home
  **Feed** button, which pointed at the hidden tab route and did nothing when
  tapped.
- **All activity.** Every `activity_logs` row is shown newest first, grouped
  by day in the flat's timezone, 30 rows per page with **Load older
  activity**.
- **Completion detail.** Each completion row adds a second line reading
  `Checked by <account> (<time>)`, with the clock time taken from
  `performed_at`, so a chore logged late still reads as when it happened. The
  day group header carries the date, so rows show the time only. The performer
  is only named in the summary, which already credits everyone who took part;
  there is no separate `Done by` line. Names fall back to whatever the member
  list can resolve; the summary text remains the source of truth for members
  who have left.
- **Name pills.** Performer names in the summary and the checker in the
  `Checked by` line render as rounded tinted pills. The tint is derived from
  the name, so a flatmate keeps the same colour across rows, and shared
  completions show one pill per person. Only the leading actor names are split
  from the action text, so a name that appears inside a quoted task title stays
  plain. The pills sit inline with the sentence and wrap without breaking it
  into columns; a long action wraps underneath its names instead of dropping
  the whole sentence to a new line.
- **Layout.** A quiet grouped list: each day header carries its label and a
  small mono count, rows use 14 px body copy with 11 px metadata, and the old
  leading bullet dots were removed so every row aligns to the card padding.
  The `Checked by` label, its time and the standalone timestamps use the same
  white as the summary; hierarchy comes from size and the tinted name pills.
  The pills use a soft fill with no border and match the type size around
  them. Pagination is a ghost text action, and the screen supports
  pull-to-refresh alongside the header button.
- Verified with `npx tsc --noEmit`, `npx expo lint` (0 errors, the same one
  React Hook Form warning) and Jest **197 tests / 19 suites**.
- Verified on the emulator in v16: Home → **Feed** and Flat settings →
  **Household activity** both open the page with a working back button; a
  test completion rendered `Done by Preview User · Checked by Preview User`
  with its time. (v16 predates the `Checked by <name> (<time>)` layout.)
- Verified the current layout in Expo Go on the emulator (We4): shared
  completions, actor-prefixed rows and the completion detail line all render
  the tinted pills with a full-radius edge, and completion rows read
  `Checked by <name> (<time>)` with no separate `Done by` line. Every row
  shows the clock time only; the day group header carries the date. Rows align
  without bullet dots, the day counts sit at the end of each hairline, long
  summaries wrap under their names, and the ghost **Load older activity**
  action closes the list.

### Compact UI pass + push client hardening (10 Dec 2026)

The UI was tightened rather than redesigned: same Midnight Categorical
Dashboard tokens, less padding and fewer repeated elements.

- **Global scale.** `Screen` now uses `px-4`, a smaller header (`mb-3`,
  `pt-2`), a `gap-3` body and `pb-24` scroll padding. `Card` is `rounded-md`.
  The type scale is `display` 28/28, `title` 20/22, `body` 14, muted 13 and
  `numeral` 22/22; the display and title sizes include tighter tracking.
- **Task rows.** `TaskCard` is `px-3 py-2.5`, with a 40 px `CategoryIcon`,
  36 px complete/undo buttons, 18 px avatars and a 13 px chevron. The action
  sheet still opens on demand.
- **Home.** The eyebrow combines the date and flat name; the greeting is the
  only title (no separate subtitle). The three large metric tiles and the
  separate "Recently done" list were removed. One progress card shows the
  done/total count, percentage, bar and inline done/pending/overdue counts,
  and the activity feed previews three items. Pull-to-refresh replaces the
  bottom **Refresh** button.
- **Other tabs.** Tasks groups use tighter `gap-2`/`gap-3` spacing, Stats
  cards use `p-3.5`, Activity rows are `px-3.5 py-2.5`, and Profile uses a
  56 px avatar with compact preference rows. `TabBar` icons are 20 px, the
  FAB is 48 px, and `EmptyState` gained a denser compact variant.
- **Push registration is now stateful.** `registerForPush` returns
  `{ status, token?, message? }` (`registered | denied | undetermined |
  unsupported | error`), accepts `prompt: false` for silent refreshes,
  creates the Android notification channel before requesting a token, and
  deletes a rotated token before upserting the new one. FCM/Firebase errors
  are mapped to "Push is not configured in this Android build yet" instead
  of leaking a native message.
- **Push is visible and current.** Profile has a **Push alerts** row with
  **Enable / Settings / Retry** handling and an explanation for emulators.
  Tokens refresh when the app returns to the foreground (without prompting
  again), and sign-out deletes this device's token so a departed flatmate
  stops receiving alerts.
- **Firebase config is automatic.** `app.config.js` adds
  `android.googleServicesFile` only when `google-services.json` exists in the
  project root, and warns during an EAS build when it is missing. No manual
  `app.json` edit is needed once the file is downloaded.
- Verified with `npx tsc --noEmit`, `npx expo lint` (0 errors, one
  pre-existing React Hook Form warning) and `npx jest` (**182 tests / 18
  suites**). The new `register-for-push.test.ts` covers the simulator guard,
  silent refresh, token storage/rotation, failed-write safety, the friendly
  missing-FCM message and sign-out cleanup. Home, Tasks, Stats and Profile
  were visually checked in Expo Go on the Android emulator against the real
  **We4** household (6 tasks); the Profile row correctly shows **Unavailable**
  on an emulator because remote push requires a physical device.
- **A new APK is required.** These changes are JavaScript plus native FCM
  configuration, and `expo-updates` is not installed. v13 and earlier do not
  contain them.

### Brand mark refresh (10 Dec 2026)

The old green house/asterisk icon is gone. The new mark is deliberately
minimal: one roof over two rounded flatmate forms, coral `#F7A5A5` with an ink
`#0F0F11` mark. The app icon uses the coral field; the splash keeps a coral
mark on the `#0F0F11` background.

- Every asset is generated from one geometry: `icon.png` (1024), Android
  adaptive foreground and monochrome layers, `splash-logo.png`, and a 64 px
  favicon. `scripts/generate-logo.py` regenerates them; the PNGs total
  ~171 KB.
- `app.json` now sets the adaptive icon background to `#F7A5A5` (it was
  black), and the layers are scaled to 76% for the safe zone.
- `src/components/ui/LogoMark.tsx` renders the same roof-and-two-forms mark in
  the auth screen's brand tile, replacing the generic Home glyph. The tile now
  mirrors the app icon: coral square, ink mark.
- Verified at 48, 72, 96 and 144 px, and through a circular-mask simulation for
  the adaptive icon. A new build is required for the launcher and splash
  changes.

### Password reset flow (5 Dec 2026)

The reset email was opening `http://localhost:3000/#error=...` because the
hosted Supabase project did not allow the app's custom scheme as a redirect.
Supabase silently replaced the requested `flatmate://reset-password` with the
project's Site URL. The app-side flow is now wired for all three link shapes
Supabase can send:

- **Implicit:** `flatmate://reset-password#access_token=…&refresh_token=…&type=recovery`
- **PKCE:** `flatmate://reset-password?code=…`
- **Token hash:** `flatmate://reset-password?token_hash=…&type=recovery`

How it works:

1. `sendPasswordReset` calls `Linking.createURL('reset-password')`, so a
   standalone build asks Supabase to return to `flatmate://reset-password` and
   Expo Go uses its `exp://…/--/reset-password` URL.
2. `AuthProvider` listens for the deep link, parses it in
   `src/lib/auth/recovery.ts`, and exchanges the credentials with
   `setSession`, `exchangeCodeForSession` or `verifyOtp`.
3. `isPasswordRecovery` is set **before** the session is attached. Without that,
   `AuthLayout` would see a session and redirect to the tabs before the user
   could choose a new password.
4. The reset screen shows a loading state while the link is exchanged, a
   friendly expired/invalid state for used or broken links, then calls
   `updateUser({ password })`.
5. After the password changes the app signs out and returns to sign-in, so the
   recovery session cannot leak into the app.

**Required hosted config** — Authentication → URL Configuration:

- **Site URL:** keep `http://localhost:3000` for web development. The reset
  request supplies its own `redirectTo`, so this is only the fallback.
- **Redirect URLs:** add
  - `flatmate://**`
  - `exp://**`
  - `http://localhost:3000/**`

Without the `flatmate://**` entry, every reset email will keep falling back to
the Site URL. Request a **fresh** reset email after saving; old links are
single-use and expire after one hour.

This was applied to the hosted FlatMate project on 5 Dec 2026: the dashboard
lists all three URLs and keeps the Site URL at `http://localhost:3000`.
Verified end to end on v13 after saving the allowlist: the real Supabase reset
email was opened in Android Chrome, Supabase redirected to
`flatmate://reset-password`, the installed app opened the form at cold start,
the password update succeeded, the app signed out to sign-in, the new password
returned HTTP 200 from the token endpoint, and the previous password returned
`invalid_credentials`. The expired-link state was tested through the same
browser hand-off. The parser and message mapping are covered by
`src/lib/auth/__tests__/recovery.test.ts`.

If link scanners consume the one-time token before the user taps it, change the
Recovery email template to the token-hash form; the app already supports it:

```html
<a href="flatmate://reset-password?token_hash={{ .TokenHash }}&type=recovery">
  Reset password
</a>
```

---

## Design system — Midnight Categorical Dashboard

The app is **dark-only by design**: the root layout pins NativeWind to the
`dark` scheme and `app.json` sets `userInterfaceStyle` to `"dark"`, so there is
no light theme to keep in sync.

### Colour tokens (`tailwind.config.js`)

| Token | Hex | Used for |
| --- | --- | --- |
| `background` | `#0F0F11` | App canvas |
| `surface` | `#1A1A1C` | Cards, inputs, tab bar |
| `surface-alt` | `#27272A` | Nested tiles, unselected chips |
| `border` | `#3F3F46` | Every hairline |
| `on-surface` | `#FAFAFA` | Primary text |
| `on-surface-variant` | `#A1A1AA` | Secondary text |
| `primary` (coral) | `#F7A5A5` | Primary action, active tab, focal bar |
| `secondary` (periwinkle) | `#8E99F3` | Selected filter chips |
| `accent` (butter) | `#FCE570` | Sync/offline notices |
| `success` (mint) | `#4ADE80` | Completed |
| `error` | `#EF4444` | Overdue / destructive |
| `violet` | `#C084FC` | Garbage category |
| `coral` (chart) | `#FF8577` | Stats bars |

Separation comes from **hairline borders, never drop shadows**. The only
coloured glow (`AURA` in `src/components/ui/aura.ts`) is reserved for the
centre tab-bar FAB and the single focal card on a screen (Home progress,
task-detail "who did it last"). It is a plain React Native shadow style, not a
NativeWind `shadow-*` utility — the utility's variable-upgrade path can
remount a subtree outside the router context and crash with "Couldn't find a
LinkingContext context".
Radii follow `sm 4 / md 12 / lg 16 / xl 24 / full`. Category colours live in
`CATEGORY_TINTS` (`src/components/ui/CategoryIcon.tsx`) and are used for the
task tile, filter dots and stats bars.

### Typography

Loaded in `src/app/_layout.tsx` with `expo-font`:

- **Space Grotesk 700** (`font-heading` / `font-display`) — headlines and big
  numerals. The design's "900" look is this 700 face with tight tracking;
  Google Fonts does not ship Space Grotesk 900.
- **Plus Jakarta Sans 500/700** (`font-sans` / `font-label`) — body copy and
  the all-caps, wide-tracked micro-labels (`text-2xs uppercase tracking-[1.2px]`).
- **JetBrains Mono 500** (`font-mono`) — ratios, percentages and tabular
  numbers.

`AppText` (`src/components/ui/Card.tsx`) is the only text primitive screens
should use; it applies the default `text-on-surface` colour only when the
passed `className` has no `text-*` utility, so overrides are deterministic.

### Icons

`src/components/ui/icons.tsx` is **generated** from `@iconify-json/solar`
(bold variant) into local `react-native-svg` paths — there is no icon runtime
dependency. The generator lives at
`/private/var/folders/.../opencode/solar-icons/generate.js`; regenerate it and
copy the output over `src/components/ui/icons.tsx` after changing the icon
list. The module exports `Icon`, every icon by its Lucide-compatible name, and
`tintFromClassName`, which resolves `text-*` classes to concrete hex values so
icons tint correctly even where SVG `currentColor` does not propagate.

### Logo, splash and icon

The mark is one roof over two rounded flatmate forms, drawn in coral
(`#F7A5A5`) and near-black (`#0F0F11`). It replaces the old green
house/asterisk artwork.

- `src/components/ui/LogoMark.tsx` — the mark as an SVG, used by the auth
  brand tile.
- `assets/images/icon.png` — the 1024×1024 master launcher icon (coral field,
  ink mark).
- `android-icon-foreground.png` / `android-icon-monochrome.png` — adaptive
  layers generated from the same geometry at 76% scale so the roof stays
  inside the safe zone; `backgroundColor` is `#F7A5A5` and the monochrome
  layer is a white alpha silhouette.
- `splash-logo.png` — coral silhouette on transparency, shown on the
  `#0F0F11` splash at 140px.
- `favicon.png` — 64×64 web icon.

The PNGs are generated by `scripts/generate-logo.py`; install Pillow and run
it after changing the geometry:

```bash
python3 -m pip install --user pillow
python3 scripts/generate-logo.py
```

---

## Apply the database to your Supabase project (required — one time)

**Symptom before this is done:** "Create flat" (and every other screen that
touches data) fails, because your cloud project has no tables yet. The app
checks will all say `404` for tables while `/auth` says `200` — that is the
signature of *valid credentials, empty database*. Your `.env` is fine.

### Option A — Supabase Dashboard, ONE paste (nothing to install)

1. Open <https://supabase.com/dashboard> and select your project
   (`amxtratgdmowqzmyvktq`).
2. In the left sidebar click **SQL Editor**.
3. Open **`supabase/SETUP_ALL.sql`** in this repo, select *all* of it
   (~3100 lines), paste it into the editor, and click **Run**. Wait for
   *"Success. No rows returned"*.
4. You must then see a result row: **`tables_created | 16`**. Retry
   "Create flat" — it should work now.

Notes:

- This file is `00001 → 00013` concatenated in order, byte-for-byte, plus a
  guard that **stops a second run** before it can damage anything. So it is
  safe to paste once and re-paste only if the first run failed midway.
- Verified locally: applied to a fresh empty database, the full SQL suite
  passes against it, and a second run is blocked by the guard.

### Option A′ — Supabase Dashboard, one file at a time (equivalent)

1. Open the **SQL Editor** as above.
2. In this repo open `supabase/migrations/` and, for **each file in order**,
   copy its entire contents, paste into the editor, and click **Run**. You
   want *"Success. No rows returned"* every time:

   | # | File | What it creates |
   |---|---|---|
   | 1 | `00001_schema.sql` | 15 tables, enums, triggers |
   | 2 | `00002_security_helpers.sql` | `SECURITY DEFINER` helpers used by RLS |
   | 3 | `00003_household_functions.sql` | `create_household`, invites, members |
   | 4 | `00004_task_functions.sql` | `save_task`, scheduling engine |
   | 5 | `00005_completion_rotation.sql` | `complete_task`, `undo`, rotation |
   | 6 | `00006_activity.sql` | activity feed + `household_stats` |
   | 7 | `00007_rls.sql` | row-level security on every table |
   | 8 | `00008_cover_and_swap.sql` | `assignment_covers` audit table + `cover_assignment` / `swap_assignment_members` |
   | 9 | `00009_shared_completion_visibility.sql` | activity summaries + `participations` in `household_stats` |
   | 10 | `00010_performed_at.sql` | exact performed-at time + 1-year backfill |
   | 11 | `00011_task_delete.sql` | permanent `delete_task` + audit entry |
   | 12 | `00012_completion_push.sql` | pg_net completion pushes + preferences/quiet hours |
   | 13 | `00013_admin_task_management.sql` | admin-only task creation and deletion |

3. **Order matters** and each file runs **exactly once** (`create type` is not
   repeatable). If a run prints an error, stop and copy the exact text.
4. Verify (SQL Editor):

   ```sql
   select count(*) from information_schema.tables
   where table_schema = 'public' and table_type = 'BASE TABLE';
   ```

   Expect **16**, then retry "Create flat".

### If sign-up says "Something went wrong"

The Supabase **built-in email service** is for testing only and allows about
two messages per hour. Once that quota is used, GoTrue answers with HTTP 429
`over_email_send_rate_limit`; builds before `1ef4c95` did not recognise that
code and showed the generic fallback.

- **Current setting (2 Dec 2026):** *Confirm email* is **off** for this
  project, so signing up creates the account and returns a session
  immediately — no email is sent, and the hourly limit no longer applies.
- To check or change it: **Authentication → Sign In / Providers → User
  Signups → Confirm email → Save**.
- If you want confirmation emails, configure a real SMTP provider
  (**Authentication → Emails → SMTP Settings**, e.g. Resend or Brevo) and
  turn *Confirm email* back on. Do not rely on the built-in mailer for real
  users.
- The app now maps `over_email_send_rate_limit`, `email_address_invalid`,
  `email_exists`, `unexpected_failure` and the trigger/SMTP messages to
  readable text in `src/lib/supabase/errors.ts`, with tests in
  `src/lib/supabase/__tests__/errors.test.ts`.

### If "Create flat" still says "Something went wrong"

Your account may predate the migrations (you registered before the tables
existed), so `public.profiles` has no row for you and the foreign key on
`households.created_by` rejects the insert. Paste
**`supabase/REPAIR_missing_profiles.sql`** into the SQL Editor, run it, and
confirm it returns `missing_profiles | 0`. It is safe to re-run.

### If "Create invite code" fails with `42883 … gen_random_bytes`

`gen_invite_code()` runs as `security definer` with
`search_path = public, pg_temp`, and Supabase keeps pgcrypto in the
`extensions` schema — a search_path that locked function cannot see, so the
old implementation raised `function gen_random_bytes(integer) does not exist`
on the hosted database (a plain local install put pgcrypto in `public`, which
is why local tests missed it). The function now uses core PostgreSQL only
(`md5` / `random` / `clock_timestamp` / `gen_random_uuid`). Paste
**`supabase/REPAIR_invite_codes.sql`** into the SQL Editor, run it, and
confirm it returns one row `sample_code | <10 characters>`. It is safe to
re-run; the local harness now mirrors Supabase's `extensions` schema so this
bug is caught by `./scripts/db-local.sh`.

### If "Reassign an occurrence" fails (cover / swap)

The cover-and-swap feature lives in migration
`00008_cover_and_swap.sql`. If a project was set up before it existed, the
task detail sheet's **More → Reassign an occurrence** action will not work
(the database has no `assignment_covers` table or `cover_assignment`
function). Paste **`supabase/REPAIR_coverage.sql`** into the SQL Editor, run
it, and confirm you get **five rows, every one `ok = t`**:

```
         object          | ok
--------------------------+----
 assignment_covers        | t
 covers_select_policy     | t
 cover_assignment()       | t
 swap_assignment_members()| t
 anon_blocked_from_cover_and_swap | t
```

It is safe to re-run (only `create … if not exists` / `create or replace`),
and it also installs the version of `materialize_assignments` that never
deletes an occurrence carrying a recorded cover.

### If a shared chore shows only one person (Activity / Stats)

Migration `00009_shared_completion_visibility.sql` fixes two read surfaces
that ignored contributors: the activity summary named only the recorded
performer, and the Stats leaderboard counted only completions a member *led*.
A project set up before it needs the repair once:

1. Open **SQL Editor** in the Supabase dashboard.
2. Open **`supabase/REPAIR_shared_completion.sql`** in this repo, select all of
   it, paste it into the editor.
3. Click **Run**. Supabase may warn that the query contains a destructive
   operation (it replaces a trigger); click **Run query** to continue.
4. Wait for *"Success. No rows returned"*.
5. Open **Activity** — a shared chore should read like
   `Adarsh & Anmol completed "Breakfast"`. Open **Stats** — both people should
   show a `done` count for it.

It is safe to re-run, and it backfills activity entries recorded before the
fix. **This project was repaired on 2 Dec 2026**; the existing Breakfast
completion now names both people.

### If past completions fail or the History time is missing

Migration `00010_performed_at.sql` adds `task_completions.performed_at`,
replaces `complete_task` with the 8-argument version, and records the exact
time in the activity payload. A project set up before 3 Dec 2026 needs it
once:

1. Open **SQL Editor** in the Supabase dashboard.
2. Paste all of **`supabase/migrations/00010_performed_at.sql`** and run it.
3. Wait for *"Success. No rows returned"*. Existing completions are
   backfilled with their `created_at` time.
4. Reload the app. If the RPC still says the function does not exist, wait a
   few seconds for PostgREST to reload its schema cache and retry.

It is safe to re-run (`add column if not exists`, and the function is
dropped and recreated). This is required before the app's
**Mark done → When was it done?** picker can save a completion on the hosted
project.

### If Delete task is missing or completing a task does not notify anyone

Three migrations add these features:

- **`00011_task_delete.sql`** — permanent `delete_task` with an audit entry.
- **`00012_completion_push.sql`** — the completion trigger, recipient query,
  and `pg_net` delivery.
- **`00013_admin_task_management.sql`** — restricts task creation and deletion
  to household admins.

Paste all three into the SQL Editor and run them. `00012` enables `pg_net` when
the extension is available (it is on Supabase). They are safe to re-run
(`create or replace`, `drop trigger if exists`, `drop policy if exists`, and
`create extension if not exists`).

Notifications only reach members who have a registered device token. Tokens
are created by opening the app on a **development/release build** and allowing
notifications; Expo Go on Android cannot receive remote push since SDK 53.
Also confirm the member has **Completion alerts** enabled on Profile and is
not inside their quiet hours.

### Option B — hand me the database password

Tell me the password (Settings → Database in the dashboard) and I will apply
all thirteen files from this machine with `psql` and re-verify every table for
you. Rotate the password afterwards if you prefer.

### Option C — Supabase CLI

`npx supabase login` → `npx supabase link --project-ref amxtratgdmowqzmyvktq`
→ `npx supabase db push` (it will ask for the database password).

---

## Share the app as an APK (EAS cloud build)

No Xcode/Android Studio needed — Expo builds it in the cloud and gives you a
download link you can send to anyone on Android.

### One-time setup

1. Log in to Expo (free account): `npx eas-cli@latest login`.
2. The project is already linked (`extra.eas.projectId` in `app.json`).

### Latest builds

**v16 — household activity page and fixed Feed link (10 Dec 2026)**

- **APK:** https://expo.dev/artifacts/eas/hWAfwIvOao8Gbm9NIWf4PJIA5ON4YuoB7U-l4ein_p8.apk
- **Build page:** https://expo.dev/accounts/ankitsensei/projects/FlatMate/builds/3098f74b-9193-4236-b6b3-015d96dbf39b
- versionName `1.0.0`, versionCode `16`, commit `e7960f1`, **29.76 MB**
  (`29,758,505` bytes), arm64-v8a only
- Adds the **Household activity** stack page: every activity row, grouped by
  day, with `Done by <performer> · Checked by <account>` and the actual
  completion time on task completions. Reachable from Home → **Feed** and
  Flat settings → **Household activity**.
- Fixes the Home **Feed** button, which pointed at a hidden tab route and did
  nothing when tapped. The hidden `(tabs)/activity` route was removed.
- Verified on the Android emulator: both entry points open the page with a
  working back button, and a real completion rendered the performer, checker
  and time. Launch took **468 ms** after install.
- Push notifications are unchanged from v14: still built without
  `google-services.json` and without an FCM V1 credential.
- Supersedes v14; includes the new brand, compact UI, size work and password
  reset fix.

**v14 — size optimisation and brand refresh (10 Dec 2026)**

- **APK:** https://expo.dev/artifacts/eas/N4qLn7KIUbYNZGnjPQlwWE3vUnzi0Em6E-Fgra7mcnk.apk
- **Build page:** https://expo.dev/accounts/ankitsensei/projects/FlatMate/builds/c8bfcaeb-5973-40f6-afd1-038dc866a59a
- versionName `1.0.0`, versionCode `14`, commit `eeea0e2`, **29.76 MB**
  (`29,758,741` bytes), arm64-v8a only — **4.45 MB (13%) smaller than v13**
- Breakdown vs v13: native libraries 21.76 MB (was 22.54), dex 6.06 MB
  (was 6.49), JS asset 1.98 MB stored (was 5.02; the 5.29 MB Hermes bundle is
  now deflated to 2.08 MB), `resources.arsc` 0.86 MB (was 0.97), fonts
  0.37 MB and PNG 0.15 MB.
- Includes the new brand mark, the compact UI and push client hardening, and
  removes `expo-image-picker`, `expo-secure-store`, the unused GIF/WebP
  decoders, template assets and dead code. It supersedes v13 for password
  resets; v16 supersedes this build.
- Launch on the Android emulator: 853 ms on the first run, then 704 ms and
  551 ms warm. No startup errors in logcat.
- **Push notifications still will not arrive:** built without
  `google-services.json` and no FCM V1 credential. Complete the FCM steps
  above and rebuild.

**v13 — password reset deep links (5 Dec 2026)**

- **APK:** https://expo.dev/artifacts/eas/XaCJSlyBS_sQSHlEFfCgTKM3J5YtJfS90VU5qwX9Sb0.apk
- **Build page:** https://expo.dev/accounts/ankitsensei/projects/FlatMate/builds/f42a7cb8-ccb0-4346-9604-fcdf1156c969
- versionName `1.0.0`, versionCode `13`, commit `3f026ab`, **34.2 MB**
  (`34,213,270` bytes), arm64-v8a only
- Includes the recovery deep-link parser and exchange, the auth-layout recovery
  guard, the reset screen's loading/expired states, sign-out after the password
  change, and the rotation-cache invalidation from `7585daf`.
- **This build and later include the password-reset fix.** The hosted
  Supabase Redirect URLs above are saved, so the reset email now opens the
  app; v14 supersedes this build.

**v12 — smaller APK and faster startup (5 Dec 2026)**

- **APK:** https://expo.dev/artifacts/eas/jLPet6xS64cGKbJ6tO2Upn3ygRc9IxSD5xkauaNCu3U.apk
- **Build page:** https://expo.dev/accounts/ankitsensei/projects/FlatMate/builds/039a5142-7dd5-49de-a371-1442ee8b40ad
- versionName `1.0.0`, versionCode `12`, commit `b66de3e`, **34.2 MB**
  (`34,208,122` bytes), arm64-v8a only
- Phase 1 build: 22.5 MB native libraries, 6.5 MB dex, 5.0 MB JS, 4 fonts
  (0.37 MB), 0.13 MB PNG resources. Cold start **429–737 ms** on the emulator.
- Does **not** include the password-reset fix or the rotation-cache fix.

**v11 — admin-only task create/delete (5 Dec 2026)**

- **APK:** https://expo.dev/artifacts/eas/V-Y9ztgiEGSU_YOzeTALJsVOfcD3ySiO5u9mjTheRQE.apk
- **Build page:** https://expo.dev/accounts/ankitsensei/projects/FlatMate/builds/85ed2b9c-e03e-440f-b9d7-e384c3bbffcc
- versionName `1.0.0`, versionCode `11`, commit `0486f74`, 108.6 MB
- Universal APK (`preview` profile): arm64-v8a + armeabi-v7a + x86 + x86_64
- Includes the admin-only create/delete trigger and policies, the task-detail
  **Danger zone**, and the household de-duplication fix.
- **Push notifications still will not arrive from this APK:** it has no
  Firebase client config (`google-services.json`) or FCM credential. The
  database side is live; finish the FCM steps above and rebuild.

**v10 — multi-flat, past completions, deletion (3 Dec 2026)**

- **APK:** https://expo.dev/artifacts/eas/HEoVjzLsj_LJf5gEYMyOrrO0RZW_jRFqkISp8nX5L4U.apk
- **Build page:** https://expo.dev/accounts/ankitsensei/projects/FlatMate/builds/ccf54100-f951-449d-83c3-f6742b166171
- versionName `1.0.0`, versionCode `10`, commit `73e6cbb`, 104 MB
- `com.flatmate.app`, minSdk 24 (Android 7.0+), targetSdk 36, signed
  release build, arm64-v8a + armeabi-v7a + x86 + x86_64
- Includes multi-flat switching, the exact past-completion picker,
  admin/creator task deletion, and the completion-push database hook.
- Previous build (v9): https://expo.dev/artifacts/eas/3L9nZRAsPE6aZCBpLRL6Mtl-1Kp7KTQTsjd938MgzZE.apk


### Build the APK

```bash
# Universal APK (all ABIs) — use this for an x86_64 emulator.
npx eas-cli@latest build -p android --profile preview

# Smaller phone APK (arm64-v8a only) — use this for real devices.
npx eas-cli@latest build -p android --profile preview-arm64
```

- `preview` and `preview-arm64` are defined in `eas.json`: both produce an
  **.apk** (direct install, no store), while `production` produces the **.aab**
  used by Google Play.
- `preview-arm64` extends `preview` and is the profile to share with users. It
  omits the three emulator/32-bit native slices, which makes the download much
  smaller. The universal `preview` stays available for emulators.
- `app.config.js` enables R8 + resource shrinking for every Android release
  build. It only restricts architectures when EAS sets
  `EAS_BUILD_PROFILE=preview-arm64`; local commands keep all ABIs.
- First build asks to generate an **Android keystore** → answer **Yes**
  (Expo stores it; keep using the same Expo account to keep updating the app).
- When it finishes, EAS prints a link like `https://expo.dev/artifacts/...`.
  Send that link to users: tap → download → install (Android may ask to allow
  installs from the browser).

### App icon and splash

The current mark (10 Dec 2026) is a coral field with a near-black roof and two
rounded flatmate forms. `assets/images/icon.png` is the 1024×1024 master;
`scripts/generate-logo.py` produces the Android adaptive and monochrome
layers, the splash and the favicon from the same geometry. The adaptive
background is `#F7A5A5`, and the foreground/monochrome layers are scaled to
76% so the roof stays inside the launcher safe zone.

Committed sizes: icon 44 KB, foreground 34 KB, monochrome 28 KB, splash 62 KB,
favicon 3 KB. If the mark changes, edit
`scripts/generate-logo.py` and `src/components/ui/LogoMark.tsx` together,
regenerate, and rebuild. See **Design system → Logo, splash and icon** above
for the full reference.


### Environment variables (already uploaded once)

Cloud builds do **not** upload your local `.env` (it is gitignored), so the
Supabase values live in EAS project settings instead:

```bash
npx eas-cli@latest env:list production
```

`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are set for the
`production` and `preview` environments. If you ever rotate them, update both
with `npx eas-cli@latest env:set …` (the anon key is public by design — never
upload the `service_role` key).

### Error monitoring

Sentry was removed on 5 Dec 2026: the app had no DSN, so every call was a
no-op while the native SDK still shipped. `captureException()` in
`src/lib/monitoring/index.ts` logs only in development. To add real monitoring,
wire a provider into that one module — there is no plugin or native config left
to remove.

### Notes for real users

- **Android only** with this APK. iPhone users need TestFlight or the App
  Store (requires an Apple Developer account).
- **Remote push notifications** need FCM credentials (a Firebase project) in
  EAS; local daily reminders work without it.
- Every new build increments the version automatically
  (`appVersionSource: "remote"` + `autoIncrement` on `production`).

---

## Manual actions needed from you

1. **Run the three repair files** (SQL Editor → paste → Run), then reload the
   app. They are all safe to re-run:
   1. `supabase/REPAIR_invite_codes.sql` → expect one row `sample_code |`
      with 10 characters and **no** `42883` error.
   2. `supabase/REPAIR_missing_profiles.sql` → expect `missing_profiles | 0`.
   3. `supabase/REPAIR_coverage.sql` → expect five rows, all `ok = t`
      (this one enables cover / swap on a project created before migration
      `00008`).
   Afterwards retest: **Create invite code**, **Stats → last 30 days**, and
   **task detail → More → Reassign an occurrence**.
2. **[x] Done** — `supabase/SETUP_ALL.sql` applied to the cloud project;
   all 16 tables and every RPC verified reachable (2026-01-11).
3. **[x] Done** — *Confirm email* turned **off** (2 Dec 2026). Sign-up now
   returns a session immediately and never touches the built-in mailer's
   hourly limit; the 429 is also mapped to a readable message in the app.
4. **[x] Done** — `supabase/REPAIR_shared_completion.sql` applied (2 Dec
   2026). The live activity entry for Breakfast now reads
   `Adarsh & Anmol completed "Breakfast"`, and `household_stats` returns
   `participations` so both people appear in the Stats leaderboard.
5. **[x] Done** — `supabase/migrations/00010_performed_at.sql` applied to the
   hosted project (3 Dec 2026). `performed_at` is `NOT NULL`, the 8-argument
   `complete_task` is live, and the picker saved a past completion end to end.
6. **[x] Done** — `00011_task_delete.sql` and `00012_completion_push.sql`
   applied to the hosted project (3 Dec 2026). `delete_task`, the push trigger,
   and the `pg_net` extension are live. The database currently has **0 push
   tokens**, because Expo Go on Android cannot register for remote push.
7. **[x] Done** — `00013_admin_task_management.sql` applied to the hosted
   project (5 Dec 2026). Task creation and deletion are now admin-only in both
   the database and the app; the detail page shows a visible **Danger zone**
   delete button to admins.
8. **[x] Done** — Supabase **Authentication → URL Configuration** (5 Dec
   2026). The Redirect URLs list now contains `flatmate://**`, `exp://**` and
   `http://localhost:3000/**`; the Site URL stays at `http://localhost:3000`
   for web development. The real reset email was then opened on v13 and
   completed end to end.
9. **Android push setup is not finished yet.** The database side is live, but
   the app has no Firebase client config, so no device can obtain a push
   token. To enable it:
   1. Create a Firebase project and add an Android app with package
      `com.flatmate.app`.
   2. Download `google-services.json` into the project root. `app.config.js`
      detects it automatically and adds `expo.android.googleServicesFile`, so
      no `app.json` edit is required (the file is safe to commit).
   3. In Firebase → Settings → Service accounts, generate a private key and
      upload it with `npx eas-cli@latest credentials` → Android → Google
      Service Account → FCM V1.
   4. Rebuild `preview-arm64` or `development`, install on at least two
      physical Android devices, allow notifications, and confirm rows appear
      in `device_push_tokens`.
   5. Complete a task on one device and confirm the other receives
      `"<Name> completed \"<Task>\""` and tapping it opens that task.
   Expo Go cannot receive remote push on Android since SDK 53; local daily
   reminders still work there. **APKs v10–v13 were built before this
   setup** and also predate the compact UI and push-client changes, so their
   notifications will not arrive; a later build is required.
10. EAS build/submission credentials when you ship (steps will be provided).
