# dsh-apple-kb

Zero-dependency local **SQLite FTS5** knowledge base MCP server for DeepSeek Harness — retains pinned Apple AI/ML developer info (API notes, verified snippets, OS/SDK versions, gotchas) across sessions.

- Database: `~/.dsh/apple-kb/apple-kb.sqlite` (override with `APPLE_KB_DB`)
- Node 22+ (uses built-in `node:sqlite` with FTS5 + BM25, plus exact-substring fallback for symbols like `MLTensor` / URLs).

## Tools (`mcp__apple_kb__*`)

`apple_kb_save` (upsert by `slug`), `apple_kb_search` (BM25 + LIKE fallback), `apple_kb_get`, `apple_kb_list`, `apple_kb_delete`, `apple_kb_stats`.

## Install & seed

```sh
node seed.mjs        # idempotently seeds verified baseline entries
```

Install this directory as a DSH bundle; update the absolute path in `cordis.patch.yml` to match your checkout.
