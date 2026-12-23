#!/usr/bin/env node
/**
 * Local SQLite FTS5 Apple AI/ML Knowledge Base — zero-dependency MCP stdio server.
 * Uses Node's built-in `node:sqlite` (DatabaseSync) with FTS5 + BM25 ranking and
 * exact substring fallback for Apple API symbol names and punctuation.
 */

import { mkdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'

const SERVER_NAME = 'apple-kb'
const SERVER_VERSION = '1.0.0'
const PROTOCOL_VERSION = '2024-11-05'

const DB_PATH = process.env.APPLE_KB_DB || join(homedir(), '.dsh', 'apple-kb', 'apple-kb.sqlite')

mkdirSync(dirname(DB_PATH), { recursive: true })
const db = new DatabaseSync(DB_PATH)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS entries (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    slug          TEXT UNIQUE,
    title         TEXT NOT NULL,
    framework     TEXT NOT NULL,
    kind          TEXT NOT NULL DEFAULT 'gotcha',
    os_version    TEXT NOT NULL DEFAULT '',
    sdk_version   TEXT NOT NULL DEFAULT '',
    source_url    TEXT NOT NULL DEFAULT '',
    snapshot_date TEXT NOT NULL DEFAULT '',
    tags          TEXT NOT NULL DEFAULT '',
    content       TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
    title,
    framework,
    kind,
    tags,
    os_version,
    sdk_version,
    content,
    content='entries',
    content_rowid='id',
    tokenize='porter unicode61'
  );

  CREATE TRIGGER IF NOT EXISTS entries_ai AFTER INSERT ON entries BEGIN
    INSERT INTO entries_fts(rowid, title, framework, kind, tags, os_version, sdk_version, content)
    VALUES (new.id, new.title, new.framework, new.kind, new.tags, new.os_version, new.sdk_version, new.content);
  END;

  CREATE TRIGGER IF NOT EXISTS entries_ad AFTER DELETE ON entries BEGIN
    INSERT INTO entries_fts(entries_fts, rowid, title, framework, kind, tags, os_version, sdk_version, content)
    VALUES ('delete', old.id, old.title, old.framework, old.kind, old.tags, old.os_version, old.sdk_version, old.content);
  END;

  CREATE TRIGGER IF NOT EXISTS entries_au AFTER UPDATE ON entries BEGIN
    INSERT INTO entries_fts(entries_fts, rowid, title, framework, kind, tags, os_version, sdk_version, content)
    VALUES ('delete', old.id, old.title, old.framework, old.kind, old.tags, old.os_version, old.sdk_version, old.content);
    INSERT INTO entries_fts(rowid, title, framework, kind, tags, os_version, sdk_version, content)
    VALUES (new.id, new.title, new.framework, new.kind, new.tags, new.os_version, new.sdk_version, new.content);
  END;
`)

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

function nowIso() {
  return new Date().toISOString()
}

function tokenizeQuery(raw) {
  return String(raw || '')
    .replace(/[^\p{L}\p{N}_]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 12)
}

function toFtsExpr(tokens, joiner = 'AND') {
  return tokens
    .map(t => `"${t.replace(/"/g, '""')}"*`)
    .join(` ${joiner} `)
}

function saveEntry(args) {
  const title = String(args?.title ?? '').trim()
  const framework = String(args?.framework ?? '').trim()
  const content = String(args?.content ?? '').trim()
  if (!title || !framework || !content) {
    throw new Error('Required fields: title, framework, content')
  }
  const slug = args?.slug ? String(args.slug).trim() : null
  const kind = String(args?.kind ?? 'gotcha').trim() || 'gotcha'
  const osVersion = String(args?.os_version ?? '').trim()
  const sdkVersion = String(args?.sdk_version ?? '').trim()
  const sourceUrl = String(args?.source_url ?? '').trim()
  const snapshotDate = String(args?.snapshot_date ?? todayIso()).trim() || todayIso()
  const tags = Array.isArray(args?.tags)
    ? args.tags.map(String).map(s => s.trim()).filter(Boolean).join(', ')
    : String(args?.tags ?? '').trim()
  const now = nowIso()

  if (slug) {
    const existing = db.prepare('SELECT id, created_at FROM entries WHERE slug = ?').get(slug)
    if (existing) {
      db.prepare(`
        UPDATE entries
        SET title = ?, framework = ?, kind = ?, os_version = ?, sdk_version = ?,
            source_url = ?, snapshot_date = ?, tags = ?, content = ?, updated_at = ?
        WHERE id = ?
      `).run(title, framework, kind, osVersion, sdkVersion, sourceUrl, snapshotDate, tags, content, now, existing.id)
      const updated = db.prepare('SELECT * FROM entries WHERE id = ?').get(existing.id)
      return { action: 'updated', entry: updated }
    }
  }

  const res = db.prepare(`
    INSERT INTO entries (slug, title, framework, kind, os_version, sdk_version, source_url, snapshot_date, tags, content, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(slug, title, framework, kind, osVersion, sdkVersion, sourceUrl, snapshotDate, tags, content, now, now)
  const inserted = db.prepare('SELECT * FROM entries WHERE id = ?').get(Number(res.lastInsertRowid))
  return { action: 'created', entry: inserted }
}

function runFtsSearch(ftsExpr, filters, limit) {
  const where = ['entries_fts MATCH ?']
  const params = [ftsExpr]
  if (filters.framework) {
    where.push('LOWER(e.framework) = LOWER(?)')
    params.push(filters.framework)
  }
  if (filters.kind) {
    where.push('LOWER(e.kind) = LOWER(?)')
    params.push(filters.kind)
  }
  if (filters.os_version) {
    where.push('LOWER(e.os_version) LIKE LOWER(?)')
    params.push(`%${filters.os_version}%`)
  }
  params.push(limit)
  return db.prepare(`
    SELECT
      e.id, e.slug, e.title, e.framework, e.kind, e.os_version, e.sdk_version,
      e.source_url, e.snapshot_date, e.tags, e.updated_at,
      bm25(entries_fts, 4.0, 2.0, 1.0, 2.5, 1.0, 1.0, 1.0) AS rank,
      snippet(entries_fts, 6, '[', ']', '…', 28) AS snippet
    FROM entries_fts
    JOIN entries e ON e.id = entries_fts.rowid
    WHERE ${where.join(' AND ')}
    ORDER BY rank
    LIMIT ?
  `).all(...params)
}

function searchEntries(args) {
  const query = String(args?.query ?? '').trim()
  const limit = Math.min(Math.max(Number(args?.limit) || 10, 1), 50)
  const filters = {
    framework: args?.framework ? String(args.framework).trim() : '',
    kind: args?.kind ? String(args.kind).trim() : '',
    os_version: args?.os_version ? String(args.os_version).trim() : '',
  }
  if (!query) {
    return { mode: 'list', results: listEntries({ ...filters, limit }).entries }
  }

  const tokens = tokenizeQuery(query)
  if (tokens.length > 0) {
    const andRows = runFtsSearch(toFtsExpr(tokens, 'AND'), filters, limit)
    if (andRows.length > 0) {
      return { mode: 'fts5_and', query, count: andRows.length, results: andRows }
    }
    if (tokens.length > 1) {
      const orRows = runFtsSearch(toFtsExpr(tokens, 'OR'), filters, limit)
      if (orRows.length > 0) {
        return { mode: 'fts5_or', query, count: orRows.length, results: orRows }
      }
    }
  }

  // Exact substring fallback (handles symbols/punctuation like `127.0.0.1:1977` or `fm respond --tool ocr`).
  const like = `%${query}%`
  const where = ['(e.title LIKE ? OR e.content LIKE ? OR e.tags LIKE ? OR e.source_url LIKE ?)']
  const params = [like, like, like, like]
  if (filters.framework) {
    where.push('LOWER(e.framework) = LOWER(?)')
    params.push(filters.framework)
  }
  if (filters.kind) {
    where.push('LOWER(e.kind) = LOWER(?)')
    params.push(filters.kind)
  }
  if (filters.os_version) {
    where.push('LOWER(e.os_version) LIKE LOWER(?)')
    params.push(`%${filters.os_version}%`)
  }
  params.push(limit)
  const likeRows = db.prepare(`
    SELECT
      e.id, e.slug, e.title, e.framework, e.kind, e.os_version, e.sdk_version,
      e.source_url, e.snapshot_date, e.tags, e.updated_at,
      substr(e.content, 1, 240) AS snippet
    FROM entries e
    WHERE ${where.join(' AND ')}
    ORDER BY e.updated_at DESC
    LIMIT ?
  `).all(...params)
  return { mode: 'like_fallback', query, count: likeRows.length, results: likeRows }
}

function getEntry(args) {
  if (args?.id !== undefined && args?.id !== null) {
    const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(Number(args.id))
    return row ?? { error: `No entry found with id=${args.id}` }
  }
  if (args?.slug) {
    const row = db.prepare('SELECT * FROM entries WHERE slug = ?').get(String(args.slug).trim())
    return row ?? { error: `No entry found with slug="${args.slug}"` }
  }
  throw new Error('Provide either id or slug')
}

function listEntries(args) {
  const limit = Math.min(Math.max(Number(args?.limit) || 25, 1), 100)
  const where = []
  const params = []
  if (args?.framework) {
    where.push('LOWER(framework) = LOWER(?)')
    params.push(String(args.framework).trim())
  }
  if (args?.kind) {
    where.push('LOWER(kind) = LOWER(?)')
    params.push(String(args.kind).trim())
  }
  if (args?.os_version) {
    where.push('LOWER(os_version) LIKE LOWER(?)')
    params.push(`%${String(args.os_version).trim()}%`)
  }
  const sqlWhere = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  params.push(limit)
  const entries = db.prepare(`
    SELECT id, slug, title, framework, kind, os_version, sdk_version, source_url, snapshot_date, tags, updated_at
    FROM entries
    ${sqlWhere}
    ORDER BY updated_at DESC
    LIMIT ?
  `).all(...params)
  return { count: entries.length, entries }
}

function deleteEntry(args) {
  if (args?.id !== undefined && args?.id !== null) {
    const res = db.prepare('DELETE FROM entries WHERE id = ?').run(Number(args.id))
    return { deleted: Number(res.changes) > 0, id: Number(args.id) }
  }
  if (args?.slug) {
    const res = db.prepare('DELETE FROM entries WHERE slug = ?').run(String(args.slug).trim())
    return { deleted: Number(res.changes) > 0, slug: String(args.slug).trim() }
  }
  throw new Error('Provide either id or slug')
}

function stats() {
  const total = db.prepare('SELECT COUNT(*) AS n FROM entries').get().n
  const byFramework = db.prepare('SELECT framework, COUNT(*) AS count FROM entries GROUP BY framework ORDER BY count DESC, framework ASC').all()
  const byKind = db.prepare('SELECT kind, COUNT(*) AS count FROM entries GROUP BY kind ORDER BY count DESC, kind ASC').all()
  let sizeBytes = 0
  try {
    sizeBytes = statSync(DB_PATH).size
  } catch {
    sizeBytes = 0
  }
  return { dbPath: DB_PATH, sizeBytes, total, byFramework, byKind }
}

const TOOLS = [
  {
    name: 'apple_kb_save',
    description: 'Save or upsert (when slug is provided) a pinned Apple AI/ML knowledge entry in the local SQLite FTS5 database. Always include OS/SDK version, source_url, and snapshot_date when known so stale API notes are obvious.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Optional stable unique identifier for idempotent upserts (e.g. "fm-gui-session-limit").' },
        title: { type: 'string', description: 'Short descriptive title.' },
        framework: { type: 'string', description: 'Framework or domain, e.g. Core ML, MLX, Metal, Vision, Foundation Models, Accelerate, Swift, Xcode.' },
        kind: { type: 'string', enum: ['doc', 'snippet', 'gotcha', 'wwdc', 'benchmark'], description: 'Entry category (default: gotcha).' },
        os_version: { type: 'string', description: 'OS version this applies to (e.g. "macOS 26 / iOS 26").' },
        sdk_version: { type: 'string', description: 'Xcode/SDK version (e.g. "Xcode 27.3 (27C47)").' },
        source_url: { type: 'string', description: 'Canonical URL or local file path backing this entry.' },
        snapshot_date: { type: 'string', description: 'ISO date YYYY-MM-DD (defaults to today).' },
        tags: {
          oneOf: [
            { type: 'string' },
            { type: 'array', items: { type: 'string' } },
          ],
          description: 'Comma-separated string or array of tags.',
        },
        content: { type: 'string', description: 'Markdown body: exact API notes, verified snippets, gotchas, or constraints.' },
      },
      required: ['title', 'framework', 'content'],
    },
  },
  {
    name: 'apple_kb_search',
    description: 'Search pinned Apple AI/ML knowledge entries using BM25-ranked SQLite FTS5 with exact-substring fallback for API symbols and flags.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords, API symbol name, flag, or phrase.' },
        framework: { type: 'string', description: 'Optional exact framework filter (case-insensitive).' },
        kind: { type: 'string', enum: ['doc', 'snippet', 'gotcha', 'wwdc', 'benchmark'], description: 'Optional category filter.' },
        os_version: { type: 'string', description: 'Optional substring filter on os_version.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max results (default 10).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'apple_kb_get',
    description: 'Fetch the full content and metadata of one entry by numeric id or slug.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'Numeric entry id.' },
        slug: { type: 'string', description: 'Stable entry slug.' },
      },
    },
  },
  {
    name: 'apple_kb_list',
    description: 'List recent entries (metadata only), optionally filtered by framework, kind, or os_version.',
    inputSchema: {
      type: 'object',
      properties: {
        framework: { type: 'string' },
        kind: { type: 'string', enum: ['doc', 'snippet', 'gotcha', 'wwdc', 'benchmark'] },
        os_version: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'apple_kb_delete',
    description: 'Delete an entry by numeric id or slug.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        slug: { type: 'string' },
      },
    },
  },
  {
    name: 'apple_kb_stats',
    description: 'Return database path, file size, total entry count, and counts grouped by framework and kind.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
]

function dispatchTool(name, args) {
  switch (name) {
    case 'apple_kb_save':
      return saveEntry(args)
    case 'apple_kb_search':
      return searchEntries(args)
    case 'apple_kb_get':
      return getEntry(args)
    case 'apple_kb_list':
      return listEntries(args)
    case 'apple_kb_delete':
      return deleteEntry(args)
    case 'apple_kb_stats':
      return stats()
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })

rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let req
  try {
    req = JSON.parse(trimmed)
  } catch (err) {
    process.stderr.write(`[apple-kb] invalid JSON: ${err.message}\n`)
    return
  }

  // Notifications have no id.
  if (req.id === undefined || req.id === null) return

  try {
    switch (req.method) {
      case 'initialize':
        send({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          },
        })
        break
      case 'ping':
        send({ jsonrpc: '2.0', id: req.id, result: {} })
        break
      case 'tools/list':
        send({ jsonrpc: '2.0', id: req.id, result: { tools: TOOLS } })
        break
      case 'tools/call': {
        const toolName = req.params?.name
        const toolArgs = req.params?.arguments ?? {}
        try {
          const data = dispatchTool(toolName, toolArgs)
          send({
            jsonrpc: '2.0',
            id: req.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
            },
          })
        } catch (err) {
          send({
            jsonrpc: '2.0',
            id: req.id,
            result: {
              content: [{ type: 'text', text: `Error: ${err.message}` }],
              isError: true,
            },
          })
        }
        break
      }
      default:
        send({
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32601, message: `Method not found: ${req.method}` },
        })
    }
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id: req.id,
      error: { code: -32603, message: err.message },
    })
  }
})

process.stderr.write(`[apple-kb] ready (db: ${DB_PATH})\n`)
