# Production go-live

How everything waiting in `dev` reaches savonlinnanlentokerho.fi, in three stages that can be days apart. Production is the `main` branch; nothing reaches it except through the workflows below. Steps marked **Approve** wait for a reviewer of the `production` environment in GitHub.

| Stage | What goes live | Switch |
|---|---|---|
| **A. Release** | Next.js and Bun security updates, the booking permission fix and new calendar, admin user tools, bulletin drafts, server maintenance and SSH hardening, the SPF and DMARC records; the code of B and C too, switched off | merge `dev` → `main` (#47), migrate, deploy |
| **A2. Security fixes** | login, password and session hardening, the server and monitoring changes, the Cloudflare-only firewall, search visibility and `www.` → apex (see below) | merge `dev` → `main`, migrate (017, 018), deploy, then Monitoring and Traefik |
| **A3. Fixes and the price list** | error pages and calmer failures, the new login pages, the METAR fix, the price list in the database (`/admin/hinnasto`), dependency updates, the DKIM record; flight log, billing and mail still off (see below) | merge `dev` → `main`, migrate (019, 020), deploy, then Monitoring, cronjobs |
| **B. Flight log** | the club's real sheet, members logging flights, the treasurer checking them, statistics | production variable `FEATURE_FLIGHT_LOG=true`, redeploy |
| **C. Billing and email** | prices, billing periods, invoices on the site and by email | production variables `FEATURE_BILLING=true` and `MAIL_MODE=send`, redeploy |

Stage A doesn't depend on B or C and carries security fixes, so it shouldn't wait for them. The flight log, billing, invoices and email stay hidden or off until their stage. Billing has its own switch, `FEATURE_BILLING`, so stage B shows nothing of it: no billing pages, prices, periods or invoices, and no "Laskut" in the members' menu. Stage C waits until the treasurer has confirmed the prices and how billing should work.

**The history pages wait for the club members' review** (`/kerho/historiaa` and `/kerho/historiaa/lennokkikerho`). They were written from club records, and they are shown on kehitys for members to read. In production they stay greyed out in the menu, with no page, until the review is done. Then:
1. Fix what the members pointed out, through `dev` as usual.
2. Set the production variable `FEATURE_PAGES_IN_REVIEW` = `true`.
3. Redeploy.

## Stage A: release

### Days before

- [ ] Everything meant for this release is merged into `dev` and tested on kehitys:
  - bookings as a guest and as a member, including a recurring one;
  - a bulletin from draft to published;
  - deactivating a user and changing roles;
  - the Historiaa and Hallit pages;
  - the stage B review fixes (#94–#98) are in too, behind their switches: on kehitys, log a flight, check one, and look at `/admin/tilastot`.
- [ ] CI is green on #47.
- [ ] **The flight log, billing and email stay off:** Settings → Environments → `production` → Variables has no `FEATURE_FLIGHT_LOG`, `FEATURE_BILLING` or `MAIL_MODE`, and there is no repository variable of those names either. Their code ships in this release, switched off; its tables are created empty by the migrations.
- [ ] **SSH:** the release turns off password logins to the server (`PasswordAuthentication no`) and TCP and agent forwarding (`infra/ansible/roles/ssh_hardening`).
  - **Only these keys work afterwards.** Ansible rewrites `salko`'s `authorized_keys` on every run, from the `VPS_PUBLIC_KEY` secret and the keys on GitHub account mrMikoma (https://github.com/mrMikoma.keys). A key added to the server by hand disappears in the same run that turns off passwords.
  - So add your key to that GitHub account, or to `infra/ansible/roles/base` through a PR, first.
  - Check it with `ssh -o PasswordAuthentication=no salko@savonlinnanlentokerho.fi true` now, and again after the release.
  - VS Code Remote-SSH stops working, because it needs TCP forwarding.
- [ ] **Reboots:** the release turns on automatic security updates, with a reboot window on Sundays at 04:30 when an update needs one.
  - The server has not rebooted for months, so expect a reboot on the first Sunday after.
  - Every container restarts by itself (`restart: unless-stopped`).
- [ ] **Ansible dry run:** Actions → **Ansible Provision** → branch `dev`, tick "Dry run".
  - Nothing changes. From any branch but `main`, the workflow refuses to run without the tick.
  - The diff shows a key removed from `salko`'s `authorized_keys`. That's expected: a dry run skips the shell step that adds the GitHub keys back.
  - Read the diff, especially the package list of the first task, `apt upgrade: dist`. If it upgrades `docker-ce` or `containerd.io`, Docker restarts during the release (step 1). Docker's packages come from Docker's own repository, which unattended upgrades never touch, so they are probably months behind.
- [ ] **Accounts whose emails differ only in capitals.** Production stored emails as typed, and two such accounts would compete at login. Count them, read-only; the query prints no member data:
  ```
  ssh salko@savonlinnanlentokerho.fi 'docker exec salko-postgres-prod sh -c '"'"'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM (SELECT 1 FROM users GROUP BY lower(email) HAVING count(*) > 1) d"'"'"''
  ```
  If it isn't 0:
  - The release logs in with the exact spelling first, so nobody gets someone else's account.
  - After the release, still give each extra account its own address, or deactivate it, on `/admin/users`. Searching for the address shows both.
- [ ] Pick a quiet evening. All the sites on the server can be down for a few minutes, several times:
  - when Ansible upgrades Docker (step 1);
  - during the deploy (steps 3–4);
  - while Traefik restarts (step 6).

### Release, about 30 minutes

1. **Merge #47** (`dev` → `main`):
   ```
   gh pr merge -R mrMikoma/SaLKo_website 47 --merge --admin
   ```
   The merge starts these by itself:
   - **Ansible Provision** (no approval): maintenance and SSH hardening.
     - It starts with a full package upgrade. If that upgrades Docker, dockerd restarts, and with it every container: production, kehitys, monitoring and Traefik, for a minute or two.
     - Wait until it is green before anything else, then check the SSH key again.
   - **Terraform Plan and Apply**: the DNS records and the Cloudflare provider pin. Read the plan before you **Approve**.
     - It should only *create* two records: `cloudflare_dns_record.spf` and `.dmarc`. **Reject** anything else, above all any change or replacement of `hcloud_server`, which would wipe the database.
     - This is the first plan since January, with new Terraform and provider versions.
     - The apply job makes a fresh plan and applies it without showing it again. If the plan you approved looked wrong, cancel instead.
   - **Deploy Monitoring Stack**. **Approve** it only after Ansible Provision has finished, so it doesn't run during the Docker restart.

   The website's code doesn't change yet, but the Docker restart briefly takes it down with everything else.
2. **Build the prod image:** Actions → **Build and Publish Production** → branch `main`. Note the version it prints (`v0.0.N`).
3. **Migrate the database**, right before the deploy:
   1. Actions → **Database Migrations** → branch `main`, environment `prod`, *Only list pending migrations* ticked. **Approve**: the dry run needs approval too. It should list 001–016.
   2. Run it again without the tick. **Approve**.

   It first saves a dump to `/home/salko/backups/migrations/salko-postgres-prod-<time>.dump`.

   From now until step 4, the old site can't read users' roles (migration 001 replaces `users.role` with `users.roles`):
   - nobody can log in, sessions read as logged out, and the admin pages redirect;
   - guest bookings and editing or deleting bookings fail;
   - public pages and the calendar view keep working.

   Members' sessions come back after the deploy. Run step 4 right after this.
4. **Deploy:** Actions → **Deploy production from main branch** (`deploy-app-prod`) → branch `main`, the version from step 2. **Approve**.
   - This deploy also recreates the Postgres container, because it no longer gets the app's secrets in its environment. The site is down for the half a minute Postgres takes to start; the data stays.
5. **Cronjobs:** Actions → **Deploy Background Cronjobs** → branch `main`. This applies the METAR job fix (the dev and prod schedulers no longer run each other's jobs). **Approve**.
6. **Traefik:** Actions → **Deploy Traefik** from `main`. This moves it from 3.6.1 to 3.7.14.
   - It pulls the new image first, then restarts. Every site is down for the restart, about half a minute.
   - The workflow asks no approval, so run it only from `main`.

### Check

- [ ] Historiaa and Lennokkikerhon historiaa are greyed out in the Kerho menu, and `/kerho/historiaa` gives the "page doesn't exist yet" page, until the members' review.
- [ ] The flight log and billing are hidden: logged in as an admin, the Jäsenalue menu has no Matkapäiväkirja or Laskut, the admin nav has no Lennot, Laskutus, Laskut or Tilastot, and `/jasenalue/matkapaivakirja`, `/admin/lennot`, `/admin/tilastot`, `/admin/laskutus` and `/jasenalue/laskut` give the "page doesn't exist" page.
- [ ] savonlinnanlentokerho.fi opens, and the front page shows the latest bulletins. Existing bulletins are published with their original dates.
- [ ] Logging in works with Google and with a password. Admins reach `/admin`, and roles are as before.
- [ ] Booking calendar:
  - an existing future booking shows at the same hour as before;
  - create a test booking, then delete it;
  - as a guest, you can see a booking's title and booker, but not their contact details.
- [ ] Every public page answers 200. `--doh-url` looks the name up in public DNS, so the check goes through Cloudflare as visitors do. On the club's private network the name points at the server's private address instead.
  ```
  for p in / /kerho /kerho/hinnasto /kerho/kentta /kalusto /kalusto/varauskalenteri /koulutus /esittelylennot /yhteystiedot /tiedotteet; do printf "%-28s " "$p"; curl -s --doh-url https://1.1.1.1/dns-query -o /dev/null -w "%{http_code} %{time_total}s\n" "https://savonlinnanlentokerho.fi$p"; done
  ```
- [ ] https://savonlinnanlentokerho.fi/robots.txt allows crawling. The prod build sets `ALLOW_INDEXING=true`.
- [ ] DNS: on https://mxtoolbox.com, "SPF Record Lookup" and "DMARC Lookup" for `savonlinnanlentokerho.fi` find the records.
- [ ] Grafana shows every container up. The next morning, METAR data is still updating on `/kerho/kentta`.
- [ ] **Docker's log size caps** take effect only after the next Docker restart, and then only for containers created after it, at each one's next deploy.
- [ ] **The first Sunday at 04:30**, the server reboots for the first time in months, to apply the kernel from the upgrade. That boot is the first test of the network setup, the firewall and Docker's networks at startup. Check Grafana and the site that morning.

### If it goes wrong

- **The app fails but the database is fine:** fix forward. Push a fix through `dev` → `main` and deploy the new version. The previous image can't run on the migrated database, because it reads `users.role`.
- **A migration fails:** the failed file leaves nothing behind, but the files before it stay applied. After 001, the old site is in the gap from step 3, so a failure later in the list leaves it broken until either:
  - a fixed migration runs, through `dev` → `main`; or
  - the dump is restored (below).
- **The data must go back:** restore the dump from step 3 together with the previous image (the last `v0.0.N` before this release).
  - This is a manual change on the server, so decide it explicitly; it's not a routine step.
  - A plain `pg_restore --clean` doesn't work, because the new tables reference `users`. Re-create the database instead:
    ```
    ssh salko@savonlinnanlentokerho.fi
    docker stop salko-nextjs-prod
    docker exec salko-postgres-prod sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" -O "$POSTGRES_USER" "$POSTGRES_DB"'
    docker exec -i salko-postgres-prod sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < /home/salko/backups/migrations/salko-postgres-prod-<time>.dump
    ```
  - Then deploy the previous version with **Deploy production from main branch**.

## Stage A2: security fixes

What `dev` holds after stage A, from the code review in October 2026:
- **Logins and sessions:**
  - Google logins must come from the club's Workspace;
  - limits on password guessing;
  - reset links end with a lock or a password change;
  - exact session revocation (`users.session_version`, migration 017).
- **Mail:** a message is only sent in the `MAIL_MODE` it was stored in (`email_outbox.queued_mode`, migration 018). Billing mail is still off in production.
- **Server:**
  - the app containers no longer get the database superuser's password;
  - Umami gets its own database password;
  - the admin tools move to a network of their own;
  - the Postgres exporters and Traefik metrics work;
  - the web ports accept only Cloudflare.
- **Workflows:** dispatch inputs are checked and deploys run from the reviewed branch.
- **Backups** (`BACKUP_PLAN.md`), both switched off until their drive, keys and service accounts are set:
  - the nightly off-site backup of the server;
  - the weekly copy of GitHub and the Terraform state (`BACKUP_GITHUB.md`), a new scheduled workflow.
- **Search visibility** (`SEO_PLAN.md`):
  - each page's own title, description and share image, and structured data;
  - the Umami endpoint the tracker actually calls;
  - lighter images;
  - `www.savonlinnanlentokerho.fi` redirects to the apex, and `NEXTAUTH_URL` is the apex.

### Release

0. **The day before:** a dry run of Ansible, as in stage A: Actions → **Ansible Provision** → branch `dev`, "Dry run" ticked. Read the package list of its first task, `apt upgrade: dist`: an upgrade of `docker-ce` or `containerd.io` restarts Docker in step 1.
1. **Merge** `dev` → `main`. The push starts **Ansible Provision** by itself, with no approval, because `infra/ansible/` and its workflow changed.
   - It first upgrades every package. If that upgrades Docker, dockerd restarts, and with it every container, for a minute or two.
   - It installs the backup role (`infra/ansible/roles/backup`). Its timer stays off until the backup settings exist (`BACKUP_PLAN.md`).
   - Wait until it is green before step 2, then check SSH: `ssh -o PasswordAuthentication=no salko@savonlinnanlentokerho.fi true`.
2. **Terraform** runs on the push to `main`. Its plan changes only the firewall's HTTP and HTTPS sources to Cloudflare's ranges. **Approve** the apply. Then run the public-page check under "Check" in stage A: every page must still answer 200 through Cloudflare.
3. **Build the prod image:** Actions → **Build and Publish Production** → branch `main`. Note the version.
4. **Migrate**, right before the deploy:
   - Actions → **Database Migrations** → branch `main`, `prod`, "Dry run" ticked. It should list `017_users_session_version.sql` and `018_email_outbox_queued_mode.sql` as pending, nothing else.
   - Then run it again without the dry run. **Approve**.
   - Without the column, the new code ends every session, so the deploy must not run before this.
5. **Deploy:** Actions → **Deploy production from main branch** → branch `main`, the version from step 3. **Approve**.
   - Members logged in on savonlinnanlentokerho.fi stay logged in. Sessions on `www.` end: `www.` now redirects to the apex, and a login cookie belongs to the host that set it. Google logins used to finish on `www.`, so expect members to log in once more.
   - The deploy gives Umami its own database password and switches Umami to it. If that fails, the log says so and Umami keeps its old one.
6. **Monitoring:** the push to `main` started **Deploy Monitoring Stack**; **Approve** it now. It moves the admin tools onto the `salko_monitoring` network and splits the stack into the server and the agent (Grafana Alloy replaces Promtail and Prometheus' own scraping, `monitoring/README.md`). It also starts Alertmanager, which emails alerts to admin@savonlinnanlentokerho.fi. Its last step checks that the agent's metrics and logs arrive.
7. **Traefik:** Actions → **Deploy Traefik** from `main`. It joins `salko_monitoring`, so the admin tools are reachable again. Between steps 6 and 7 they aren't; the public site is unaffected.
8. **Cronjobs:** Actions → **Deploy Background Cronjobs** → branch `main`. **Approve**. This picks up the pinned runner action; the job itself is unchanged.

### Check

- [ ] Logging in works with Google and with a password, and a member logged in on savonlinnanlentokerho.fi before the release still is. Start the Google login from https://savonlinnanlentokerho.fi: it must end there, logged in.
- [ ] `www.` redirects, keeping the path: `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://www.savonlinnanlentokerho.fi/kalusto` shows `301 https://savonlinnanlentokerho.fi/kalusto`. Use a GET as above: `curl -I` sends HEAD, which gets a 308 like every method but GET.
- [ ] Grafana, pgAdmin and Umami open from the club networks.
  - pgAdmin now asks for the database password: it no longer stores the production one.
- [ ] Grafana opens on **SaLKo Overview**: Website UP, App & database OK, Database (prod) UP, Monitoring agent REPORTING, and no critical alerts.
- [ ] **Alerts:** the alert relay is set up for SaLKo (`monitoring/README.md`, "Alerts", Setup steps 1–3: the member and client in the relay's Bitwarden secrets, the admin address's verification link, the Gmail filter) and the GitHub secret `ALERT_RELAY_TOKEN` exists. Then run **Deploy Monitoring Stack** from `main` with **Send a test alert** ticked. Its last step passes, and admin@savonlinnanlentokerho.fi gets `[salko] Test alert from the monitoring deploy`, then its `Ratkesi` five minutes later. Within about 15 minutes of that deploy the relay has also heard the Watchdog (the monthly test mail lists `salko-monitoring` as `kunnossa`).
- [ ] In Grafana → Explore → Prometheus, `up{host="salko0"}` is 1 for `node-exporter`, `cadvisor`, `postgres` (dev and prod), `traefik` and `alloy`. The Postgres and Traefik ones never were before.
- [ ] Umami shows new page views after the release, and its Postgres connection works (no errors in its log).
- [ ] The site's pages answer through Cloudflare (stage A's check). Anything that used the server's public IP directly no longer reaches ports 80 and 443.
- [ ] Search: from the repo root, `bun .claude/skills/seo/scripts/audit.ts` reports no errors. Google's Rich Results Test (https://search.google.com/test/rich-results) reads the structured data on `/` and `/kalusto/OH-CON` without errors. Then set up Search Console (`SEO_PLAN.md`, 0.2).

### If it goes wrong

- **Every session ends after the deploy:** migration 017 hasn't run on prod. Run step 4. (Sessions on `www.` ending is expected, see step 5.)
- **Google login says `redirect_uri_mismatch`:** the Google OAuth client is missing `https://savonlinnanlentokerho.fi/api/auth/callback/google` under Authorized redirect URIs (it was there on 2026-10-31). Add it in Google Cloud Console → Credentials; no deploy needed.
- **Admin tools unreachable:** Traefik isn't on `salko_monitoring`. Run **Deploy Monitoring Stack**, then **Deploy Traefik**.
- **Monitoring shows no data, or the deploy's last check fails:** see Troubleshooting in `monitoring/README.md` (Alloy's log, the gateway's password).
- **The test alert fails:** the run prints Alertmanager's error. A 401 means the GitHub secret `ALERT_RELAY_TOKEN` doesn't match the SHA-256 in the relay's `ALERT_RELAY_CLIENTS`; a 502 means the relay couldn't mail the admin address (not verified in Cloudflare yet). Alerts still show in Grafana meanwhile (`monitoring/README.md`, "Alerts").
- **Umami can't reach its database:** run the prod deploy again (step 5). It sets the role's password from `/home/salko/.umami-db-password` and Umami's URL together. Once the role has the new password, the old one no longer works for it.

## Stage B: flight log

### Prepare

- [ ] **Service account:** create the production one, `salko-lentopaivakirja`, with its own JSON key (`FLIGHT_LOG_SETUP.md`, steps 2–3). Never reuse the dev key.
- [ ] **The real sheet:**
  - add the website's four columns (ID, Lähde, Tila, Laskutusjakso) at the right edge of the `OH-CON Matkapäiväkirja` and `OH-386 Matkapäiväkirja` tabs, whose names must stay exactly that. If OH-386 has no tab yet, make one from the template (`FLIGHT_LOG_SETUP.md`, "Another aircraft");
  - share the sheet with the service account as an editor;
  - check that File → Settings says Finland and Helsinki;
  - before the first sync, name a version (File → Version history → Name current version): the first sync writes an ID into every flight row, about 500 of them.
- [ ] **Protect the website's columns:** add a dropdown (Data → Data validation) to Tila with Korjattava, Tarkistettu, Laskutettu, Ei laskuteta and Maksettu, as the template has, and protect the columns ID, Lähde, Tila and Laskutusjakso (Data → Protect sheets and ranges) so only the treasurer, the admins and the service account can edit them. Otherwise anyone who can edit the sheet can type Laskutettu and keep a flight out of billing.
- [ ] **Tell everyone who edits the sheet:**
  - type the date first; a row without a readable date isn't read as a flight;
  - never sort or move the flight columns without ID, Lähde, Tila and Laskutusjakso. The sync then refuses the tab until the version from before is restored;
  - when copying a whole row, clear its ID, Lähde, Tila and Laskutusjakso, or check the "kopio" issue the sync then shows;
  - correct flights in place rather than inserting or deleting rows in the middle: a row inserted just as a member saves stops that save with an error naming the row.
- [ ] **Hand-billed flights:** fill Tila as **Laskutettu**, or Maksettu, for every flight already billed the old way. Otherwise they show as unchecked and later as unbilled.
  - Fill only rows that have a date. Then check that Tila and Laskutusjakso are empty on every row below the last flight: a flight typed into such a row would take that Tila, never show as unchecked and never be billed.
- [ ] **Try a copy first,** on your own machine, so the real flights never reach kehitys:
  1. File → Make a copy of the real spreadsheet, and share the copy with the dev service account.
  2. Run the site locally against the copy: `FLIGHT_LOG_SETUP.md`, "Local development against the dev sheet", with the copy's ID.
  3. Try a two-leg save; a save, cut the network (DevTools → Offline), then save again, which must not add the flights twice; an undo; a status change; and a remark starting with `=`, which must stay text.
  4. Delete the copy, put `nextjs/.env` back to the dev sheet, and empty the local database's copy of the flights (recreate the local database, or `DELETE FROM sheet_flights`).
- [ ] **Secrets:** add `GOOGLE_SHEETS_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON` (the key file as is) to the `production` **environment's** secrets, never as repository secrets, which every workflow could read.
- [ ] **Sharing the real sheet:**
  - share the spreadsheet file itself with the service account, not a folder or a shared drive;
  - keep General access "Restricted": the website links rows to the sheet, and with "Anyone with the link" one link would show every member's flights;
  - give the service account no roles in its Google Cloud project, and restrict who can create keys for it.

### Switch on

1. Settings → Environments → `production` → Variables: `FEATURE_FLIGHT_LOG` = `true`. Leave `FEATURE_BILLING` unset.
2. Actions → **Deploy production from main branch** with the current version. No new build is needed. **Approve**.
3. **Treasurer:** give their account the Laskuttaja role on `/admin/users`, together with Käyttäjä. The role can only be given once the flight log is on.

### Check

- [ ] On `/admin/lennot`, the sync succeeds, and its "N lentoa" matches `=COUNT(A3:A)` in the sheet, the number of rows with a date. This year's hours are on `/admin/tilastot`: compare them with the Tilastot tab's row for this year. Go through the issues the sync lists, especially rows whose date can't be read.
- [ ] Pilot names: on `/admin/lennot` under "Lentäjien nimet", match each name with **Yhdistä** to a member, or to **Ei jäsen** for guest pilots and former members. The list is done when it is empty, and at least every name that pays must be decided before billing.
- [ ] The Tarkistamatta list holds only flights not yet billed.
- [ ] A member sees Matkapäiväkirja in the menu, logs a flight, and the flight appears in the sheet. If it was a test, undo it right away with "Kumoa viimeisin" on the confirmation: undo works only there, and only while it is the tab's last flight. Later the biller clears it in the sheet.
- [ ] `/admin/tilastot` agrees with the sheet:
  - set the Tilastot tab's B3 and B4 to 1.1. and 31.12. of the year you compare;
  - compare the totals and the purposes with the Lentotoimintailmoitus tab, and the months with the pivot tab;
  - compare per pilot by time only: the sheet counts landings per pilot, the site flights;
  - compare Esittelylentopäivät with the club's intro-flight register.
- [ ] **Earlier years:** paste the yearly hours from the Tilastot tab (A49:D74) into "Vuosittain" on `/admin/tilastot`. Leave out the "Yhteensä" column, and the years the flight log has (2023 on), which the site counts itself.
- [ ] Access: a member gets the front page for `/admin/lennot`; the treasurer lands on `/admin/lennot` from the menu ("Lentojen tarkistus") and is refused `/admin/users`; `/admin/laskutus` and `/jasenalue/laskut` don't exist yet.

To switch it off again, clear the variable and redeploy. The data stays.

## Stage C: billing and email

### Prepare

- [ ] **Mail account:** the club's mail account exists and is authorised (`MAIL_SETUP.md`, steps 2–4).
- [ ] **DKIM:**
  1. Generate the key in the Google Admin console.
  2. Add it to `infra/terraform/main.tf` through `dev` → `main`.
  3. Once the record is live, press "Start authentication".
- [ ] **Secrets:** add `MAIL_FROM`, `MAIL_REFRESH_TOKEN`, `MAIL_GMAIL_CLIENT_ID` and `MAIL_GMAIL_CLIENT_SECRET` to Bitwarden (project `salko-prod`), and their ids to `deploy-app-prod.yaml` (`MAIL_SETUP.md`, step 5). Optionally add `MAIL_REDIRECT_TO`, for a dry run.
- [ ] **Club details on invoices:** Yhteystiedot (`data/contacts.json`) has the right IBAN, BIC and business ID.
- [ ] **On `/admin/laskutus/asetukset`,** right after switching on and before the first period (the page appears with `FEATURE_BILLING`):
  - the prices: OH-CON 186 / 300 €/h (3,10 / 5,00 €/min) and OH-386 100 / 200 €/h, each with a 30 min minimum;
  - this season's equipment-fee payers;
  - the free hour;
  - who pays for each purpose;
  - the invoice payment term and closing note.
- [ ] **Backups:** invoices are bookkeeping records that must be kept for six years. Before the first real invoice, decide on Postgres backups off the server (the R2 to-do). Hetzner's server backups alone keep only a week.
- [ ] **Bookkeeping:** tell the bookkeeper:
  - invoices now come from the site, numbered `2026NNNN`, with their own reference numbers;
  - `/admin/laskut/csv` lists them for the accounting software;
  - stop numbering invoices in the old software.

### Switch on

1. Set the variable `FEATURE_BILLING` to `true`, and `MAIL_MODE` to `send`, or to `redirect` for a dry run where all mail goes to `MAIL_REDIRECT_TO`. Billing can also go on first with `MAIL_MODE` unset: invoices are then issued for printing, and their mail is held.
2. Redeploy with the current version. **Approve**.
3. On `/admin/laskutus/viestit`, type your own address and press "Lähetä testiviesti" and check the message:
   - it comes from "Savonlinnan Lentokerho, laskutus";
   - replying goes to `laskutus@`;
   - Gmail's "Show original" says SPF, DKIM and DMARC: PASS.
4. Send one small invoice from `/admin/laskut/uusi` to the treasurer's own account. Pay it with the virtual barcode in a bank app, and check that the payment arrives with the reference number.

A dry run's invoices get real numbers but never reach members, so use `redirect` only with test invoices.

### First billing period

- [ ] Create the first period starting right after the last flight billed by hand. Flights before it, and those with Tila Laskutettu, aren't billed again.
- [ ] Check it on `/admin/laskutus/[id]`, close it, then press "Luo laskuluonnokset".
- [ ] Look through the drafts, add the missing postal addresses, then send them from `/admin/laskut`.
- [ ] Tell members that bills now come by email from the club's mail account, and that replies go to the treasurer.

To stop sending, clear `MAIL_MODE` and redeploy. Messages are then stored but not sent. Clearing `FEATURE_BILLING` hides billing again; nothing is deleted.

## Stage A3: fixes and the price list

What `dev` holds after A2:
- **For members and visitors:** error pages in Finnish, failed actions that keep what was typed, drafts that survive a reload, `/auth/kirjaudu` and `/auth/virhe` for logins, outage notices, loading states, the new METAR widget, and the METAR fix for the first day of a 30-day month.
- **Price list:** the prices come from the database and are edited on `/admin/hinnasto` by admins and the treasurer (`PRICE_LIST.md`, migration 020).
- **Hidden in production:** the flight log, billing, invoices and mail stay off. Migration 019 adds OH-386 and its rates and renames the rate columns; only the hidden billing code reads them.
- **Dependencies:** hcloud 1.70.2 (Terraform), Grafana 12.4.14 and nginx 1.31.8 (monitoring), pgAdmin 9.19, googleapis 188, ESLint 10, dotenv 18.
- **DNS:** the DKIM record. Mail stays off, so nothing changes for members.

### Before

- [ ] Production variables `FEATURE_FLIGHT_LOG`, `FEATURE_BILLING` and `MAIL_MODE` are still unset (Settings → Environments → production, and repository variables).
- [ ] **The day before:** a dry run of Ansible: Actions → **Ansible Provision** → branch `dev`, "Dry run" ticked. Read the package list of `apt upgrade: dist`: an upgrade of `docker-ce` or `containerd.io` restarts Docker in step 1.
- [ ] **Database Migrations** dry run, branch `main` after the merge (or `dev` before): `prod`, "Dry run" ticked. It must list only `019_hourly_rates_oh386.sql` and `020_price_list.sql` as pending.

### Release

1. **Merge** `dev` → `main`. The push starts **Ansible Provision** by itself, with no approval, because its workflow file changed (the homelab runner). The dry run of 2026-11-08 showed it upgrades `docker-ce` and `docker-ce-cli` 29.9.2 → 29.9.3, `docker-compose-plugin` 5.6.1 → 5.7.0, `libsqlite3-0` and a new kernel (6.8.0-149). **Docker restarts, and with it every container, for a minute or two**; the kernel takes effect at the next Sunday 04:30 reboot.
   - **A Docker upgrade breaks Traefik and Ofelia until they are redeployed.** Both mount `/var/run/docker.sock` as a single file; when dockerd restarts, they keep the old, deleted socket. Traefik logs `Cannot connect to the Docker daemon` and every page answers 502 (Cloudflare: `error code: 502`); Ofelia's `update-metar` fails with `cannot connect to Docker endpoint`. So after a green Ansible run that upgraded Docker, run **Deploy Traefik** and **Deploy Background Cronjobs** at once (steps 7 and 8, before the app deploy), not last. This happened on 2026-11-08: the site was down from the app deploy until Traefik was redeployed.
   - Merge when a short outage is fine, and wait until the run is green before step 2. Check SSH: `ssh -o PasswordAuthentication=no salko@savonlinnanlentokerho.fi true`.
   - Check that `docker ps` on salko0 shows everything up, or open the public pages (stage A's loop).
2. **Terraform** runs on the push to `main`. Its plan should show the DKIM record added, the hcloud provider bump, and nothing else. **Approve** the apply. Then press **Aloita todennus** for `savonlinnanlentokerho.fi` in the Admin console (Apps → Google Workspace → Gmail → Sähköpostin todennus), once `dig +short TXT google._domainkey.savonlinnanlentokerho.fi @1.1.1.1` prints the key.
3. **Build the prod image:** Actions → **Build and Publish Production** → branch `main`. Note the version.
4. **Migrate**, right before the deploy: **Database Migrations** → `main`, `prod`, dry run first, then for real. **Approve**. Without 020 the price pages show no prices.
5. **Deploy:** **Deploy production from main branch** → `main`, the version from step 3. **Approve**. Open tabs break once on this first deploy, and then never again on later ones (the deployment id).
6. **Monitoring:** **Deploy Monitoring Stack** from `main`. **Approve**. It brings Grafana 12.4.14 and nginx 1.31.8.
7. **Cronjobs:** **Deploy Background Cronjobs** → `main`. **Approve**. It brings the METAR fix.

### Check

- [ ] The public pages answer 200 through Cloudflare (the loop in stage A's "Check").
- [ ] `/kerho/hinnasto`, `/kerho/jasenyys`, `/kerho/hallit` and `/koulutus` show the same prices as before the release.
- [ ] `/admin/hinnasto` opens for an admin; the admin menu has no Lennot, Laskutus, Laskut or Tilastot.
- [ ] Logging in works with Google and with a password; a wrong password says so, and `/auth/kirjaudu?paluu=/kalusto` returns to `/kalusto`.
- [ ] The METAR widget shows a current report.
- [ ] Grafana's **SaLKo Overview** is all green.
- [ ] `dig +short TXT google._domainkey.savonlinnanlentokerho.fi @1.1.1.1` prints the key, and Aloita todennus succeeded.
- [ ] Tell the treasurer that prices are now changed on `/admin/hinnasto`.

### If it goes wrong

- **Price pages are empty:** migration 020 didn't run. Run step 4.
- **Everything else:** run **Deploy production from main branch** again with the previous image version (the one the deploy replaced; v0.0.22 was A2's). The old image still runs on the migrated database: 020 only adds a table, and 019 renames columns of `aircraft_rates` and `billing_lines` that only the billing code reads, which is off in production.

## Every later release

The same as stage A, steps 1–4: merge `dev` → `main`, build, migrate if `postgres/migrations` has new files (dry run first), and deploy.

**The release that brings the price list (migration 020):** the prices move from `data/prices.json` into the database and are edited on `/admin/hinnasto` from then on (`PRICE_LIST.md`). Run the migration before the deploy, as always: without it the price pages show no prices. After the deploy, check that `/kerho/hinnasto`, `/kerho/jasenyys` and `/koulutus` show the same prices as before, and tell the treasurer where prices are now changed.

When a release changes the Postgres service in `docker-compose.prod.yaml`, the deploy recreates the database container: the site is down for the half a minute Postgres takes to start, and the data stays. Stage A does this once (step 4).
