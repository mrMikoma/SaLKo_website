# The weekly copy of GitHub

A weekly copy of what lives outside the server: the repository, the Terraform state and the Actions variables. It goes to the R2 bucket `salko-backups`, the same one the nightly server copy uses. Why: items 6–8 in [`BACKUP_PLAN.md`](BACKUP_PLAN.md). The nightly copy of the server: [`infra/ansible/roles/backup/README.md`](../../infra/ansible/roles/backup/README.md).

## What it does

`.github/workflows/backup-github.yaml` runs on Mondays at 03:17 UTC, and by hand from Actions → **Backup GitHub** → Run workflow. It runs on a GitHub-hosted runner, so it doesn't need the server. Its script, `.github/scripts/backup-github.sh`:

1. bundles the repository, every branch and tag, into one `git bundle`;
2. downloads the Terraform state from R2 (`salko-website/terraform.tfstate`) and encrypts it with age to the keys in `BACKUP_AGE_RECIPIENTS`, because it holds the generated database passwords;
3. saves the Actions variables as JSON. They aren't secret, so they stay readable without a key;
4. uploads the three, and uploads a dated copy of the recovery guide.

The bucket then has:

```
github/<year>/salko-website-<UTC time>.bundle
github/<year>/actions-variables-<UTC time>.json
terraform/<year>/terraform-<UTC time>.tfstate.age
ohjeet/<year>/<UTC time>/BACKUP_PLAN.md      nextjs/docs/BACKUP_PLAN.md
ohjeet/<year>/<UTC time>/BACKUP_SERVER.md    infra/ansible/roles/backup/README.md
ohjeet/<year>/<UTC time>/BACKUP_GITHUB.md    this file
```

**Nothing is replaced:** every file is dated, and the bucket's lock keeps it from being deleted or overwritten for 90 days. After a year it is removed.

**One account.** The bucket, the Terraform state and the DNS are in the same Cloudflare account. Keep two-factor login on it with recovery codes offline, and now and then download a copy to a disk outside Cloudflare.

**Not copied:**
- issues, pull requests and their discussions, and releases;
- the GHCR images, which are rebuilt from the code;
- the Actions secrets, repository and environment ones alike. The maintainer keeps them outside GitHub (`BACKUP_PLAN.md`). Terraform makes the environments themselves, their Postgres passwords and `SERVER_IP_SALKO0` (`infra/terraform/modules/github`, `infra/terraform/main.tf`).

**There are no automatic checks.** A failed run shows as failed in Actions, and GitHub emails it to whoever last changed the schedule in the workflow.

**GitHub pauses the schedule** of a public repository's workflows after 60 days without activity in the repository. The copies then stop, but nothing new goes uncopied, because nothing has changed. Actions → **Backup GitHub** → "Enable workflow" turns it back on.

## Switching it on

The variable `BACKUP_AGE_RECIPIENTS` switches it on. The bucket and its key are described in "Switching it on" in `infra/ansible/roles/backup/README.md`; the state is read with the key Terraform uses. Run it once with Actions → **Backup GitHub** → Run workflow.

## Checking it

The log of the step "Copy to the backup bucket" lists how many branches and tags went into the bundle, the state's serial number and the names of the variables. In the bucket, the newest dated files should be from the last Monday.

## Restoring

Download the files from the bucket. You need git, age and jq; Terraform and the GitHub CLI for the last steps.

**The repository,** into a new and empty repository:

```
git clone --mirror salko-website-<time>.bundle SaLKo_website.git
cd SaLKo_website.git
git push --mirror git@github.com:<new owner>/SaLKo_website.git
```

`git clone salko-website-<time>.bundle SaLKo_website` instead gives a working copy of `main`, with the other branches under `origin/`.

**The Terraform state:**

```
age -d -i salko-backup-maintainer.key terraform-<time>.tfstate.age > terraform.tfstate
```

- It holds the database passwords in clear text. Keep it out of shared folders, and delete it when you are done.
- Read the passwords:
  ```
  jq -r '.resources[] | select(.type == "random_password") | "\(.name): \(.instances[0].attributes.result)"' terraform.tfstate
  ```
- To put it in a new bucket (`BACKUP_PLAN.md`, S5):
  1. point `backend "s3"` in `infra/terraform/providers.tf` at the new bucket;
  2. `cd infra/terraform && terraform init -reconfigure`;
  3. `terraform state push <path to>/terraform.tfstate`.

**The variables,** into a repository:

```
f=actions-variables-<time>.json
for name in $(jq -r 'keys[]' "$f"); do
  gh variable set "$name" -R <owner>/<repo> --body "$(jq -r --arg n "$name" '.[$n]' "$f")"
done
```

Terraform sets `SERVER_IP_SALKO0` again on its next apply.
