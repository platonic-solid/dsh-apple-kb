#!/usr/bin/env node
/**
 * Idempotently seeds the local Apple AI/ML SQLite FTS5 knowledge base
 * by driving `server.mjs` over stdio MCP (so seeding also verifies the server).
 */

import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const serverPath = join(here, 'server.mjs')

const SEED_ENTRIES = [
  {
    slug: 'fm-afm3-limits-and-gui-requirement',
    title: 'Apple Foundation Models (/usr/bin/fm) limits & GUI-session requirement',
    framework: 'Foundation Models',
    kind: 'gotcha',
    os_version: 'macOS (8 GB M1 host)',
    sdk_version: 'Xcode 27.3 (27C47)',
    source_url: 'default-workspace/AGENTS.md',
    snapshot_date: '2026-12-22',
    tags: ['fm', 'afm-3-core', 'launchd', 'modelNotReady', 'localai', '8gb-m1'],
    content: [
      'This Mac runs Apple\'s on-device Foundation Model (`AFM 3 Core`, `/usr/bin/fm`): ~3B-class model with a **4,096-token** context window (~0.4 s warm, ~2 s cold on short prompts).',
      '',
      'Critical gotchas:',
      '- **Terminal/GUI session only:** never call `fm` from a `launchd` agent, daemon, or background service — it fails with `modelNotReady` ("Please use the Terminal app").',
      '- **`fm respond --tool ocr` hangs** on this 8 GB M1 Mac. Use `localai_vision` (`op: "ocr"`) or `localai vision ocr --image PATH` instead.',
      '- `pcc` (Private Cloud Compute) is unavailable in this local context; use default `system` model.',
      '- Prefer the typed DSH tools (`localai_ask`, `localai_json`, `localai_tokens`, `localai_health`) over shelling out.',
    ].join('\n'),
  },
  {
    slug: 'vision-maclens-vs-localai-ops',
    title: 'Apple Vision ops: localai_vision (11 ops) vs maclens_* (5 ops)',
    framework: 'Vision',
    kind: 'doc',
    os_version: 'macOS (8 GB M1 host)',
    sdk_version: 'dsh-apple-localai 0.1.0 / dsh-maclens 0.1.2',
    source_url: 'default-workspace/plugins/dsh-localai/AGENTS.md',
    snapshot_date: '2026-12-22',
    tags: ['vision', 'maclens', 'localai_vision', 'ocr', 'embed', 'saliency'],
    content: [
      'The stock `maclens_*` DSH tools only expose 5 Vision operations (`ocr`, `classify`, `faces`, `document`, `describe`).',
      'Use `localai_vision` (or CLI `localai vision <op>` / `localml <op>`) to reach all **11** Apple Vision operations:',
      '`ocr`, `classify`, `faces`, `document`, `describe`, `embed`, `barcodes`, `animals`, `pose`, `aesthetics`, `saliency`.',
      '',
      'Notes:',
      '- Vision is a CV toolkit, not a VLM: it transcribes/classifies, it does not caption freely.',
      '- `op: "embed"` returns image embeddings (`format: "floats" | "base64"`), useful for local similarity search.',
      '- `describe` rejects degenerate images (e.g. 1x1 px); test with real screenshots.',
    ].join('\n'),
  },
  {
    slug: 'visual-review-maclens-bridge-config',
    title: 'visual_review uses local maclens+fm loopback bridge (not Ollama/Qwen)',
    framework: 'Foundation Models',
    kind: 'gotcha',
    os_version: 'macOS (8 GB M1 host)',
    sdk_version: 'visual-review 1.0.1',
    source_url: 'default-workspace/AGENTS.md',
    snapshot_date: '2026-12-22',
    tags: ['visual_review', 'maclens+fm', '127.0.0.1:1977', 'bridge-api-key'],
    content: [
      '`visual_review` reads `~/.dsh/visual_review.config.json` on every call and points to the laptop\'s local GUI-session bridge:',
      '- URL: `http://127.0.0.1:1977/v1/chat/completions`',
      '- Model: `maclens+fm` (Apple Vision exact read + AFM answer)',
      '- Auth: bearer key from `~/.dsh/ai-gateway/bridge.key` (required since 2026-12-21; bearer-less requests return HTTP 401).',
      '- Managed by LaunchAgent `local.maclens.bridge` → `~/bin/start-maclens-bridge`.',
      '- Remember: it does NOT use Ollama/Qwen3-VL on this laptop.',
    ].join('\n'),
  },
  {
    slug: 'xcode-27-3-mcpbridge-pid-and-approval',
    title: 'Xcode 27.3 (27C47) xcrun mcpbridge: MCP_XCODE_PID bug & DocumentationSearch approval gate',
    framework: 'Xcode',
    kind: 'gotcha',
    os_version: 'macOS',
    sdk_version: 'Xcode 27.3 (27C47) / @zseven-w/dsh-xcode 0.1.0-rc.4',
    source_url: '/Users/moustacher/.dsh/profiles/desktop/node_modules/@zseven-w/dsh-xcode/src/bridge.ts',
    snapshot_date: '2026-12-22',
    tags: ['xcode', 'mcpbridge', 'MCP_XCODE_PID', 'DocumentationSearch', 'dsh-xcode', 'XcodeListWorkspaces'],
    content: [
      'Verified on Xcode 27.3 (build 27C47):',
      '1. **`MCP_XCODE_PID` bug:** passing `MCP_XCODE_PID=<pid>` explicitly to `/Applications/Xcode.app/Contents/Developer/usr/bin/mcpbridge` fails `tools/list` with `The connection to the Xcode tool service (pid ...) was lost.` Omitting `MCP_XCODE_PID` succeeds immediately and returns **51 tools** including `DocumentationSearch` and `XcodeListWorkspaces`.',
      '   - Patched locally in `@zseven-w/dsh-xcode` (`src/bridge.ts`, `lib/index.js`, `lib/mcp-server.js`, `plugins/xcode/scripts/mcp-server.mjs`) to only pass `xcodePid` when `picked.source` is `"explicit"` or `"env"`. Re-check after upgrading `@zseven-w/dsh-xcode`.',
      '2. **Project approval gate:** even with *Xcode → Settings → Intelligence → Model Context Protocol → Allow External Agents to Use Xcode Tools: Always*, calling `DocumentationSearch` without an open/approved project returns:',
      '   `"This agent isn\'t approved to use Xcode\'s tools yet. Call XcodeOpenWorkspace or XcodeNewProject first..."`',
      '3. **Workaround for headless doc lookup:** use `mcp__apple_docs__*` (`@local/dsh-apple-doc-mcp`) when no Xcode project is open.',
      '4. Note: Xcode 27.3 exposes `XcodeListWorkspaces` rather than `XcodeListWindows`.',
    ].join('\n'),
  },
  {
    slug: 'apple-doc-mcp-workflow',
    title: 'apple-doc-mcp workflow and local cache location',
    framework: 'General',
    kind: 'doc',
    os_version: 'cross-platform (headless)',
    sdk_version: 'apple-doc-mcp-server 1.9.6',
    source_url: 'https://github.com/MightyDillah/apple-doc-mcp',
    snapshot_date: '2026-12-22',
    tags: ['apple-doc-mcp', 'mcp__apple_docs__', 'documentation', 'wildcard', 'cache'],
    content: [
      'Mounted via `@local/dsh-apple-doc-mcp` (`mcp__apple_docs__*`), vendored locally under `default-workspace/plugins/dsh-apple-doc-mcp/`.',
      '',
      'Stateful lookup flow (always select a framework before searching):',
      '1. `discover_technologies` — browse/filter Apple frameworks (e.g. Core ML, Metal, Vision, Foundation Models).',
      '2. `choose_technology` — set the active framework (required before `search_symbols`).',
      '3. `search_symbols` — exact symbol resolution (`MLTensor`, `VNRecognizeTextRequest`) + `*` / `?` wildcard fallback; returns symbols first and articles separately.',
      '4. `get_documentation` — open full documentation for a symbol or path.',
      '',
      'Tip: downloaded doc JSON is cached under `default-workspace/plugins/dsh-apple-doc-mcp/.cache/`.',
      'Whenever you find a durable API signature, gotcha, or OS-version constraint, pin it in `apple_kb_save` with `os_version`, `sdk_version`, `source_url`, and `snapshot_date`.',
    ].join('\n'),
  },
]

const child = spawn(process.execPath, [serverPath], {
  stdio: ['pipe', 'pipe', 'inherit'],
})

const pending = new Map()
let nextId = 1

const rl = createInterface({ input: child.stdout, crlfDelay: Infinity })
rl.on('line', (line) => {
  const msg = JSON.parse(line)
  const waiter = pending.get(msg.id)
  if (waiter) {
    pending.delete(msg.id)
    if (msg.error) waiter.reject(new Error(msg.error.message))
    else waiter.resolve(msg.result)
  }
})

function rpc(method, params = {}) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
}

await rpc('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'seed', version: '1.0.0' },
})
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`)

for (const entry of SEED_ENTRIES) {
  const res = await rpc('tools/call', { name: 'apple_kb_save', arguments: entry })
  const data = JSON.parse(res.content[0].text)
  console.log(`${data.action}: [${data.entry.id}] ${data.entry.slug} (${data.entry.framework})`)
}

const statsRes = await rpc('tools/call', { name: 'apple_kb_stats', arguments: {} })
console.log('STATS:', statsRes.content[0].text)

child.stdin.end()
await new Promise(resolve => child.on('close', resolve))
