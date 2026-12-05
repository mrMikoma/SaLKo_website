#################################################################
# Backups (nextjs/docs/BACKUP_PLAN.md)
#################################################################

# Not the state's bucket: the server's key is limited to this one. The API
# token needs Account → Workers R2 Storage → Edit.
resource "cloudflare_r2_bucket" "backups" {
  account_id = var.cloudflare_account_id
  name       = "salko-backups"
  location   = "eeur"

  lifecycle {
    prevent_destroy = true
  }
}

# Nothing can be deleted or overwritten for 90 days, not even with a key that
# may write: a taken-over server can't destroy its own backups.
resource "cloudflare_r2_bucket_lock" "backups" {
  account_id  = var.cloudflare_account_id
  bucket_name = cloudflare_r2_bucket.backups.name

  rules = [{
    id      = "keep-90-days"
    enabled = true
    prefix  = ""
    condition = {
      type            = "Age"
      max_age_seconds = 90 * 24 * 60 * 60
    }
  }]
}

# Copies older than a year are removed
resource "cloudflare_r2_bucket_lifecycle" "backups" {
  account_id  = var.cloudflare_account_id
  bucket_name = cloudflare_r2_bucket.backups.name

  rules = [{
    id      = "delete-after-a-year"
    enabled = true
    conditions = {
      prefix = ""
    }
    delete_objects_transition = {
      condition = {
        type    = "Age"
        max_age = 365 * 24 * 60 * 60
      }
    }
  }]
}
