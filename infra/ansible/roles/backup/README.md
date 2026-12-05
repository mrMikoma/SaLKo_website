# roles/backup

A nightly off-site copy of production, kept in the R2 bucket `salko-backups` in the club's Cloudflare account. Why and what: [`nextjs/docs/BACKUP_PLAN.md`](../../../../nextjs/docs/BACKUP_PLAN.md).

## What it does

Every night at 02:15 Europe/Helsinki, `salko-backup.timer` runs `/usr/local/sbin/salko-backup` (`files/salko-backup.sh`). The script:

1. dumps the databases `salko` and `umami`, and the roles, from `salko-postgres-prod`;
2. adds the files that exist only on the server: Umami's database password, the env files the deploy workflows write, and Traefik's `acme.json`;
3. packs everything with a manifest into one tar, and encrypts it with [age](https://age-encryption.org) to the public keys in `BACKUP_AGE_RECIPIENTS`;
4. uploads it with rclone, and also every earlier copy whose upload failed and every new pre-migration dump (encrypted the same way);
5. keeps the newest two copies in `/var/backups/salko`.

The bucket then has:

```
palvelin/<year>/salko-prod-<UTC time>.tar.age          one per night
palvelin/<year>/salko-prod-<UTC time>.tar.age.sha256
ennen-migraatiota/salko-postgres-prod-<UTC time>.dump.age   from postgres/migrate.sh
```

**Nothing is ever deleted or replaced there.** The script never uploads over a file that exists, and the server's service account is a Contributor, which can add and edit files but can't move or delete them. Each file's first version is marked to be kept forever in its version history, even if a new version is uploaded over it. A Manager deletes old copies by hand, about once a year (`BACKUP_PLAN.md`, "How long copies are kept").

**There are no automatic checks.** A failed night leaves `salko-backup.service` failed, and its copy waits in `/var/backups/salko` until the next night uploads it too.

## Switching it on

Until all three settings in step 4 exist, the role installs the tools and the script but keeps the timer off. Setting only some of them fails the Ansible run.

Only the host with the production database gets the timer and the key. The workflow names it with `BACKUP_HOST`, which is `SERVER_IP_SALKO0`. On any other host Ansible manages, the role keeps the timer off.

1. **Two age keys,** made with the `age` of Ubuntu 24.04 (newer versions may make post-quantum keys the server can't use):
   ```
   age-keygen -o salko-backup-maintainer.key
   age-keygen -o salko-backup-club.key
   ```
   Each prints its public key (`age1…`). Never put the private key files in the repo or the bucket.
2. **The bucket** `salko-backups` is made by Terraform (`infra/terraform/backups.tf`): nothing in it can be deleted or replaced for 90 days, and copies are removed after a year.
3. **An R2 API token** with Object Read & Write on that bucket only. Its two halves go to Bitwarden (salko-prod) as `BACKUP_R2_ACCESS_KEY` and `BACKUP_R2_SECRET_KEY`; the workflows name them by id.
4. **GitHub:** the variable `BACKUP_AGE_RECIPIENTS`, both public keys, one per line. Lines starting with `#` are comments.
5. **Ansible Provision** from `main`. Any merge to `main` that touches `infra/ansible/` also starts it. The timer is on after that, and the first copy is made the same night.

The weekly copy of GitHub and the Terraform state goes to the same bucket, encrypted to the same keys: `nextjs/docs/BACKUP_GITHUB.md`.

## Checking it

On the server (reading the journal needs `sudo`):

```
systemctl list-timers salko-backup.timer
systemctl status salko-backup.service
sudo journalctl -u salko-backup -n 30
sudo systemctl start salko-backup.service   # one copy now
```

## Restoring a copy by hand

Download a `.tar.age` (and its `.sha256`) from the bucket (Cloudflare dashboard → R2 → `salko-backups`). Then, on any machine with age and Docker:

```
sha256sum -c salko-prod-<time>.tar.age.sha256
age -d -i salko-backup-maintainer.key salko-prod-<time>.tar.age | tar -x
cd salko-prod-<time>
sed -n '/^files:/,$p' MANIFEST.txt | tail -n +2 | sed 's/^  //' | sha256sum -c

docker run -d --name salko-restore -e POSTGRES_USER=salko_admin -e POSTGRES_PASSWORD=restore postgres:17.11
docker exec salko-restore sh -c 'until pg_isready -q -h 127.0.0.1; do sleep 1; done'
# The roles first. "role salko_admin already exists" is expected.
docker exec -i salko-restore psql -q -U salko_admin -d postgres < globals.sql
docker exec salko-restore createdb -U salko_admin salko
docker exec -i salko-restore pg_restore -U salko_admin -d salko --exit-on-error < salko.dump
docker exec salko-restore psql -U salko_admin -d salko -c 'SELECT count(*) FROM users'
docker rm -f salko-restore
```

`umami.dump` restores the same way, into a database named `umami`. `server-files.tar` holds its files with paths relative to `/`, and `tar -tvf server-files.tar` lists them.
