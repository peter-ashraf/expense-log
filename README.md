# Credit Card Expenses

Offline-first expense tracker (PWA) that syncs to a Google Sheet through a small Apps Script API.

- `index.html`, `css/`, `js/`, `sw.js`, `manifest.webmanifest`, `icons/` - the static app (host on GitHub Pages).
- `apps-script/Loader.gs` (recommended) - paste once into the Google Sheet's Apps Script project (Extensions > Apps Script), set `API_KEY`, run `setupNewSheet` (or `setupAfterImport` on an existing sheet) once, then Deploy > Web app (Execute as: Me, Access: Anyone). Automatically loads the newest `apps-script/Api.gs` with zero GCP/Apps Script API setup. (`apps-script/Api.gs` can also be pasted directly.)
- `tests/api.test.js` - `node tests/api.test.js` checks the Apps Script logic against an in-memory fake of Sheets;
  `node tests/subs.test.mjs` checks the subscription suggestion rules, `node tests/copytotal.test.mjs` the selection-total copy helpers, `node tests/swipesnap.test.mjs` the swipe snap rules, `node tests/longpress.test.mjs` the Activity long-press logic, `node tests/installments.test.mjs` the
  installment plan maths and statement cycles.

The app has no secrets. On first launch enter the web-app URL and access key (or open `.../#u=<url>&k=<key>` once).
Try it without a backend using "Try the demo".


## Spending accounts (v3.0)

Entries belong to an account (Credit Card, Cash, ...), each with an optional monthly limit.

- The sheet gains a hidden column H `Account` on month tabs (blank = the main account) and an `Accounts` tab
  (`Account | Type | Monthly Limit | Archived`, first row = main account). Columns A-G, the balance formulas,
  Summary and Categories are untouched: the balance chain still totals every account together.
- Older app versions keep working against the new script, and the new app falls back to a single account
  against an older script (Settings shows a hint to update it).
- Excel/CSV export adds a trailing `Account` column and an `Accounts` sheet only when there is more than one
  account; import reads the column when present.
- After pasting the updated `apps-script/Api.gs`, deploy a new version (Deploy > Manage deployments > New version).


## View-only links (v3.17)

Settings > Share view-only makes a link for one person (name, optional note): `.../#v=<web-app url>&t=<token>`.

- The token is random and kept on a hidden `Viewers` tab (`Token | Name | Note | Created | LastOpened | Revoked`).
  It is never the access key: a request with a token can only run `view` (a read-only snapshot plus the viewer's
  name and note); everything else is `Unauthorized`. Revoke stamps the `Revoked` column and the link stops at once.
- Opening the link puts the app in view-only mode: a greeting, no add/edit/delete/import/quick-add/subscription or
  account editing, no SMS inbox or script self-update, and the last loaded data stays readable offline. Its copy is
  kept apart from an owner setup on the same phone (the app asks before switching); "Leave view-only mode" brings it back.
- Needs script v10. It updates itself like before; otherwise paste the new `Api.gs` and deploy a new version.


## Purchase location (v3.18)

Each entry can remember where it was bought, stored as `place|lat,lon` (either half may be empty).

- Month tabs gain a hidden column J `Location`; the `SMS Inbox` tab gains a column E `Location`. Columns A-I, the
  balance formulas, Summary and Categories are untouched. Needs script v11 (it updates itself like before).
- Bank SMS: `smsAdd` accepts optional `lat` / `lon` (or `latitude` / `longitude`), `place` (or `address`, `name`,
  `street`) and/or one combined `location` string (`"30.04,31.23"`, `"Some place"` or `"place|lat,lon"`). Numbers or
  text both work. Requests without them work exactly as before. The location goes into the logged entry.
- Manual entries: the app asks the phone for its position only when you tap Save on a brand-new typed entry (or
  "Use my location"), never when a form, Quick add or the editor opens, and never waits for it when saving
  (a refusal or timeout just means no location). A fix under 3 minutes old is reused, and a refusal stops further asks
  for that session. Turn it off in Settings > Location. The entry editor has
  "Use my location" and a button to remove it. Lists show a pin with the place (or "Location") on its own line under the entry; tap it for Google Maps.
- CSV/Excel export adds a trailing `Location` column only when some entry has one; import reads it when present.

iPhone Shortcut (the existing SMS automation), before the **Get contents of URL** step:

1. Add **Get Current Location**.
2. Add **Get Details of Locations** three times on that location: **Latitude**, **Longitude**, and **Street** (or **Name**).
3. In **Get contents of URL** (Method POST, Request Body JSON) keep `key`, `action` = `smsAdd`, `sms`, and add Text
   fields `lat` = Latitude, `lon` = Longitude, `place` = Street (or Name).
4. The first run asks for location access: choose **Always Allow** (Settings > Privacy & Security > Location Services
   > Shortcuts > While Using / Always) so the automation can run without asking.


## Subscriptions upgrade (v3.21, script v12)

- **Logos**: more Simple Icons (CC0) bundled in `icons/brands` (Gemini / Google AI, ChatGPT, Prime Video, Xbox, Canva,
  Adobe, Microsoft, LinkedIn, Apple, Apple Arcade, Uber, Vodafone, Orange, Chess.com, Medium, Figma, Cursor,
  Grammarly). The logo is worked out when a card is drawn, so existing subscriptions with an empty Logo pick up new
  ones. In the edit form, "Choose icon" picks a bundled logo, a website icon (`fav:<domain>`, loaded from Google's
  favicon service only after you apply a website; cached by the service worker) or an uploaded image (resized to a
  small PNG `data:` URL in the browser, stored in the Logo column). Services Simple Icons doesn't carry (Shahid,
  Anghami, OSN, WATCH IT, STARZPLAY, Disney+, Careem, e&, WE, Midjourney) keep their colour and first letter unless you
  pick a website icon.
- **Status on every card** (also when stacked): "✓ Paid", "Skipped", "in N days", "N days late" or "Ends <date>".
- **Matching**: one helper (`js/subs.js`) for "paid this month" and suggestions: same brand, or the same name once
  words like sub / premium / pro / plan / membership are dropped, with the amount within 15% (an exact name still
  counts). Suggestions are only made for entries in a Subscriptions-like category, known services, or something that
  repeats every month for 3+ months at the same amount (±5%) on about the same day, outside everyday categories (food,
  fuel, transport, shopping, ...) and rent / salary-like names. Suggestions that match a subscription are left out; "Don't suggest" hides one and "Hidden suggestions ·
  Show" brings it back. The hidden list syncs across devices through a hidden `Prefs` tab (`Key | Value`, value as
  JSON; key `ignoredSuggestions`), written with a queued `setPref` op like any other change and read back with every
  sync (view-only links can read it, never write it). Keys hidden on a device before then are merged up on the first
  sync with script v12; against an older script the list stays on the device.
- **Edit in the opened card**, Pause / Resume, and **Cancel subscription**: "Cancel at end of period" (stays until the
  day before the next renewal, then moves to a collapsed "Ended" list with Restore / Delete; "Undo cancel" while it is
  still running) or "Delete now" (Undo for 8 seconds re-saves it with the same id).
- **Yearly billing**: the amount is per year, renewing on a month + day; per week / day / year figures follow.
- **Sheet**: the `Subscriptions` tab gains column M `Ends` (YYYY-MM-DD) and N `Cycle` (blank = monthly,
  `yearly-MM`). An older tab only gets the two header cells on the next save; rows are untouched, and a save from an
  older app keeps what those columns hold. Needs script v12 (it updates itself like before, or paste `Api.gs` and
  deploy a new version). Against an older script the app keeps working: cancel-at-end and yearly are hidden.
- Accessibility: keyboard / screen-reader rows in lists, labels on icon buttons, a visible focus ring, pinch-zoom
  allowed again, and reduced motion honoured.

v3.21.1: the 3D Flip stack cards are compact (header and one row of figures, no empty middle), and the rating
buttons moved off the stacked card fronts; rate a subscription on its opened card (Worth it / Okay / Sleepy).

v3.21.2: tab-bar and segmented-control pills slide again when the phone's Reduce Motion is on (a global CSS rule
added in v3.21.0 had frozen every CSS transition; reduced motion is handled per component instead).

v3.21.3: reopening the app shows "Syncing…" straight away instead of a stale "Synced" while it waits to refresh.

v3.21.4: hiding balances no longer changes any card's height (the Home balance card, stat tiles, account rows and charts keep their layout when "Hide" is toggled).

v3.21.5: the setup guide (`/setup`) gains steps for finding the web-app URL and key, rotating or revoking them, the optional iPhone bank-SMS automation, time zones and troubleshooting.

v3.21.6: new standalone page `/shortcuts` for the optional iPhone bank-SMS automation (linked from Settings and the setup guide).

v3.21.7: a bank SMS waiting in the sheet's SMS Inbox is now logged after every sync (boot, Sync button, background sync) and right after unlocking the app, not only when you come back to it.

## Credit-card installment plans (v3.22, script v13)

v3.22.0: convert a card purchase into an installment plan, with statement closing days and a "Settle this statement" figure.

v3.24.0 (script v15): the fuel cutoff is now generic. Settings > Budget & rules > Vehicles holds your own list (none, one, two or
more names; synced as the `fuelVehicles` pref on script v15, this device only on an older script). With none, fuel entries are
left alone; one vehicle is always that vehicle; two use the cutoff (first = bigger fill); three or more pick the vehicle whose
past "Fuel - name" fills are closest. Names typed often in Transport > Fuel entries are offered as one-tap "Add vehicle" chips.
Existing Haval / Verna users (a saved cutoff, or "Fuel - Haval" notes) are migrated to that list automatically.

v3.23.0 (script v14): a card with a credit limit shows **Available credit** on Home (its Accounts Overview row, and the
hero when the card is selected) = credit limit − this statement − the full principal still owed on its running plans;
the monthly budget still counts only this month's installment. A converted purchase shows its full amount with an
"Installments" badge (still 0 in totals). Each plan has a **Payment day** (default: the card's closing day, else the
1st; Installments tab column P "Pay Day", blank = default) that dates its entries. Editing a plan removes entries it no
longer makes (start moved later, fewer months, fee removed). Start / Closed are written as text and a date cell is read
in the sheet's time zone, and a change the sheet rejects now shows an error toast in the app.

- **Convert**: open a card Expense in the editor; "Convert to installments" is highlighted from 5,000 (Settings >
  Accounts & Budget > "Suggest installments from") and available, quieter, on any card expense. Plan: 3/6/9/12/18/24/36
  months or custom; interest 0%, flat % a month (on the purchase) or annual % on the reducing balance (amortized);
  a one-time admin fee (amount or %); the first installment month (default: the next statement, i.e. the open cycle);
  and optionally the bank's stated monthly amount, which then wins and the interest is worked out from it.
  The maths lives in `js/installments.js` (cents rounding goes on the last installment).
- **Accounting**: the original purchase stays listed at its full amount with an "Installments" badge, and counts as 0 in every
  total. Each billed month gets one normal entry `<label> · k/N` (category Installments, sub Installment) on the card,
  dated the plan's payment day (default: the closing day, or the 1st), made by the app up to the current month with fixed ids (`inst-<plan>-<k>`,
  `-fee`, `-payoff`), so phones never duplicate them. The admin fee is its own entry (sub "Fees & interest") in the
  first month. Interest + fees (the plan's cost) show on the plan.
- **Plans card** (Home and Accounts & Budget): x/N paid, principal left, monthly amount, end month; tap for edit,
  **Early payoff** (one entry for the principal still owed, dated today, plus a separate "early settlement fee" entry,
  sub Fees & interest, of the plan's **Early settlement fee %** of that principal: default 5% as in CIB's fee schedule,
  editable per plan, 0 = none; the plan closes) or **Delete plan** (removes its entries; the purchase counts in full
  again).
- **Monthly budget vs credit limit**: a card's monthly budget ("Monthly Limit") counts only what is billed this month,
  i.e. the generated installment entries, never the principal still owed; that shows on its own line ("Installment
  plans: 11,000 left") on the card's Home view and its Accounts Overview row. Each card can also have an optional
  **Credit limit** (the bank's), set in Accounts & Budget: the statement card then shows **Available credit** = credit
  limit − what is unpaid in the open statement (0 if the card is in credit) − installment principal not billed yet.
- **Statement**: each card can have a closing day (1-31, empty = calendar month). "Settle this statement" on the card's
  Home view and in Accounts & Budget = card charges in the open cycle + installments / fees due in it − refunds and
  payments credited in it ("CR" when the card is in credit).
- **Sheet**: a new `Installments` tab, made on the first save (`ID | Entry ID | Label | Account | Principal | Months |
  Rate Type | Rate | Fee Type | Fee | Start | Monthly | Closed | Paid Off | Settle Fee %`; blank Settle Fee % = 5), written with queued `saveInstallment` /
  `deleteInstallment` ops; `Accounts` gains column E `Closing Day` and F `Credit Limit` (header cells added the first
  time a value is set; older apps leave them alone). The installment entries are ordinary month-tab
  rows. So the sheet's Total Spent agrees with the app, the B2 formula of a tab holding a converted purchase becomes
  `=(<its formula>)-SUMPRODUCT(...)`, leaving out Expense rows whose ID is on the Installments tab (a typed number in
  B2 is left alone). Against an older script the feature is hidden (Settings shows a hint to update it).
- Classic UI: converted purchases are struck through and left out of its totals; plans are managed in the new UI.


v3.25.0 (script v16): optional "Card last 4 digits" on each card (Settings > Wallets & cards; "Card Last 4" column on the Accounts tab). Bank SMS (purchase, refund, installment approval) go to the card whose digits they mention, else a card whose name contains them, else the default card. With several cards, make one Shortcut automation per card (Message Contains = that card's last 4 digits).
