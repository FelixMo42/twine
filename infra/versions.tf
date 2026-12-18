terraform {
  required_version = ">= 1.10"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }

  # State lives in the R2 bucket `poetry-quest-tofu-state`, which was created by
  # hand and is deliberately not managed here. R2 speaks the S3 API, and its
  # conditional writes give us native state locking (use_lockfile).
  # Credentials: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY set to an R2 API token.
  backend "s3" {
    bucket = "poetry-quest-tofu-state"
    key    = "poetry-quest/terraform.tfstate"
    region = "auto"

    endpoints = {
      s3 = "https://3a2415faf438ad5325ad1e8cba534fd1.r2.cloudflarestorage.com"
    }

    use_lockfile                = true
    use_path_style              = true
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}

# Reads CLOUDFLARE_API_TOKEN from the environment.
provider "cloudflare" {}
