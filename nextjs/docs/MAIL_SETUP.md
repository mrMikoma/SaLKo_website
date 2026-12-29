# Sending email

The website sends the club's email, starting with bills, from one Google Workspace account. This covers how it works and the one-time setup per environment.

## How it works

- **One account sends everything:** bills, and later invitations and the chairman's letters. It is a club account made for this, for example `posti@savonlinnanlentokerho.fi` (`MAIL_FROM`). It authorises the website once, and that one token covers all mail.
- **What a message is about** sets the sender's name and where replies go (`MAIL_PURPOSES` in `utilities/mailConfig.ts`, with addresses from `data/contacts.json`):

  | Purpose | From shows | Replies go to |
  |---|---|---|
  | `billing` (bills) | Savonlinnan Lentokerho, laskutus | `laskutus@` (the treasurer) |
  | `info` (everything else) | Savonlinnan Lentokerho | `info@` |

  A new kind of mail is a new line there; no new account or setup is needed.
- **The outbox:** every message is first stored in `email_outbox`, then sent through the Gmail API (`utilities/mail.ts`). A message is claimed before it is sent, so a double click can't send it twice.
- **`/admin/laskutus/viestit`** lists what was sent or tried, with the error and a retry for failed ones, and has a "Lähetä testiviesti" form for any address. The settings page says whether mail is on.
- **A message is only sent in the `MAIL_MODE` it was stored in** (`email_outbox.queued_mode`). One that failed while mail went to the dev address, or was stored while mail was off, is never retried to the real recipient after `MAIL_MODE` changes: send the bill again from its page instead. A message for an invoice that has since been cancelled isn't sent either.
- **`MAIL_MODE`** decides where mail goes:

| `MAIL_MODE` | Where | Mail goes |
|---|---|---|
| unset (off) | local, tests, CI | nowhere: stored in `email_outbox` and marked "Ei lähetetty" |
| `redirect` | dev (kehitys) | every message to `MAIL_REDIRECT_TO`, with "[Kehitys → recipient]" in the subject. The dev database has real addresses in its seed. |
| `send` | production | to the recipients |

The website's token allows only `gmail.send`: it can send as the account, but not read its mail.

Options that were ruled out:
- **A club mail server:** Hetzner blocks outgoing port 25, and a new server's address has no sending reputation, so bills would end up in spam.
- **The Sheets service account:** it would need domain-wide delegation, after which a leaked key could send as anyone in the club.
- **An app password:** it opens the whole mailbox.

## 1. DNS: SPF, DKIM and DMARC

Without these, receivers can't tell the club's mail from forged mail, and Gmail and Outlook put it in spam. The records live in `infra/terraform/main.tf`, which is applied when it reaches `main`.

- **SPF** (`v=spf1 include:_spf.google.com ~all`) and **DMARC** (`v=DMARC1; p=none`).
- **DKIM:**
  1. In the Google Admin console, go to Apps → Google Workspace → Gmail → Authenticate email.
  2. Generate a new record: 2048-bit, prefix `google`.
  3. Add it to `main.tf` as a TXT record named `google._domainkey`, through a PR.
  4. Once the record is live, press **Start authentication** in the Admin console.
- When test messages pass all three checks, raise DMARC to `p=quarantine`.

To check a message: open it in Gmail, then **⋮ → Show original**. SPF, DKIM and DMARC should all say PASS.

## 2. The club's mail account

1. In the Google Admin console, go to Users → **Add new user**, for example `posti@savonlinnanlentokerho.fi`, named "Savonlinnan Lentokerho". It has to be a user, because a group can't sign in, so it takes one licence.
2. Give it a long random password, kept where the board keeps the club's passwords, and turn on 2-Step Verification. Nobody needs to log in to it day to day.
3. In its Gmail, go to Settings → Forwarding and forward its mail to whoever looks after the website.
   - Replies go to `laskutus@` or `info@`, but bounces (an address that doesn't exist, a full mailbox) and people who ignore Reply-To land in this inbox.
4. The reply addresses, `laskutus@` and `info@`, have to receive mail from outside the club. The website only names them in Reply-To (`email` and `billingEmail` in `data/contacts.json`); it can't check that they exist.
   - In the Admin console, search for each address. It is a user, an alias of a user, or a group.
   - For a group: check who its members are, and under Access settings let **External** post, or replies from members' own addresses bounce.
   - Test: write to both from an address outside the club, and check that the right people got it.

Two things to know:
- **Changing the account's password cancels the website's permission.** Google does this for every token with Gmail access. Sending then fails with "lupa ei enää kelpaa"; authorise again (step 4) and update the token in Bitwarden (step 5).
- A Workspace account sends at most 2,000 messages a day, far more than the club needs.

## 3. Google Cloud: the OAuth client

Use the club's Google Cloud project that belongs to the Workspace organisation, for example the one the website's Google login uses.

1. Go to APIs & Services → Library → **Gmail API**, and enable it.
2. Set Google Auth Platform → Audience to **Internal**. Then only club accounts can authorise, and Google needs no app review.
3. Under Clients → **Create client**, choose application type **Desktop app**, named for example "SaLKo verkkosivut, sähköposti". Copy the client ID and secret.

## 4. Authorise the account

From `nextjs/`, with the client in `.env` (`MAIL_GMAIL_CLIENT_ID`, `MAIL_GMAIL_CLIENT_SECRET`):

```bash
bun run mail:authorize posti@savonlinnanlentokerho.fi
```

1. Open the link it prints.
2. Sign in as the club's mail account and allow sending.

The script checks that the right account signed in, then prints the **refresh token**. Paste it straight into Bitwarden (step 5), and don't keep it anywhere else. Locally, mail stays off, so `.env` doesn't need it.

## 5. Secrets

The values are in Bitwarden Secrets Manager, never in GitHub secrets. **salko-dev** has these:

| Name | Value |
|---|---|
| `MAIL_FROM` | the club's mail account, e.g. `posti@savonlinnanlentokerho.fi` |
| `MAIL_REFRESH_TOKEN` | the token from step 4 |
| `MAIL_GMAIL_CLIENT_ID` | the OAuth client's ID |
| `MAIL_GMAIL_CLIENT_SECRET` | its secret |
| `MAIL_REDIRECT_TO` | where kehitys sends all its mail, e.g. your own address |

`deploy-app-dev.yaml` reads them by their ids and writes them into the app's env with `MAIL_MODE=redirect`. To change one, edit its value in Bitwarden (the id stays) and run **Deploy dev branch** again.

For **production**:
1. Make an OAuth client in the production project (step 3) and authorise the account with it (step 4).
2. Add the first four to **salko-prod**.
3. Put their ids in the Bitwarden step of `deploy-app-prod.yaml` and remove the empty `MAIL_*` lines there, in the PR that takes billing live. The production variable `MAIL_MODE=send` turns mail on.

## 6. Test

On `/admin/laskutus/viestit`, type an address and press **Lähetä testiviesti**. It goes out as a bill would, to that address also on kehitys, with "[Kehitys]" in the subject. Check three things:
- From: "Savonlinnan Lentokerho, laskutus" and the account's address;
- replying goes to `laskutus@`;
- SPF, DKIM and DMARC pass (step 1).

To test real invoices on kehitys, send them from `/admin/laskut` or an invoice's own page. In `redirect` mode those have a **Testiosoite** field, filled in with `MAIL_REDIRECT_TO`: the invoice gets its number and is issued as usual, but the email goes to the typed address (`email_outbox.redirect_to`), with the real recipient named in the subject. Production has no such field, and a test address sent there anyway is ignored.

## Bulletins by email

An admin can send a published bulletin from `/admin/bulletins` ("Lähetä sähköpostina"). It goes from the `info` purpose (sender "Savonlinnan Lentokerho", replies to info@) to the active users with the role `user` or `admin` who have not switched off "Kerhon tiedotteet sähköpostiin" on their profile (`users.bulletin_emails`, on by default). Every message ends with a link to the bulletin and to the profile page.

- The button is disabled while `MAIL_MODE` is off or the mail account is not set up, so nothing is sent from prod until mail is switched on.
- Each message is stored in `email_outbox` with `kind = 'bulletin'` and `bulletin_id`. Pressing the button again only reaches the members who have not got it (also after a partly failed send); `bullets.emailed_at` shows that it was sent.
- In the dev environment (`MAIL_MODE=redirect`) every message goes to `MAIL_REDIRECT_TO`, one per member: check the count in the confirmation first.

## Troubleshooting

| Message on the site | Fix |
|---|---|
| lupa ei enää kelpaa | The password changed, or the permission was removed. Authorise again (step 4) and update the token in Bitwarden (step 5). |
| Gmail API ei ole käytössä | Step 3.1. |
| OAuth-asiakkaan tunnus tai salaisuus on väärin | Check `MAIL_GMAIL_CLIENT_ID` and `MAIL_GMAIL_CLIENT_SECRET`. |
| Kerhon sähköpostitiliä ei ole määritetty | A value is missing from Bitwarden or from the deploy's list of ids. |
| Mail goes to spam | DNS (step 1). |

## Adding a kind of mail

For example, event invitations or the chairman's letters:
1. Add a purpose to `MAIL_PURPOSES` (`utilities/mailConfig.ts`), with the sender's name and the reply address, or use `info`.
2. Queue messages with `queueEmail({ purpose, … })`, then `deliverEmails`.
3. Decide who may send them: `MANAGE_BILLING` covers only bills.

Mailings to all members should also let members opt out.
