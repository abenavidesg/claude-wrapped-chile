#!/usr/bin/env node
// Claude Wrapped Chile: lee tu historial local de Claude Code y arma una página estilo Wrapped,
// en español de Chile. Todo se queda en este computador. Adaptado de claude-wrapped, de Nate Herk (MIT).
//
//   node wrapped.mjs [--year 2026] [--name Cata] [--dolar 1010] [--chat <exportación .zip o carpeta>] [--out <carpeta>] [--no-open]
//
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { execSync, spawn } from 'node:child_process';
import { scanChatExport } from './chat-export.mjs';
import { BUILTIN_SLASH, pad, dayKey, suelto } from './common.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');

// ---------- args ----------
const argv = process.argv.slice(2).flatMap(a => { const m = /^(--[a-z]+)=([\s\S]*)$/.exec(a); return m ? [m[1], m[2]] : [a]; }); // acepta --year 2025 y --year=2025
const arg = (name, def) => { const i = argv.indexOf('--' + name); return i === -1 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const HOY = new Date();
const YEAR = Number(arg('year', HOY.getFullYear() - (HOY.getMonth() === 0 ? 1 : 0))); // en enero, el Wrapped es del año que terminó
const OPEN = !argv.includes('--no-open');
const casa = p => p.replace(/^~(?=$|[\\/])/, () => os.homedir()); // entre comillas, o en PowerShell, la ~ llega sin expandir
const CHATS = argv.flatMap((a, i) => (a === '--chat' && argv[i + 1] && !argv[i + 1].startsWith('--') ? [casa(argv[i + 1])] : []));
const CHAT = CHATS.length ? CHATS : null; // una exportación puede venir en varios zip: se repite --chat
const OUT_DIR = path.resolve(casa(String(arg('out', path.join(os.homedir(), 'claude-wrapped-chile')))));
const DOLAR = Number(String(arg('dolar', '')).replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) || null; // pesos por dólar; acepta 1010, 1.010 y 1010,5
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const log = (...a) => process.stderr.write(a.join(' ') + '\n');
const num = n => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, '.');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ---------- find transcripts ----------
const projectsDir = path.join(CLAUDE_DIR, 'projects');
if (!fs.existsSync(projectsDir) && !CHAT && !fs.existsSync(path.join(CLAUDE_DIR, 'history.jsonl'))) {
  log(`No hay historial de Claude Code en ${projectsDir}. Usa Claude Code unos días, o pasa --chat <el zip de tu exportación de claude.ai>.`);
  process.exit(2);
}
function walk(dir, out) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) {
      try { const st = fs.statSync(p); if (new Date(st.mtimeMs).getFullYear() >= YEAR) out.push({ p, size: st.size }); } catch {}
    }
  }
  return out;
}
const groups = [];
for (const d of (fs.existsSync(projectsDir) ? fs.readdirSync(projectsDir, { withFileTypes: true }) : [])) {
  if (!d.isDirectory()) continue;
  const files = walk(path.join(projectsDir, d.name), []);
  if (files.length) groups.push({ files, size: files.reduce((a, f) => a + f.size, 0) });
}
const totalFiles = groups.reduce((a, g) => a + g.files.length, 0);
const totalBytes = groups.reduce((a, g) => a + g.size, 0);
if (totalFiles) log(`Claude Wrapped Chile ${YEAR}: leyendo ${totalFiles === 1 ? 'un archivo' : num(totalFiles) + ' archivos'} de historial (${(totalBytes / 1e9).toFixed(2).replace('.', ',')} GB) de ${projectsDir}`);
const noHistory = () => {
  log(`\nNo encontré sesiones de Claude Code del ${YEAR} en este computador, así que todavía no hay nada que mostrar.`);
  log(`Usa Claude Code unos días y vuelve a correrlo. Para otro año, agrega --year ${YEAR === HOY.getFullYear() ? YEAR - 1 : HOY.getFullYear()}. ¿Usas la app de Claude? Exporta tus datos en claude.ai (Configuración > Privacidad > Exportar datos) y agrega --chat <el zip>.`);
  process.exit(2);
};

// ---------- sesiones copiadas ----------
// Al mover o bifurcar una sesión, Claude Code copia su historial a otro archivo, a veces en otra carpeta. Las carpetas
// que comparten mensajes van al mismo hilo, que los cuenta una sola vez; primero el archivo más grande, que es el más completo.
let copiaCompactada = false;
function headUuids(file) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return []; }
  try {
    const buf = Buffer.allocUnsafe(1 << 18); let text = '';
    for (let pos = 0; pos < 1 << 24;) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos); if (n <= 0) break;
      pos += n; text = text.slice(-80) + buf.toString('latin1', 0, n);
      const ids = [...text.matchAll(/"(?:uuid|messageUuid)":"([^"]{8,64})"/g)].map(m => suelto(m[1])); if (ids.length) { copiaCompactada ||= text.slice(0, text.indexOf('"uuid":"')).includes('"subtype":"compact_boundary"'); return ids; }
    }
  } catch {} finally { fs.closeSync(fd); }
  return [];
}
const parent = groups.map((_, i) => i), owner = new Map();
const root = i => { while (parent[i] !== i) i = parent[i]; return i; };
groups.forEach((g, i) => { for (const f of g.files) if (!/[\\/]subagents[\\/]/.test(f.p)) for (const u of headUuids(f.p)) {
  if (owner.has(u)) { const a = root(i), b = root(owner.get(u)); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); } else owner.set(u, i); } });
// Una copia hecha después de compactar parte en la compactación y no comparte el comienzo con su original: ahí se lee todo en un solo hilo.
if (copiaCompactada) parent.fill(0);
const clusters = new Map();
groups.forEach((g, i) => { const r = root(i), c = clusters.get(r) || { files: [], size: 0 }; c.files.push(...g.files); c.size += g.size; clusters.set(r, c); });
groups.length = 0;
for (const c of clusters.values()) { const sub = f => /[\\/]subagents[\\/]/.test(f.p); c.files.sort((a, b) => sub(a) - sub(b) || b.size - a.size || (a.p < b.p ? -1 : 1)); groups.push(c); }

// ---------- scan in parallel (one cluster of folders never splits across workers) ----------
const nWorkers = Math.max(1, Math.min(8, (os.cpus()?.length || 2) - 1, groups.length));
const buckets = Array.from({ length: nWorkers }, () => ({ files: [], size: 0 }));
groups.sort((a, b) => b.size - a.size);
for (const g of groups) { const b = buckets.reduce((m, x) => (x.size < m.size ? x : m)); b.files.push(...g.files.map(f => f.p)); b.size += g.size; }

const t0 = Date.now();
let doneFiles = 0, lastPct = 0;
const wall = new Uint8Array(367 * 1440);
const parts = await Promise.all(buckets.filter(b => b.files.length).map(b => new Promise((resolve, reject) => {
  const w = new Worker(path.join(HERE, 'scan-worker.mjs'), { workerData: { files: b.files, year: YEAR } });
  w.on('message', m => {
    if (m.progress) {
      doneFiles++;
      const pct = Math.floor((doneFiles / totalFiles) * 10) * 10;
      if (pct > lastPct) { lastPct = pct; log(`  ${pct}%`); }
    } else if (m.done) { for (let i = 0; i < wall.length; i++) wall[i] |= m.minuteMap[i]; resolve(m.done); }
  });
  w.on('error', reject);
})));
if (totalFiles) log(`  listo en ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s`);

// ---------- merge ----------
function mergeAgg(acc, p) {
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'number') acc[k] = (acc[k] || 0) + v;
    else if (Array.isArray(v) && k === 'sessions') acc[k] = (acc[k] || []).concat(v);
    else if (Array.isArray(v)) acc[k] = (acc[k] || new Array(v.length).fill(0)).map((x, i) => x + v[i]);
    else if (k === 'firstPrompt') { if (v && (!acc[k] || v.ts < acc[k].ts)) acc[k] = v; }
    else if (k === 'longestPrompt') { if (v && (!acc[k] || v.words > acc[k].words)) acc[k] = v; }
    else if (v && typeof v === 'object') {
      acc[k] ||= {};
      for (const [kk, vv] of Object.entries(v)) {
        if (typeof vv === 'number') acc[k][kk] = (acc[k][kk] || 0) + vv;
        else { const t = (acc[k][kk] ||= {}); for (const [a, b] of Object.entries(vv)) t[a] = (t[a] || 0) + b; }
      }
    }
  }
  return acc;
}
const A = parts.reduce(mergeAgg, {});
A.hours ||= new Array(24).fill(0); A.weekdays ||= new Array(7).fill(0);
A.prompts ||= 0; A.sessions ||= []; A.days ||= {}; A.models ||= {};

// ---------- older activity Claude Code keeps outside transcripts ----------
// history.jsonl (typed prompts) and stats-cache.json (/stats daily totals) often reach further back.
const transcriptDays = new Set(Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs));
let extraDays = 0, extraPrompts = 0; const vistas = new Set();
try {
  const lines = fs.readFileSync(path.join(CLAUDE_DIR, 'history.jsonl'), 'utf8').split('\n');
  for (const l of lines) {
    if (!l) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    const d = new Date(o.timestamp);
    if (d.getFullYear() !== YEAR) continue;
    const k = dayKey(d);
    if (o.sessionId ? A.sids?.[o.sessionId] : transcriptDays.has(k)) continue; // ya se contó en su sesión
    const t = String(o.display || '').trim();
    if (!t || BUILTIN_SLASH.has(t.split(/\s/)[0])) continue;
    const dd = (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0, history: true });
    dd.prompts++; A.prompts++; extraPrompts++;
    if (o.sessionId && !vistas.has(k + o.sessionId)) { dd.sessions++; if (!vistas.has(o.sessionId)) A.extraSessions = (A.extraSessions || 0) + 1; vistas.add(o.sessionId).add(k + o.sessionId); }
    A.hours[d.getHours()]++; A.weekdays[d.getDay()]++;
    if (!A.firstPrompt || d.getTime() < A.firstPrompt.ts) A.firstPrompt = { ts: d.getTime(), text: t.replace(/\s+/g, ' ').slice(0, 160), project: o.project ? path.basename(o.project) : null };
  }
} catch {}
try {
  const sc = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, 'stats-cache.json'), 'utf8'));
  for (const a of sc.dailyActivity || []) {
    if (!a.date?.startsWith(String(YEAR)) || transcriptDays.has(a.date)) continue;
    const dd = (A.days[a.date] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0, history: true });
    if (!dd.sessions && a.sessionCount) { dd.sessions = a.sessionCount; A.extraSessions = (A.extraSessions || 0) + a.sessionCount; }
    if (!dd.msgs && a.messageCount) dd.msgs = Math.round(a.messageCount / 2);
  }
} catch {}
for (const k of Object.keys(A.days)) if (!transcriptDays.has(k)) extraDays++;
// Desde cuándo hay sesiones guardadas. history.jsonl llega más atrás, pero solo trae los prompts: ni horas, ni modelos, ni valor.
const codeFirstDay = [...transcriptDays].sort()[0] || null;

// ---------- claude.ai chat export (optional) ----------
let chat = null;
if (CHAT) {
  try {
    const t1 = Date.now();
    const r = scanChatExport(CHAT, YEAR);
    for (const f of r.fallas) log(`  me salté una parte de la exportación: ${f}`);
    if (!r.chat.conversations) {
      // The file was read but nothing in it was usable: say why instead of building an empty chat slide.
      const sn = r.seen, yrs = Object.keys(sn.years).sort().reverse();
      if (!sn.conversations) log(`\nLa exportación no trae ninguna conversación.`);
      else if (!sn.inYear && yrs.length) log(`\nLa exportación trae ${num(sn.conversations)} chats, pero ninguno del ${YEAR}. Hay chats de ${yrs.join(', ')}. Prueba con --year ${yrs[0]}.`);
      else {
        log(`\nLa exportación trae ${num(sn.conversations)} chats y ${num(sn.messages)} mensajes, pero no pude leer ninguno como prompt tuyo. Puede que haya cambiado el formato.`);
        log(`  campos de los chats: ${(sn.convKeys || []).join(', ') || 'ninguno'}`);
        log(`  campos de los mensajes: ${(sn.msgKeys || []).join(', ') || 'ninguno'}`);
      }
      throw new Error('no hay nada que agregar');
    }
    mergeAgg(A, r.agg);
    for (let i = 0; i < wall.length; i++) wall[i] |= r.minuteMap[i];
    chat = r.chat;
    log(`  exportación: ${num(chat.conversations)} chats del ${YEAR}, leídos en ${((Date.now() - t1) / 1000).toFixed(1).replace('.', ',')} s`);
  } catch (e) {
    log(`\nNo pude usar la exportación: ${e.message}`);
    if (!totalFiles) process.exit(2);
    log('Sigo solo con tu historial de Claude Code.');
  }
}
if (!A.prompts) noHistory();
if (!A.sessions.some(s => s.prompts)) {
  log(`\nDel ${YEAR} solo queda la lista de tus prompts: Claude Code ya borró esas sesiones, así que no alcanza para armar el Wrapped.`);
  process.exit(2);
}

// ---------- models & value ----------
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function prettyModel(id) {
  const s = id.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/\[.*\]$/, '');
  let m = s.match(/^(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,2}))?(?:-|$)/);
  if (m) return { family: m[1], ver: Number(m[2] + '.' + (m[3] || 0)), name: `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}` };
  m = s.match(/^(\d+)(?:-(\d))?-(opus|sonnet|haiku)/);
  if (m) return { family: m[3], ver: Number(m[1] + '.' + (m[2] || 0)), name: `${cap(m[3])} ${m[1]}${m[2] ? '.' + m[2] : ''}` };
  return { family: 'other', ver: 0, name: id };
}
// USD por millón de tokens: [entrada, salida, lectura de caché]. Escribir en caché cuesta 1,25 veces la entrada, o 2 si dura una hora.
// Precios de https://platform.claude.com/docs/en/about-claude/pricing (diciembre de 2026).
function price(family, v) {
  switch (family) {
    case 'fable': case 'mythos': return v >= 5.2 ? [8, 40, 0.2] : v >= 5.1 ? [10, 50, 0.25] : [10, 50, 1];
    case 'opus': return v >= 5.5 ? [4, 20, 0.2] : v >= 4.5 ? [5, 25, 0.5] : [15, 75, 1.5];
    case 'sonnet': return v >= 5.5 ? [2, 10, 0.1] : v >= 5 ? [2, 10, 0.2] : [3, 15, 0.3];
    case 'haiku': return v >= 5.5 ? [0.1, 0.5, 0.01] : v >= 4.5 ? [1, 5, 0.1] : v >= 3.5 ? [0.8, 4, 0.08] : [0.25, 1.25, 0.03];
    default: return [3, 15, 0.3];
  }
}
const modelRows = {};
let usd = 0, tokIn = 0, tokOut = 0, tokCR = 0, tokCW = 0;
for (const [clave, m] of Object.entries(A.models)) {
  const [id, f] = clave.split('|x'), pm = prettyModel(id);
  const [pi, po, pr] = price(pm.family, pm.ver).map(x => x * (Number(f) || 1));
  const cost = (m.input * pi + m.output * po + m.cacheRead * pr + (m.cacheWrite * 1.25 + (m.cacheWrite1h || 0) * 0.75) * pi) / 1e6;
  usd += cost; tokIn += m.input; tokOut += m.output; tokCR += m.cacheRead; tokCW += m.cacheWrite;
  const r = (modelRows[pm.name] ||= { name: pm.name, family: pm.family, msgs: 0, tokens: 0, output: 0, usd: 0 });
  r.msgs += m.msgs; r.tokens += m.input + m.output + m.cacheRead + m.cacheWrite; r.output += m.output; r.usd += cost;
}
const totalMsgs = Object.values(modelRows).reduce((a, r) => a + r.msgs, 0) || 1;
const models = Object.values(modelRows).sort((a, b) => b.msgs - a.msgs)
  .map(r => ({ ...r, share: r.msgs / totalMsgs, usd: Math.round(r.usd) }));

// ---------- days, streaks, time ----------
const activeDayKeys = Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs).sort();
let longest = 0, run = 0, prev = null, longestEnd = null;
for (const k of activeDayKeys) {
  const d = new Date(k + 'T12:00:00');
  run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
  if (run > longest) { longest = run; longestEnd = k; }
  prev = d;
}
const activeMinutes = A.sessions.reduce((a, s) => a + s.activeMin, 0); // Claude-time, parallel sessions add up
let wallMinutes = 0; const wallByDay = {};
const Y0 = new Date(YEAR, 0, 1).getTime();
for (let i = 0; i < wall.length; i++) if (wall[i]) { wallMinutes++; const k = dayKey(new Date(Y0 + i * 60000)); wallByDay[k] = (wallByDay[k] || 0) + 1; }
const tokenDays = activeDayKeys.filter(k => A.days[k].tokens > 0).length || 1;
const biggest = activeDayKeys.reduce((b, k) => (!b || A.days[k].prompts > A.days[b].prompts ? k : b), null);
const sessionsMain = A.sessions.filter(s => s.prompts > 0);
const longestSession = sessionsMain.reduce((b, s) => (!b || s.activeMin > b.activeMin ? s : b), null);
const sortedLens = sessionsMain.map(s => s.activeMin).sort((a, b) => a - b);
const medianSession = sortedLens.length ? sortedLens[Math.floor(sortedLens.length / 2)] : 0;

// ---------- projects, use cases, tools ----------
const projMap = {};
for (const s of sessionsMain) {
  const name = s.project || 'sin nombre';
  const p = (projMap[name] ||= { name, minutes: 0, sessions: 0, prompts: 0 });
  p.minutes += s.activeMin; p.sessions++; p.prompts += s.prompts;
}
const projects = Object.values(projMap).sort((a, b) => b.minutes - a.minutes || b.prompts - a.prompts);
const caseMap = {};
for (const s of sessionsMain) { const c = (caseMap[s.cat] ||= { name: s.cat, sessions: 0, prompts: 0 }); c.sessions++; c.prompts += s.prompts; }
const caseTotal = sessionsMain.reduce((a, s) => a + s.prompts, 0) || 1;
const useCases = Object.values(caseMap).sort((a, b) => b.prompts - a.prompts).map(c => ({ ...c, share: c.prompts / caseTotal }));
const top = (o, n = 10) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
const toolTotal = Object.values(A.tools || {}).reduce((a, b) => a + b, 0);
// "anthropic-skills:docx" y "docx" son la misma skill: se suman y se muestran con el nombre corto.
const shortNames = o => { const r = {}; for (const [k, n] of Object.entries(o || {})) { const s = k.split(':').pop(); r[s] = (r[s] || 0) + n; } return r; };
const langTotal = Object.values(A.langs || {}).reduce((a, b) => a + b, 0) || 1;
const langs = top(A.langs, 8).map(l => ({ ...l, share: l.count / langTotal }));

// ---------- percentile (estimate) ----------
// Benchmark: Anthropic's Claude Code cost docs say the average is about $13 per developer per
// active day, under $30 for 90% of users. Modeled as a log-normal with median $8.33, sigma 1.0.
function phi(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
const perDay = usd / tokenDays;
const topRaw = perDay > 0 ? (1 - phi((Math.log(perDay) - Math.log(8.33)) / 1.0)) * 100 : 100;
const BUCKETS = [0.01, 0.1, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50];
const topPct = BUCKETS.find(b => topRaw <= b) ?? null;

// ---------- personality ----------
const T = A.tools || {};
const builds = (T.Edit || 0) + (T.Write || 0) + (T.MultiEdit || 0) + (T.NotebookEdit || 0);
const reads = (T.Read || 0) + (T.Grep || 0) + (T.Glob || 0) + (T.WebFetch || 0) + (T.WebSearch || 0) + (T.LS || 0);
const hoursTotal = A.hours.reduce((a, b) => a + b, 0) || 1;
const share = (from, to) => { let n = 0; for (let h = from; h !== to; h = (h + 1) % 24) n += A.hours[h]; return n / hoursTotal; };
const sessionsN = Math.max(1, sessionsMain.length);
const activeDaysN = Math.max(1, activeDayKeys.filter(k => transcriptDays.has(k) || A.days[k].minutes > 0).length); // solo días con sesiones o chats guardados
const promptsN = Math.max(1, A.prompts - extraPrompts); // los de history.jsonl no traen cortesía ni comandos
const clamp = x => Math.max(0, Math.min(1, x));
const caseShare = name => (caseMap[name]?.prompts || 0) / caseTotal;
const traits = {
  build: builds / Math.max(1, builds + reads),
  night: share(21, 4),
  early: share(5, 10),
  delegate: clamp((A.subagentsSpawned || 0) / sessionsN / 3),
  marathon: clamp(medianSession / 90),
  polite: clamp(((A.please || 0) + (A.thanks || 0)) / promptsN / 0.25),
  toolsmith: clamp((((T.Skill || 0) + (T.MCP || 0)) / Math.max(1, toolTotal)) / 0.08 + (A.slashPrompts || 0) / promptsN * 2),
  shipper: clamp((A.gitCommits || 0) / activeDaysN / 3),
  research: reads / Math.max(1, builds + reads),
  variety: clamp(projects.length / 25),
  speed: clamp(sessionsN / activeDaysN / 8),
};
const ARCHETYPES = [
  { key: 'architect', name: 'Obra Gruesa', score: traits.build * 0.6 + traits.marathon * 0.4, colors: ['#FF6B35', '#FFD23F'],
    tagline: 'Viniste a construir, y construiste harto.', desc: 'Casi todo tu tiempo con Claude se fue en crear: archivos nuevos, cambios grandes, sistemas completos. Tú haces el plano y Claude pega los ladrillos.' },
  { key: 'owl', name: 'Modo Trasnoche', score: traits.night * 1.6, colors: ['#5B2EFF', '#00E5FF'],
    tagline: 'Tus mejores ideas salen de noche.', desc: 'Buena parte de tus prompts cayó después de las nueve de la noche. Mientras el resto veía tele o dormía, Claude y tú seguían dándole.' },
  { key: 'lark', name: 'Puro Madrugón', score: traits.early * 1.4, colors: ['#FFB703', '#FF5D8F'],
    tagline: 'Primero el café, después Claude.', desc: 'Avanzas más antes de las diez que muchos en todo el día. La mañana es tuya.' },
  { key: 'delegator', name: 'Gerencia General', score: traits.delegate * 1.1, colors: ['#00C2A8', '#B4FF39'],
    tagline: '¿Para qué hacerlo a solas si puedes mandar a un equipo?', desc: 'Repartiste la pega entre subagentes como si el presupuesto para contratar no tuviera límite. Lo tuyo es dirigir.' },
  { key: 'shipper', name: 'Pega Lista', score: traits.shipper, colors: ['#FF3D71', '#FFC93C'],
    tagline: 'Si no está en el commit, no pasó.', desc: 'Tus sesiones terminan en commits. Para ti Claude es parte del equipo, y la pega se entrega.' },
  { key: 'toolsmith', name: 'Caja de Herramientas', score: traits.toolsmith * 0.9, colors: ['#7B2FF7', '#F72585'],
    tagline: 'Armaste las herramientas que arman las cosas.', desc: 'Skills, comandos y conectores mueven tu día a día. Convertiste a Claude en una máquina hecha a tu medida.' },
  { key: 'marathoner', name: 'De Largo', score: traits.marathon * 0.85, colors: ['#0EAD69', '#3BCEAC'],
    tagline: 'No abres una sesión: te instalas.', desc: 'Tus sesiones son largas y profundas. Cuando agarras un problema, no lo sueltas hasta dejarlo listo.' },
  { key: 'speedrunner', name: 'Al Tiro', score: (1 - traits.marathon) * 0.45 + traits.speed * 0.45, colors: ['#FF006E', '#3A86FF'],
    tagline: 'Entras, resuelves y a lo que sigue.', desc: 'Muchas sesiones cortas y al grano. Sabes lo que quieres, lo pides y pasas a otra cosa.' },
  { key: 'wordsmith', name: 'Pura Labia', score: caseShare('Textos y correos') * 1.8, colors: ['#E63946', '#F1FAEE'],
    tagline: 'Tu teclado tiene voz propia.', desc: 'Correos, guiones, publicaciones y textos de todo tipo. Con Claude escribiste más palabras que código.' },
  { key: 'detective', name: 'Ojo de Lince', score: caseShare('Arreglar errores') * 1.8 + traits.research * 0.15, colors: ['#2EC4B6', '#CBF3F0'],
    tagline: 'No se te escapa ni un bug.', desc: 'Pasaste el año buscando qué estaba malo y por qué. Un mensaje de error no te asusta: te dice dónde mirar.' },
  { key: 'explorer', name: 'Pata de Perro', score: traits.variety * 0.6 + traits.research * 0.3, colors: ['#FB8500', '#8ECAE6'],
    tagline: 'Un proyecto nuevo cada vez que pestañeas.', desc: 'Pasaste por más proyectos que mucha gente en toda su carrera. Lo tuyo no es quedarte en un solo lugar.' },
  { key: 'diplomat', name: 'Un Siete', score: traits.polite * 0.8, colors: ['#FF8FAB', '#FFE5EC'],
    tagline: 'Buenos modales, hasta con las máquinas.', desc: 'Dijiste por favor y gracias más que casi cualquiera. Cuando manden las máquinas, estás en la lista de los buenos.' },
];
const persona = ARCHETYPES.reduce((b, a) => (a.score > b.score ? a : b));
const runnerUp = ARCHETYPES.filter(a => a !== persona).reduce((b, a) => (a.score > b.score ? a : b));
const code = [
  traits.build >= 0.3 ? 'C' : 'I',
  (A.subagentsSpawned || 0) / sessionsN >= 0.5 ? 'E' : 'T',
  share(18, 6) >= 0.5 ? 'V' : 'D', // como las jornadas de la U: vespertina o diurna
  medianSession >= 20 ? 'M' : 'R',
].join('');
const codeLegend = {
  C: ['Construye', 'Escribes más de lo que lees.'], I: ['Investiga', 'Lo miras todo antes de meter mano.'],
  E: ['En equipo', 'Repartes la pega entre subagentes.'], T: ['Tú a tú', 'Claude y tú, mano a mano.'],
  D: ['Diurna', 'Tu fuerte es de día.'], V: ['Vespertina', 'Tu fuerte es de las seis en adelante.'],
  M: ['Maratón', 'Sesiones largas y profundas.'], R: ['Rapidita', 'Sesiones cortas y al grano.'],
};

// ---------- name ----------
let name = arg('name', null);
if (!name || name === true) {
  try { name = execSync('git config --global user.name', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split(/\s+/)[0]; } catch {}
  if (!name) { try { name = os.userInfo().username; } catch { name = 'Tú'; } }
  name = String(name);
  name = cap(name === name.toUpperCase() ? name.toLowerCase() : name); // "ANDREA" en git queda como "Andrea"
}

// ---------- assemble ----------
const heat = {};
for (const k of activeDayKeys) heat[k] = A.days[k].prompts || Math.max(1, Math.round((A.days[k].msgs || 0) / 4));
const peakHour = A.hours.indexOf(Math.max(...A.hours));
// Completa la frase "Lo tuyo es ..."
const clockLabel = peakHour >= 21 ? 'la noche' : peakHour < 4 ? 'el trasnoche' : peakHour < 8 ? 'el madrugón' : peakHour < 12 ? 'la mañana' : peakHour < 13 ? 'el mediodía' : peakHour < 15 ? 'la hora de almuerzo' : peakHour < 18 ? 'la tarde' : 'la hora de once';
const firstDay = activeDayKeys[0] || null;
const yearStart = `${YEAR}-01-01`;
// Fiestas Patrias: solo se cuenta si hay actividad esa semana y la siguiente; si no, puede ser historial borrado.
const active = (from, to) => activeDayKeys.some(k => k >= `${YEAR}-09-${from}` && k <= `${YEAR}-09-${to}`);
const dieciocho = active('11', '17') && active('20', '27') ? ['18', '19'].reduce((n, d) => n + (A.days[`${YEAR}-09-${d}`]?.prompts || 0), 0) : null;
const coverageGap = codeFirstDay ? Math.round((new Date(codeFirstDay) - new Date(yearStart)) / 864e5) : 0;

const data = {
  version: 1, year: YEAR, name, generatedAt: new Date().toISOString(),
  coverage: { firstDay, lastDay: activeDayKeys.at(-1) || null, codeFirstDay, partial: coverageGap > 20, fromHistoryDays: extraDays, files: totalFiles, chat: !!chat },
  totals: {
    sessions: sessionsMain.length + (A.extraSessions || 0), prompts: A.prompts || 0, replies: A.assistantTurns || 0,
    activeHours: Math.round(wallMinutes / 60), minutes: Math.round(wallMinutes), claudeHours: Math.round(activeMinutes / 60), activeDays: activeDayKeys.length, longestStreak: longest, streakEnd: longestEnd,
    tokens: tokIn + tokOut + tokCR + tokCW, input: tokIn, output: tokOut, cacheRead: tokCR, cacheWrite: tokCW,
    claudeWords: A.claudeWords || 0, promptWords: A.promptWords || 0, linesWritten: A.linesWritten || 0,
    filesTouched: A.filesTouched || 0, subagents: A.subagentsSpawned || 0, commits: A.gitCommits || 0, pushes: A.gitPushes || 0,
    webSearches: A.webSearches || 0, webFetches: A.webFetches || 0, toolCalls: toolTotal, projects: projects.length,
    versions: Object.keys(A.versions || {}).length, medianSessionMin: medianSession,
    chats: chat?.conversations || 0, codeSessions: sessionsMain.filter(s => s.entry !== 'claude.ai').length,
  },
  chat,
  value: { usd: Math.round(usd), perActiveDay: Math.round(perDay * 100) / 100, topPct, dolar: DOLAR, benchmark: 'Anthropic: unos US$13 por persona por día activo, menos de US$30 para el 90%' },
  models: models.slice(0, 6),
  projects: projects.slice(0, 5).map(p => ({ name: p.name, hours: Math.round(p.minutes / 6) / 10, sessions: p.sessions, prompts: p.prompts })),
  skills: top(shortNames([...Object.entries(A.skills || {}), ...Object.entries(A.slash || {})].reduce((r, [k, n]) => (r[k] = (r[k] || 0) + n, r), {})), 5), slash: top(A.slash, 5), tools: top(A.tools, 8),
  langs, useCases,
  clock: { hours: A.hours, peakHour, peakLabel: `${pad(peakHour)}:00`, label: clockLabel }, weekdays: A.weekdays,
  heat,
  biggestDay: biggest ? { date: biggest, prompts: A.days[biggest].prompts, hours: Math.round((wallByDay[biggest] || 0) / 6) / 10, claudeHours: Math.round(A.days[biggest].minutes / 6) / 10, sessions: A.days[biggest].sessions } : null,
  longestSession: longestSession ? { project: longestSession.project, minutes: longestSession.activeMin, date: dayKey(new Date(longestSession.start)), prompts: longestSession.prompts } : null,
  receipts: {
    absolutelyRight: A.absolutelyRight || 0, greatQuestion: A.greatQuestion || 0, please: A.please || 0, thanks: A.thanks || 0,
    sorry: A.sorry || 0, swears: A.swears || 0, pushback: A.pushback || 0, interrupts: A.interrupts || 0, allCaps: A.allCaps || 0,
    questions: A.questions || 0, wow: A.wow || 0,
  },
  chileno: { prompts: A.chilenoPrompts || 0, share: (A.chilenoPrompts || 0) / Math.max(1, A.ownPrompts || 0), top: top(A.chilenismos, 6) },
  dieciocho,
  firstPrompt: A.firstPrompt ? { date: dayKey(new Date(A.firstPrompt.ts)), text: A.firstPrompt.text, project: A.firstPrompt.project } : null,
  personality: { key: persona.key, name: persona.name, tagline: persona.tagline, desc: persona.desc, colors: persona.colors, runnerUp: runnerUp.name,
    code, legend: code.split('').map(c => ({ letter: c, word: codeLegend[c][0], line: codeLegend[c][1] })),
    traits: [
      { label: 'Construye', value: traits.build }, { label: 'De noche', value: traits.night },
      { label: 'Delega', value: traits.delegate }, { label: 'Aguante', value: traits.marathon },
    ] },
};

// ---------- render ----------
fs.mkdirSync(OUT_DIR, { recursive: true });
const jsonPath = path.join(OUT_DIR, `claude-wrapped-${YEAR}.json`);
fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));
const tpl = fs.readFileSync(path.join(SKILL, 'assets', 'template.html'), 'utf8');
// Con función, para que un "$&" dentro de un prompt no se interprete como patrón de reemplazo.
const html = tpl.replace('/*__WRAPPED_DATA__*/null', () => JSON.stringify(data).replace(/</g, '\\u003c'));
const htmlPath = path.join(OUT_DIR, `claude-wrapped-${YEAR}.html`);
fs.writeFileSync(htmlPath, html);

const t = data.totals;
log('');
log(`Listo: usaste Claude ${t.activeDays} ${t.activeDays === 1 ? 'día' : 'días'} en ${YEAR}. Lo demás está en la página.`); // sin spoilers del quiz ni datos privados: Claude lee este aviso
if (chat) log(`App de Claude: ${num(chat.conversations)} chats, ${num(chat.messages)} mensajes, ${num(chat.artifacts)} artefactos.`);
if (data.coverage.partial) log(`Ojo: tus sesiones de Claude Code parten el ${Number(codeFirstDay.slice(8))} de ${MESES[Number(codeFirstDay.slice(5, 7)) - 1]}, y de ahí salen ${chat ? 'los modelos' : 'las horas, los modelos'} y el valor. Por defecto, las de la terminal se borran a los 30 días; eso se cambia con cleanupPeriodDays.`);
console.log(htmlPath);

if (OPEN) {
  const abrir = { win32: ['cmd', ['/c', 'start', '', htmlPath]], darwin: ['open', ['-g', htmlPath]] }[process.platform] || ['xdg-open', [htmlPath]]; // -g: sin robarte la pantalla
  spawn(...abrir, { detached: true, stdio: 'ignore' }).on('error', () => log('No pude abrir el navegador. Abre tú la página de arriba.')).unref();
}
