output "d1_database_id" {
  description = "Goes in wrangler.jsonc d1_databases[0].database_id"
  value       = cloudflare_d1_database.submissions.id
}

output "d1_preview_database_id" {
  description = "Goes in wrangler.jsonc previews.d1_databases[0].database_id"
  value       = cloudflare_d1_database.submissions_preview.id
}
