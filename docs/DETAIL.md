# Apple AI/ML Knowledge Base (`@local/dsh-apple-kb`)

Zero-dependency Node ESM MCP server backed by Node's built-in `node:sqlite` (`DatabaseSync`) with **FTS5 + BM25 ranking** and exact-substring fallback for Apple API symbol names, flags, and URLs.

- **Database:** `~/.dsh/apple-kb/apple-kb.sqlite` (override with `APPLE_KB_DB`)
- **Tools (`mcp__apple_kb__*`):** `apple_kb_save`, `apple_kb_search`, `apple_kb_get`, `apple_kb_list`, `apple_kb_delete`, `apple_kb_stats`
- **Pinning fields:** `framework`, `kind`, `os_version`, `sdk_version`, `source_url`, `snapshot_date`, `tags`
- **Seeding:** run `node seed.mjs` to idempotently upsert verified baseline entries for this Mac.
