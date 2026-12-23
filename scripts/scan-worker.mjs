// Claude Wrapped Chile: lee un lote de sesiones de Claude Code (.jsonl) y devuelve totales que se pueden sumar.
// Corre en un hilo aparte y solo lee.
import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import { BUILTIN_SLASH, GAP_CAP_MS, categorize, dayKey, inc, newAgg, ownText, scorePrompt, scoreReply, sinContexto, suelto } from './common.mjs';

const { files, year } = workerData;

const LANGS = {
  ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', ipynb: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', scala: 'Scala', dart: 'Dart',
  lua: 'Lua', r: 'R', jl: 'Julia', ex: 'Elixir', exs: 'Elixir', sol: 'Solidity', zig: 'Zig', vue: 'Vue', svelte: 'Svelte',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', sass: 'CSS', less: 'CSS',
  md: 'Markdown', mdx: 'Markdown', txt: 'Texto plano', rst: 'Texto plano',
  json: 'JSON', jsonl: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', csv: 'CSV', tsv: 'CSV',
  sql: 'SQL', sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', bat: 'Shell', dockerfile: 'Docker',
  svg: 'SVG', tf: 'Terraform', prisma: 'Prisma', graphql: 'GraphQL', gql: 'GraphQL',
};

const A = newAgg();
const YEAR_START = new Date(year, 0, 1).getTime();
const minuteMap = new Uint8Array(367 * 1440); // wall-clock minutes with any session active
const markMinutes = (from, to) => {
  let a = Math.max(0, Math.floor((from - YEAR_START) / 60000)), b = Math.min(minuteMap.length - 1, Math.floor((to - YEAR_START) / 60000));
  for (let i = a; i <= b; i++) minuteMap[i] = 1;
};
const seenMsgIds = new Set();
const seenPrompts = new Set();
// Al mover o bifurcar una sesión, Claude Code copia sus mensajes a otro archivo con el mismo uuid: se cuentan una vez.
const seenUuids = new Set();
// La extensión de VS Code, al bifurcar o rebobinar, cambia el uuid y deja el original en forkedFrom.messageUuid.
const isCopy = (id, orig) => { const ya = seenUuids.has(id) || seenUuids.has(orig); if (id) seenUuids.add(suelto(id)); if (orig) seenUuids.add(suelto(orig)); return ya; };
const ORIGINAL = /"forkedFrom":\{"sessionId":"[^"]*","messageUuid":"([^"]{8,64})"/;
const UUID_TS = /"uuid":"([^"]{8,64})","timestamp":"([^"]{20,30})"/;
const fileSet = new Set();

const day = k => (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 });

function projectName(cwd) {
  if (!cwd) return null;
  // Worktrees live under <repo>/.claude/worktrees/<name>; credit the repo.
  const root = cwd.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0];
  return path.basename(root).replace(/[-_](?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{6,}$/i, '') || null;
}

function humanText(content) {
  // Returns the human-typed text of a user message, or null for tool results / system noise.
  if (typeof content === 'string') return sinContexto(content);
  if (!Array.isArray(content)) return null;
  const parts = [];
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'tool_result') return null;
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
  }
  if (!parts.length) return null;
  // La app y la extensión de VS Code agregan bloques de contexto, como <system-reminder>: se sacan y se une el resto.
  const human = parts.map(sinContexto).filter(t => t.trim());
  return human.length ? human.join('\n') : null;
}

function processFile(file) {
  const isSub = /[\\/]subagents[\\/]|[\\/]agent-[^\\/]+\.jsonl$/.test(file); // hasta 2.0.x, agent-*.jsonl quedaba junto a la sesión
  const sessionId = path.basename(file, '.jsonl');
  const project = file.split(/[\\/]projects[\\/]/)[1]?.split(/[\\/]/)[0] || 'unknown';
  let stat;
  try { stat = fs.statSync(file); } catch { return; }
  A.files++; A.bytes += stat.size;
  if (isSub) A.subagentFiles++;

  const S = {
    id: sessionId, project, cwd: null, home: null, start: 0, end: 0, activeMs: 0, prompts: 0, msgs: 0, tokens: 0,
    entry: null, text: '', textPrompts: 0, last: 0, days: new Set(), firstDay: null,
  };

  const touch = (ts, kind) => {
    if (!ts) return;
    const d = new Date(ts);
    if (d.getFullYear() !== year) return false;
    if (!S.start || ts < S.start) S.start = ts;
    if (ts > S.end) S.end = ts;
    if (S.last && ts > S.last) {
      const gap = ts - S.last;
      const add = gap <= GAP_CAP_MS ? gap : kind === 'prompt' ? 0 : GAP_CAP_MS; // una pausa larga no cuenta; si la cierra Claude, estaba trabajando
      S.activeMs += add;
      if (!isSub) { day(dayKey(d)).minutes += add / 60000; markMinutes(ts - add, ts); }
    }
    if (ts > S.last) S.last = ts;
    if (!isSub && kind) S.days.add(dayKey(d));
    return true;
  };

  const fd = fs.openSync(file, 'r');
  const CHUNK = 1 << 22;
  const buf = Buffer.allocUnsafe(CHUNK);
  let carry = null;
  let pos = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, pos);
      if (n <= 0) break;
      pos += n;
      let data = buf.subarray(0, n);
      if (carry) { data = Buffer.concat([carry, data]); carry = null; }
      let start = 0;
      for (;;) {
        const nl = data.indexOf(10, start);
        if (nl === -1) { carry = Buffer.from(data.subarray(start)); break; }
        if (nl > start) handleLine(data.subarray(start, nl), S, isSub, touch);
        start = nl + 1;
      }
    }
    if (carry && carry.length) handleLine(carry, S, isSub, touch);
  } finally { fs.closeSync(fd); }

  if (isSub || !S.start) return;
  // Session summary
  const sd = new Date(S.start);
  for (const k of S.days) day(k).sessions++;
  const cat = categorize(S.text);
  A.sessions.push({
    project: projectName(S.home || S.cwd) || S.project, cwd: S.home || S.cwd, start: S.start, end: S.end,
    activeMin: Math.round(S.activeMs / 60000), prompts: S.prompts, msgs: S.msgs, tokens: S.tokens,
    entry: S.entry, cat, weekday: sd.getDay(),
  });
}

const PREFIX = Buffer.from('{"type":"');

function handleLine(line, S, isSub, touch) {
  // Fast skip: metadata lines start with {"type":"<kind>" and are not messages.
  if (line.length > 12 && line.compare(PREFIX, 0, PREFIX.length, 0, PREFIX.length) === 0) {
    const head = line.subarray(9, 24).toString('latin1');
    if (!head.startsWith('user"') && !head.startsWith('assistant"') && !(head.startsWith('attachment"') && line.includes('"queued_command"'))) return;
  }
  const s = line.toString('utf8');
  // User lines that carry tool results can be huge; only their timestamp matters.
  if (s.includes('"tool_result"') && !s.includes('"type":"assistant"')) {
    const m = UUID_TS.exec(s);
    if (m && isCopy(m[1], ORIGINAL.exec(s)?.[1])) return;
    const i = m ? -1 : s.lastIndexOf('"timestamp":"');
    if (m) touch(Date.parse(m[2]), null); else if (i !== -1) touch(Date.parse(s.slice(i + 13, i + 37)), null);
    if (/"(?:text|content)":"\[Request interrupted by user/.test(s)) A.interrupts++;
    return;
  }
  let o;
  try { o = JSON.parse(s); } catch { return; }
  // Lo que la persona manda mientras Claude trabaja queda como adjunto "queued_command", no como mensaje.
  const queued = o.type === 'attachment' && o.attachment?.type === 'queued_command' && (o.attachment.commandMode || 'prompt') === 'prompt' ? o.attachment : null;
  if (o.type !== 'user' && o.type !== 'assistant' && !queued) return;
  const origin = (queued || o).origin?.kind;
  if (o.type !== 'assistant' && ((origin && origin !== 'human') || o.turnOrigin === 'host_synthetic')) return; // avisos automáticos, mensajes de otras sesiones y lo que la app manda sola
  const ts = Date.parse(o.timestamp);
  for (const id of [o.sessionId, o.forkedFrom?.sessionId]) if (id) A.sids[id] = 1; // una copia conserva el sessionId de la original
  if (!ts || isCopy(o.uuid, o.forkedFrom?.messageUuid)) return;
  if (o.isSidechain) isSub = true; // en 1.x los subagentes van dentro de la misma sesión
  if (o.cwd) { S.cwd ||= o.cwd; if (!S.home && o.cwd.replace(/[^a-zA-Z0-9]/g, '-') === S.project) S.home = o.cwd; }
  if (!S.entry && o.entrypoint) { S.entry = o.entrypoint; }
  const ok = touch(ts, o.type === 'assistant' ? 'msg' : 'prompt');
  if (!ok) return;
  const d = new Date(ts);
  const dk = dayKey(d);
  if (o.version && !isSub) A.versions[o.version] = 1;

  if (o.type === 'assistant') {
    const m = o.message || {};
    const model = m.model;
    if (!model || model === '<synthetic>') return;
    const id = m.id || o.uuid;
    const first = !seenMsgIds.has(id);
    if (first) {
      seenMsgIds.add(id);
      const u = m.usage || {};
      // Haiku 5.5 cobra más sobre 100.000 tokens de prompt, y el modo rápido cuesta el doble: van aparte para el precio.
      const largo = /haiku-5-5/.test(model) && (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) > 100000 ? 5 : 1;
      const factor = largo * (u.speed === 'fast' ? 2 : 1), clave = factor > 1 ? `${model}|x${factor}` : model;
      const mm = (A.models[clave] ||= { msgs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
      mm.msgs++;
      mm.input += u.input_tokens || 0;
      mm.output += u.output_tokens || 0;
      mm.cacheRead += u.cache_read_input_tokens || 0;
      mm.cacheWrite += u.cache_creation_input_tokens || 0;
      mm.cacheWrite1h += u.cache_creation?.ephemeral_1h_input_tokens || 0; // la de una hora cuesta más
      const tok = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      S.tokens += tok;
      day(dk).tokens += tok;
      A.webSearches += u.server_tool_use?.web_search_requests || 0;
      if (!isSub) { A.assistantTurns++; S.msgs++; day(dk).msgs++; }
    }
    for (const b of Array.isArray(m.content) ? m.content : []) {
      if (b.type === 'text' && typeof b.text === 'string') {
        if (!first && b.text.length < 5) continue;
        scoreReply(A, b.text);
      } else if (b.type === 'tool_use') {
        const name = b.name || 'unknown';
        const inp = b.input || {};
        inc(A.tools, name.startsWith('mcp__') ? 'MCP' : name);
        if (name === 'Skill' && inp.skill) inc(A.skills, String(inp.skill).replace(/^\//, ''));
        if (name === 'Task' || name === 'Agent') A.subagentsSpawned++;
        if (name === 'WebFetch') A.webFetches++;
        if (name === 'WebSearch') A.webSearches++;
        if (name === 'TodoWrite') A.todoUpdates++;
        if (name === 'Bash' && typeof inp.command === 'string') {
          if (/\bgit\b[^\n]*\bcommit\b/.test(inp.command)) A.gitCommits++;
          if (/\bgit\b[^\n]*\bpush\b/.test(inp.command)) A.gitPushes++;
        }
        const fp = inp.file_path || inp.notebook_path || inp.path;
        if (typeof fp === 'string' && /^(Edit|Write|MultiEdit|NotebookEdit|Read)$/.test(name)) {
          const base = path.basename(fp).toLowerCase();
          const ext = base === 'dockerfile' ? 'dockerfile' : base.includes('.') ? base.split('.').pop() : '';
          const lang = LANGS[ext];
          if (lang) inc(A.langs, lang, name === 'Read' ? 1 : 3);
          if (name !== 'Read' && fileSet.size < 200000) fileSet.add(fp);
        }
        if (name === 'Write' && typeof inp.content === 'string') A.linesWritten += inp.content.split('\n').length;
        if (name === 'Edit' && typeof inp.new_string === 'string') A.linesWritten += inp.new_string.split('\n').length;
      }
    }
    return;
  }

  // user
  if (isSub || o.isMeta || o.isCompactSummary || o.isVisibleInTranscriptOnly) return;
  const text = humanText(queued ? queued.prompt : o.message?.content);
  if (text == null) return;
  const t = text.trim();
  if (!t) return;
  if (t.startsWith('[Request interrupted by user')) { A.interrupts++; return; }
  if (t.startsWith('<local-command') || t.startsWith('Caveat:') || t.startsWith('<task-notification') ||
      t.startsWith('<bash-') || t.startsWith('<user-memory') || t.startsWith('This session is being continued') ||
      /^(I hit my usage limit while you were working|Alcanc[eé] mi l[ií]mite de uso mientras trabajabas)/.test(t)) return; // la app lo manda sola cuando se renueva el límite
  const pid = o.promptId || o.uuid;
  const key = `${pid}:${ts}:${t.length}`;
  if (pid && seenPrompts.has(key)) return;
  if (pid) seenPrompts.add(key);

  let prompt = t;
  const cmd = t.startsWith('<command-') && t.match(/<command-name>\s*(\/?[^<\s]+)\s*<\/command-name>/);
  if (cmd) {
    const name = cmd[1];
    if (!name.startsWith('/') || BUILTIN_SLASH.has(name)) return; // una skill que cargó Claude, o un comando como /model
    A.slashPrompts++;
    inc(A.slash, name.slice(1));
    const args = t.match(/<command-args>([\s\S]*?)<\/command-args>/);
    prompt = args ? args[1].trim() : '';
    if (!prompt) prompt = name;
  } else if (t.startsWith('<') && !t.startsWith('<pasted_content') && (origin !== 'human' || t.startsWith('<create-pr-command'))) return; // other system wrappers

  A.prompts++; S.prompts++;
  day(dk).prompts++;
  A.hours[d.getHours()]++;
  A.weekdays[d.getDay()]++;
  const words = scorePrompt(A, prompt);
  const own = ownText(prompt) || prompt; // sin lo pegado, para no clasificar la sesión por un documento ajeno
  if (S.textPrompts < 3) { S.text += ' ' + own.slice(0, 1500); S.textPrompts++; }
  const snippet = own.replace(/\s+/g, ' ').slice(0, 160);
  if (!A.firstPrompt || ts < A.firstPrompt.ts) A.firstPrompt = { ts, text: snippet, project: projectName(S.cwd) };
  if (!A.longestPrompt || words > A.longestPrompt.words) A.longestPrompt = { ts, words };
}

for (const f of files) {
  try { processFile(f); } catch (e) { /* skip unreadable file */ }
  parentPort.postMessage({ progress: 1 });
}
A.filesTouched = fileSet.size; // only the count leaves the worker, never the paths
parentPort.postMessage({ done: A, minuteMap });
