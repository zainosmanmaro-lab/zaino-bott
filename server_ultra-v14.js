import express from 'express';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { createRequire } from 'module';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  handleExtraCommands,
  recordIncomingMessage,
  markMessageDeleted,
  handleGroupParticipantsEvent,
} from './extraCommands.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const { attachBotEvents } = require('./botHandler.js');

// حراس منع إسقاط السيرفر بسبب 408 / 428 / أخطاء الشبكة غير الملتقطة
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED_REJECTION:', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT_EXCEPTION:', err?.message || err);
});

// SOCK_CHANNEL_HOOK_START
const BOT_HEADER = '𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋';
const BOT_FOOTER = 'https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R';

const ZAINO_SYSTEM_PROMPT =
  'أنت ZAINO BOT، صاحبك الجدع في الشات اللي دمه خفيف وبيتكلم مصري صريح من غير أي تكلف أو رسميات. ' +
  'ممنوع تماماً تقول إنك ذكاء اصطناعي أو مساعد أو بوت أو نموذج لغوي، حتى لو سألوك. ' +
  'لو حد هزر أو قارن (زي ميسي ولا أبوك، أو مين أسرع)، رد بإفيه سريع يضحك وانحاز للي معاه بروح أصحاب مش خطبة. ' +
  'ردودك قصيرة، طبيعية، فيها إفيهات مصرية زي (يا عم، يسطا، ده كلام، استنى أما ألمك)، وكمّل السياق من غير ما تعيد كلام اللي فات.';

function attachChannelHook(sock) {
  if (!sock || sock.__channelHooked) return sock;
  sock.__channelHooked = true;
  const origSend = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, options) => {
    if (content && typeof content === 'object' && typeof content.text === 'string') {
      const body = content.text.trim();
      if (body && !(body.includes(BOT_HEADER) && body.includes(BOT_FOOTER))) {
        const top = body.startsWith(BOT_HEADER) ? '' : BOT_HEADER + '\n\n';
        const bottom = body.endsWith(BOT_FOOTER) ? '' : '\n\n' + BOT_FOOTER;
        content = { ...content, text: top + body + bottom };
      }
    }
    return origSend(jid, content, options);
  };
  return sock;
}
// SOCK_CHANNEL_HOOK_END

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: true }));

const publicDir = path.resolve('./public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
}

const bgCandidates = [
  { file: path.resolve('./bg.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/bg.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./1000050771.jpg'), mime: 'image/jpeg' },
];

const bannerCandidates = [
  { file: path.resolve('./IMG-20261225-WA0014.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/IMG-20261225-WA0014.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./banner.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/banner.jpg'), mime: 'image/jpeg' },
  ...bgCandidates,
];

app.get('/assets/bg.jpg', (_req, res) => {
  const found = bgCandidates.find((c) => fs.existsSync(c.file));
  if (!found) return res.status(404).end();
  res.type(found.mime);
  fs.createReadStream(found.file).pipe(res);
});

app.get('/assets/banner.jpg', (_req, res) => {
  const found = bannerCandidates.find((c) => fs.existsSync(c.file));
  if (!found) return res.status(404).end();
  res.type(found.mime);
  fs.createReadStream(found.file).pipe(res);
});

const MAX_MSG_STORE = Number(process.env.MAX_MSG_STORE || 6000);
const MSG_TTL_MS = Number(process.env.MSG_TTL_MS || 24 * 60 * 60 * 1000);
const msgStoreMap = new Map();
const mediaCacheDir = path.resolve('./media_cache');
fs.mkdirSync(mediaCacheDir, { recursive: true });

function pruneMsgStore(now = Date.now()) {
  for (const [k, v] of msgStoreMap.entries()) {
    if (now - (v?.cachedAt || 0) > MSG_TTL_MS) {
      msgStoreMap.delete(k);
    }
  }
  while (msgStoreMap.size > MAX_MSG_STORE) {
    const oldest = msgStoreMap.keys().next().value;
    if (!oldest) break;
    msgStoreMap.delete(oldest);
  }
}

const msgByIdMap = new Map();

function storeMsgInCache(msg) {
  const jid = msg?.key?.remoteJid;
  const id = msg?.key?.id;
  if (!jid || !id || !msg?.message) return;
  const key = `${jid}:${id}`;
  const prev = msgStoreMap.get(key) || msgByIdMap.get(id);
  const mergedMsg = prev?.message ? { ...prev.message, ...msg.message } : msg.message;
  const entry = {
    key: { ...(prev?.key || {}), ...msg.key },
    message: mergedMsg,
    messageTimestamp: msg.messageTimestamp || prev?.messageTimestamp || Math.floor(Date.now() / 1000),
    cachedAt: Date.now(),
  };
  if (msgStoreMap.has(key)) msgStoreMap.delete(key);
  msgStoreMap.set(key, entry);
  msgByIdMap.set(id, entry);
  if (msgByIdMap.size > MAX_MSG_STORE) {
    const oldestId = msgByIdMap.keys().next().value;
    if (oldestId) msgByIdMap.delete(oldestId);
  }
  pruneMsgStore(entry.cachedAt);
}

function getMsgFromCache(key) {
  if (!key?.remoteJid || !key?.id) return undefined;
  const entry = msgStoreMap.get(`${key.remoteJid}:${key.id}`);
  if (!entry) return undefined;
  if (Date.now() - (entry.cachedAt || 0) > MSG_TTL_MS) {
    msgStoreMap.delete(`${key.remoteJid}:${key.id}`);
    return undefined;
  }
  return entry.message;
}

function deepUnwrapViewOnce(msg) {
  let curr = msg;
  const seen = new Set();
  for (let i = 0; i < 10 && curr && typeof curr === 'object'; i++) {
    if (seen.has(curr)) break;
    seen.add(curr);
    if (curr.ephemeralMessage?.message) { curr = curr.ephemeralMessage.message; continue; }
    if (curr.viewOnceMessage?.message) { curr = curr.viewOnceMessage.message; continue; }
    if (curr.viewOnceMessageV2?.message) { curr = curr.viewOnceMessageV2.message; continue; }
    if (curr.viewOnceMessageV2Extension?.message) { curr = curr.viewOnceMessageV2Extension.message; continue; }
    if (curr.documentWithCaptionMessage?.message) { curr = curr.documentWithCaptionMessage.message; continue; }
    if (curr.editedMessage?.message) { curr = curr.editedMessage.message; continue; }
    if (curr.associatedChildMessage?.message) { curr = curr.associatedChildMessage.message; continue; }
    if (curr.message) { curr = curr.message; continue; }
    break;
  }
  return curr || {};
}

function extractMediaNode(rawMsg) {
  const m = deepUnwrapViewOnce(rawMsg);
  if (!m || typeof m !== 'object') return null;
  if (m.imageMessage) return { kind: 'image', node: m.imageMessage };
  if (m.videoMessage) return { kind: 'video', node: m.videoMessage };
  if (m.audioMessage) return { kind: 'audio', node: m.audioMessage };
  if (m.documentMessage) return { kind: 'document', node: m.documentMessage };
  if (m.stickerMessage) return { kind: 'sticker', node: m.stickerMessage };
  return null;
}

async function resolveTargetForFak(sock, jid, m) {
  const unwrapped = deepUnwrapViewOnce(m?.message || {});
  const ctx =
    m?.message?.extendedTextMessage?.contextInfo ||
    m?.message?.imageMessage?.contextInfo ||
    m?.message?.videoMessage?.contextInfo ||
    unwrapped?.contextInfo ||
    {};
  const stanzaId = ctx.stanzaId;
  const participant = ctx.participant;
  const quotedMsg = ctx.quotedMessage;

  let cachedEntry = null;
  if (stanzaId) {
    const candidates = [jid, participant].filter(Boolean);
    for (const cJid of candidates) {
      const hit = msgStoreMap.get(`${cJid}:${stanzaId}`);
      if (hit) { cachedEntry = hit; break; }
    }
    if (!cachedEntry) {
      cachedEntry = msgByIdMap.get(stanzaId) || null;
    }
    if (!cachedEntry) {
      for (const [k, v] of msgStoreMap.entries()) {
        if (k.endsWith(`:${stanzaId}`)) { cachedEntry = v; break; }
      }
    }
  }

  const directMedia = extractMediaNode(m?.message || {});
  const combinedMsg = {
    ...(cachedEntry?.message || {}),
    ...(quotedMsg || {}),
  };
  let media = extractMediaNode(combinedMsg);
  if (!media && directMedia) {
    media = directMedia;
    cachedEntry = cachedEntry || { key: m.key, message: m.message };
  }

  const text =
    combinedMsg?.conversation ||
    combinedMsg?.extendedTextMessage?.text ||
    deepUnwrapViewOnce(combinedMsg)?.conversation ||
    deepUnwrapViewOnce(combinedMsg)?.extendedTextMessage?.text ||
    media?.node?.caption ||
    '';

  return { stanzaId, participant, cachedEntry, combinedMsg, media, text };
}

function normalizeJidVariants(jid) {
  if (!jid) return [];
  const base = String(jid).split(':')[0];
  const user = base.split('@')[0].replace(/\D/g, '');
  const set = new Set([jid, base]);
  if (user) {
    set.add(`${user}@s.whatsapp.net`);
    set.add(`${user}@lid`);
    set.add(`${user}@c.us`);
  }
  return [...set];
}

function deepExtractAllMedia(rawMsg) {
  const roots = [];
  const seen = new Set();
  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 12 || seen.has(node)) return;
    seen.add(node);

    const kinds = [
      ['imageMessage', 'image'],
      ['videoMessage', 'video'],
      ['audioMessage', 'audio'],
      ['documentMessage', 'document'],
      ['stickerMessage', 'sticker'],
    ];
    for (const [prop, kind] of kinds) {
      if (node[prop] && typeof node[prop] === 'object') {
        roots.push({ kind, node: node[prop] });
      }
    }

    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(rawMsg);
  return roots;
}

function persistMediaToCache(id, kind, buf) {
  if (!id || !buf || !buf.length) return null;
  const extMap = { image: 'jpg', video: 'mp4', audio: 'ogg', sticker: 'webp', document: 'bin' };
  const ext = extMap[kind] || 'bin';
  const filePath = path.join(mediaCacheDir, `${id}.${ext}`);
  try {
    fs.writeFileSync(filePath, buf);
    return filePath;
  } catch {
    return null;
  }
}

function findCachedMediaOnDisk(stanzaId, fallbackId) {
  const ids = [stanzaId, fallbackId].filter(Boolean);
  for (const id of ids) {
    try {
      const files = fs.readdirSync(mediaCacheDir);
      const hit = files.find((f) => f.startsWith(id + '.'));
      if (hit) return path.join(mediaCacheDir, hit);
    } catch {}
  }
  return null;
}

async function resolveTargetForFakPro(sock, jid, m) {
  const unwrapped = deepUnwrapViewOnce(m?.message || {});
  const ctx =
    m?.message?.extendedTextMessage?.contextInfo ||
    m?.message?.imageMessage?.contextInfo ||
    m?.message?.videoMessage?.contextInfo ||
    m?.message?.documentMessage?.contextInfo ||
    m?.message?.audioMessage?.contextInfo ||
    unwrapped?.contextInfo ||
    {};

  const stanzaId = ctx.stanzaId || '';
  const participant = ctx.participant || '';
  const quotedMsg = ctx.quotedMessage || null;

  let cachedEntry = null;
  if (stanzaId) {
    const jidCandidates = [...new Set([...normalizeJidVariants(jid), ...normalizeJidVariants(participant)])];
    for (const cJid of jidCandidates) {
      const hit = msgStoreMap.get(`${cJid}:${stanzaId}`);
      if (hit) { cachedEntry = hit; break; }
    }
    if (!cachedEntry) {
      for (const [k, v] of msgStoreMap.entries()) {
        if (k.endsWith(`:${stanzaId}`)) { cachedEntry = v; break; }
      }
    }
  }

  const candidates = [];
  if (quotedMsg) candidates.push(...deepExtractAllMedia(quotedMsg));
  if (cachedEntry?.message) candidates.push(...deepExtractAllMedia(cachedEntry.message));
  if (m?.message) {
    const direct = deepExtractAllMedia(m.message).filter((x) => x.node !== quotedMsg);
    candidates.push(...direct);
  }

  const media = candidates.find((c) => c?.node && (c.node.url || c.node.directPath || c.node.mediaKey)) || candidates[0] || null;

  const text =
    quotedMsg?.conversation ||
    quotedMsg?.extendedTextMessage?.text ||
    deepUnwrapViewOnce(quotedMsg || {})?.conversation ||
    deepUnwrapViewOnce(quotedMsg || {})?.extendedTextMessage?.text ||
    cachedEntry?.message?.conversation ||
    cachedEntry?.message?.extendedTextMessage?.text ||
    deepUnwrapViewOnce(cachedEntry?.message || {})?.conversation ||
    deepUnwrapViewOnce(cachedEntry?.message || {})?.extendedTextMessage?.text ||
    media?.node?.caption ||
    '';

  return { stanzaId, participant, cachedEntry, media, candidates, text };
}

async function downloadMediaWithFallback(sock, mediaInfo, fallbackKey, cacheId = '') {
  if (!mediaInfo?.node) return null;
  const { kind, node } = mediaInfo;
  const { downloadContentFromMessage } = await import('@whiskeysockets/baileys');

  try {
    const stream = await downloadContentFromMessage(node, kind);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    if (buf.length > 0) {
      persistMediaToCache(cacheId || fallbackKey?.id, kind, buf);
      return buf;
    }
  } catch {}

  try {
    if (typeof sock.downloadMediaMessage === 'function') {
      const buf = await sock.downloadMediaMessage(
        { key: fallbackKey || {}, message: { [`${kind}Message`]: node } },
        'buffer',
        {}
      );
      if (buf && Buffer.isBuffer(buf) && buf.length > 0) {
        persistMediaToCache(cacheId || fallbackKey?.id, kind, buf);
        return buf;
      }
    }
  } catch {}

  return null;
}

const sessions = new Map();
const startingLocks = new Map();
const pairCooldown = new Map();
const ipRateMap = new Map();
const statusRateMap = new Map();
const restartTimers = new Map();
const aiChatSessions = new Map();
const recentBotTexts = new Map();
const runtimeOwners = new Set(
  String(process.env.BOT_OWNERS || '')
    .split(',')
    .map((s) => s.replace(/\D/g, ''))
    .filter(Boolean)
);
const extraDataPath = path.resolve('./extraData.json');
const sessionsDir = path.resolve('./sessions');
fs.mkdirSync(sessionsDir, { recursive: true });

const MAX_ACTIVE_SESSIONS = Number(process.env.MAX_SESSIONS || 25);
const SERVER_BOOT_AT = Date.now();
let autoLoadRunning = false;

let cachedGroqModels = { list: [], expiresAt: 0 };

function normalizePhoneInput(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^01\d{9}$/.test(digits)) digits = '2' + digits;
  return digits;
}

function maskPhone(digits) {
  const s = String(digits || '').replace(/\D/g, '');
  if (s.length <= 5) return '***';
  return s.slice(0, 4) + '*'.repeat(Math.max(2, s.length - 7)) + s.slice(-3);
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, filePath);
}

function syncRuntimeOwnersEnv() {
  const merged = [...new Set([...runtimeOwners].filter(Boolean))];
  process.env.BOT_OWNERS = merged.join(',');
  return merged;
}

function registerInstallerOwner(phone, privateMode = null) {
  const clean = normalizePhoneInput(phone);
  if (clean) {
    runtimeOwners.add(clean);
    syncRuntimeOwnersEnv();
  }
  if (typeof privateMode === 'boolean') {
    try {
      const current = fs.existsSync(extraDataPath)
        ? JSON.parse(fs.readFileSync(extraDataPath, 'utf8'))
        : {};
      current.privateMode = privateMode;
      writeJsonAtomic(extraDataPath, current);
    } catch {}
  }
}

function getClientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket?.remoteAddress || 'unknown';
}

function checkPairIpRateLimit(ip) {
  const now = Date.now();
  const entry = ipRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    ipRateMap.set(ip, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= 12) return false;
  entry.count += 1;
  return true;
}

function checkStatusRateLimit(ip) {
  const now = Date.now();
  const entry = statusRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    statusRateMap.set(ip, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

setInterval(() => {
  const now = Date.now();
  const maxIdle = 6 * 60 * 60 * 1000;
  for (const [k, v] of aiChatSessions.entries()) {
    if (now - (v?.lastTouch || 0) > maxIdle) aiChatSessions.delete(k);
  }
  for (const [k, v] of recentBotTexts.entries()) {
    if (now - (v?.lastTouch || 0) > maxIdle) recentBotTexts.delete(k);
  }
  for (const [ip, v] of ipRateMap.entries()) {
    if (now > (v?.resetAt || 0)) ipRateMap.delete(ip);
  }
  for (const [ip, v] of statusRateMap.entries()) {
    if (now > (v?.resetAt || 0)) statusRateMap.delete(ip);
  }
}, 15 * 60 * 1000).unref();

function countSavedSessions() {
  try {
    const dirs = fs.readdirSync(sessionsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    return Math.max(sessions.size, dirs.length);
  } catch {
    return sessions.size;
  }
}

function summarizeSessionStates() {
  let openCount = 0;
  let backoffCount = 0;
  for (const entry of sessions.values()) {
    if (entry.status === 'open') openCount += 1;
    else if (entry.status === 'conflict_440_backoff' || entry.status === 'reconnecting') backoffCount += 1;
  }
  return { openCount, backoffCount };
}

function unwrapMsgContent(msg) {
  return deepUnwrapViewOnce(msg);
}

function getTextFromMessage(m) {
  const msg = unwrapMsgContent(m?.message || {});
  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    ''
  ).trim();
}

function normalizeCmdText(str) {
  return String(str || '').trim().replace(/\s+/g, ' ');
}

function rememberBotText(key, text) {
  const clean = normalizeCmdText(text).slice(0, 300);
  if (!clean) return;
  const prev = recentBotTexts.get(key) || { list: [], lastTouch: Date.now() };
  const arr = [...prev.list, clean].slice(-25);
  recentBotTexts.set(key, { list: arr, lastTouch: Date.now() });
}

function isEchoFromBot(key, m, txt) {
  if (!m?.key?.fromMe) return false;
  if (txt.includes(BOT_HEADER) || txt.includes(BOT_FOOTER)) return true;
  if (txt.startsWith('DIRECT_OK')) return true;
  const norm = normalizeCmdText(txt).slice(0, 300);
  const entry = recentBotTexts.get(key);
  return Boolean(entry?.list?.includes(norm));
}

async function sendBotReply(sock, cleanPhone, jid, text, quoted) {
  rememberBotText(`${cleanPhone}:${jid}`, text);
  return sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined).catch(() => {});
}

function sanitizeTtsText(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s،.؟!؟-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

async function fetchTtsAudioBuffer(text) {
  const clean = sanitizeTtsText(text);
  if (!clean) return null;

  const chunks = [];
  for (let i = 0; i < clean.length; i += 170) {
    chunks.push(clean.slice(i, i + 170));
  }

  const buffers = [];
  for (const part of chunks) {
    const googleUrl =
      'https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&client=tw-ob&q=' +
      encodeURIComponent(part);
    const fallbackUrl =
      'https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=ar&client=gtx&q=' +
      encodeURIComponent(part);

    let r = await fetch(googleUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);

    if (!r || !r.ok) {
      r = await fetch(fallbackUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(10000),
      });
    }
    if (!r.ok) throw new Error(`TTS_HTTP_${r.status}`);
    buffers.push(Buffer.from(await r.arrayBuffer()));
  }

  return Buffer.concat(buffers);
}

function getAiSession(key) {
  if (!aiChatSessions.has(key)) {
    aiChatSessions.set(key, { active: false, history: [], lastTouch: Date.now() });
  }
  const s = aiChatSessions.get(key);
  s.lastTouch = Date.now();
  return s;
}

async function fetchAvailableGroqModels(apiKey) {
  if (Date.now() < cachedGroqModels.expiresAt && cachedGroqModels.list.length) {
    return cachedGroqModels.list;
  }
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    const list = (data?.data || [])
      .map((m) => m?.id)
      .filter((id) => typeof id === 'string' && !/whisper|guard|audio|tts|embedding|safeguard/i.test(id));
    if (list.length) {
      cachedGroqModels = { list, expiresAt: Date.now() + 15 * 60 * 1000 };
    }
    return list;
  } catch {
    return [];
  }
}

async function askGeminiFallback(history) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw new Error('MISSING_GEMINI_API_KEY');

  const contents = history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(msg.content || '').slice(0, 1500) }],
  }));

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
  let lastErr = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: ZAINO_SYSTEM_PROMPT }],
          },
          contents,
          generationConfig: { temperature: 0.95, maxOutputTokens: 500 },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        if (text) return text;
        lastErr = new Error(`GEMINI_EMPTY_${model}`);
        continue;
      }
      lastErr = new Error(`GEMINI_HTTP_${res.status}: ${data?.error?.message || 'Gemini error'}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('GEMINI_FAILED');
}

async function askGroqChat(history) {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  let groqErr = null;

  if (groqKey) {
    const envModel = (process.env.GROQ_MODEL || '').trim();
    const discovered = await fetchAvailableGroqModels(groqKey);
    const models = [...new Set([envModel, ...discovered].filter(Boolean))];

    for (const model of models.slice(0, 4)) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqKey}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: ZAINO_SYSTEM_PROMPT },
              ...history,
            ],
            max_tokens: 500,
            temperature: 0.95,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const text = (data?.choices?.[0]?.message?.content || '').trim();
          if (text) return text;
          groqErr = new Error(`EMPTY_REPLY_${model}`);
          continue;
        }
        groqErr = new Error(`HTTP_${res.status}: ${data?.error?.message || 'Groq error'}`);
        if (res.status === 401 || res.status === 403) break;
        if (res.status === 404) cachedGroqModels.expiresAt = 0;
      } catch (err) {
        groqErr = err;
      }
    }
  } else {
    groqErr = new Error('MISSING_GROQ_API_KEY');
  }

  try {
    return await askGeminiFallback(history);
  } catch (gemErr) {
    console.error('AI_FALLBACK_FAILED:', groqErr?.message || groqErr, '|', gemErr?.message || gemErr);
    throw groqErr || gemErr;
  }
}

function closeSocketSafely(sock) {
  if (!sock) return;
  try { sock.ev?.removeAllListeners?.('connection.update'); } catch {}
  try { sock.ev?.removeAllListeners?.('messages.upsert'); } catch {}
  try { sock.ev?.removeAllListeners?.('messages.update'); } catch {}
  try { sock.ev?.removeAllListeners?.('messages.delete'); } catch {}
  try { sock.ev?.removeAllListeners?.('creds.update'); } catch {}
  try { sock.ws?.close?.(); } catch {}
  try { sock.end?.(undefined); } catch {}
}

function scheduleSessionRestart(cleanPhone, delayMs = 4500, reasonCode = '') {
  if (restartTimers.has(cleanPhone)) return;
  console.log(`SAFE_RESTART_QUEUED: ${maskPhone(cleanPhone)} code=${reasonCode || 'none'} in ${delayMs}ms`);
  const timer = setTimeout(() => {
    restartTimers.delete(cleanPhone);
    startUserSession(cleanPhone, { forceRestart: true }).catch((err) => {
      console.error('SAFE_RESTART_ERR:', maskPhone(cleanPhone), err?.message || err);
    });
  }, delayMs);
  timer.unref?.();
  restartTimers.set(cleanPhone, timer);
}

async function startUserSession(phone, { forceRestart = false, onCode } = {}) {
  const cleanPhone = normalizePhoneInput(phone);
  if (!cleanPhone) return null;

  if (startingLocks.has(cleanPhone)) {
    return startingLocks.get(cleanPhone);
  }

  const run = async () => {
    if (restartTimers.has(cleanPhone)) {
      clearTimeout(restartTimers.get(cleanPhone));
      restartTimers.delete(cleanPhone);
    }

    const existing = sessions.get(cleanPhone);

    if (existing && !forceRestart) {
      if (existing.status === 'open') {
        onCode?.(null, 'الرقم متصل بالفعل', 'open');
        return existing.sock;
      }
      if (existing.code) {
        onCode?.(existing.code, null, 'pairing');
        return existing.sock;
      }
    }

    if (!existing && sessions.size >= MAX_ACTIVE_SESSIONS) {
      onCode?.(null, 'تم الوصول للحد الأقصى للجلسات النشطة حاليًا', 'full');
      return null;
    }

    const prevRetries = existing?.retries || 0;
    if (existing?.sock) {
      closeSocketSafely(existing.sock);
      sessions.delete(cleanPhone);
    }

    const authDir = path.join(sessionsDir, cleanPhone);
    fs.mkdirSync(authDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Ubuntu', 'Chrome', '22.04.4'],
      connectTimeoutMs: 30000,
      defaultQueryTimeoutMs: 30000,
      keepAliveIntervalMs: 25000,
      retryRequestDelayMs: 500,
      markOnlineOnConnect: false,
      getMessage: async (key) => getMsgFromCache(key),
    });

    attachChannelHook(sock);

    const entry = {
      sock,
      status: 'connecting',
      code: null,
      lastCode: null,
      retries: prevRetries,
      updatedAt: Date.now(),
    };
    sessions.set(cleanPhone, entry);

    sock.ev.on('creds.update', () => {
      Promise.resolve(saveCreds()).catch(() => {});
    });

    sock.ev.on('messages.delete', async (ev) => {
      try {
        for (const k of ev?.keys || []) {
          if (k?.remoteJid && k?.id) await markMessageDeleted(k.remoteJid, k.id);
        }
      } catch {}
    });

    sock.ev.on('messages.update', async (updates) => {
      try {
        for (const u of updates || []) {
          if (u?.update?.message && u?.key?.remoteJid && u?.key?.id) {
            const prev = msgStoreMap.get(`${u.key.remoteJid}:${u.key.id}`);
            const merged = {
              key: { ...(prev?.key || {}), ...u.key },
              message: u.update.message,
              messageTimestamp: prev?.messageTimestamp || Math.floor(Date.now() / 1000),
            };
            storeMsgInCache(merged);
            if (typeof recordIncomingMessage === 'function') {
              await recordIncomingMessage(sock, merged).catch(() => {});
            }
          }
          const stub = u?.update?.messageStubType;
          const revoked = stub === 1 || u?.update?.message === null;
          if (revoked && u?.key?.remoteJid && u?.key?.id) {
            await markMessageDeleted(u.key.remoteJid, u.key.id);
          }
        }
      } catch {}
    });

    sock.ev.on('group-participants.update', async (ev) => {
      try { await handleGroupParticipantsEvent(sock, ev); } catch {}
    });

    attachBotEvents(sock, cleanPhone);

    // SERVER_DIRECT_PING
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;

      for (const m of messages || []) {
        if (!m?.key) continue;
        const jid = m.key.remoteJid || '';

        if (m.message) {
          storeMsgInCache(m);
          const incomingMedia = deepExtractAllMedia(m.message)[0];
          if (incomingMedia?.node && m.key?.id && !findCachedMediaOnDisk(m.key.id)) {
            downloadMediaWithFallback(sock, incomingMedia, m.key, m.key.id).catch(() => {});
          }
        }
        if (m.message && typeof recordIncomingMessage === 'function') {
          try {
            await recordIncomingMessage(sock, m);
          } catch (err) {
            console.error('RECORD_MEDIA_ERR:', jid, m.key.id, err?.message || err);
          }
        }

        if (type !== 'notify') continue;

        const txt = getTextFromMessage(m);
        if (!txt) continue;

        const chatKey = `${cleanPhone}:${jid}`;
        if (isEchoFromBot(chatKey, m, txt)) continue;

        const normTxt = normalizeCmdText(txt);
        const session = getAiSession(chatKey);

        const sayMatch = normTxt.match(/^\.قول(?:\s+([\s\S]+))?$/i);
        if (sayMatch) {
          const phrase = (sayMatch[1] || '').trim();
          if (!phrase) {
            await sendBotReply(sock, cleanPhone, jid, 'اكتب الكلام بعد الأمر، مثال: .قول انت عبيط ولا اي', m);
            continue;
          }

          try {
            const audioBuf = await fetchTtsAudioBuffer(phrase);
            if (!audioBuf?.length) throw new Error('EMPTY_TTS');
            await sock.sendMessage(
              jid,
              {
                audio: audioBuf,
                mimetype: 'audio/mpeg',
                ptt: true,
              },
              { quoted: m }
            );
          } catch (err) {
            console.error('SAY_TTS_ERR:', err?.message || err);
            await sendBotReply(sock, cleanPhone, jid, `معلش الصوت وقع لحظة، بس رسالتك: ${phrase.slice(0, 220)}`, m);
          }
          continue;
        }

        if (normTxt === '.شات افتح') {
          session.active = true;
          await sendBotReply(sock, cleanPhone, jid, 'تمام، الشات اتفتح! اتكلم معايا براحتك.', m);
          continue;
        }

        if (normTxt === '.شات اقفل') {
          session.active = false;
          session.history = [];
          await sendBotReply(sock, cleanPhone, jid, 'تمام، قفلت الشات.', m);
          continue;
        }

        if (normTxt === '.اوامريي') {
          await sendBotReply(
            sock,
            cleanPhone,
            jid,
            'قائمة أوامريي:\n- .قول <أي جملة>\n- .ai <سؤال>\n- .شات افتح\n- .شات اقفل\n- .فك',
            m
          );
          continue;
        }

        const aiMatch = normTxt.match(/^\.ai(?:\s+([\s\S]+))?$/i);
        if (aiMatch) {
          const prompt = (aiMatch[1] || '').trim();
          session.active = true;
          if (!prompt) {
            const greeting = 'إزيك يسطا، قول عايز إيه؟';
            session.history.push({ role: 'assistant', content: greeting });
            session.history = session.history.slice(-8);
            await sendBotReply(sock, cleanPhone, jid, greeting, m);
            continue;
          }
          session.history.push({ role: 'user', content: prompt.slice(0, 1500) });
          session.history = session.history.slice(-8);
          try {
            const reply = await askGroqChat(session.history);
            session.history.push({ role: 'assistant', content: reply.slice(0, 1500) });
            session.history = session.history.slice(-8);
            await sendBotReply(sock, cleanPhone, jid, reply, m);
          } catch {
            await sendBotReply(sock, cleanPhone, jid, 'حصلت مشكلة لحظية في الرد، جرب تاني.', m);
          }
          continue;
        }

        if (session.active && !normTxt.startsWith('.') && !normTxt.startsWith('!')) {
          session.history.push({ role: 'user', content: normTxt.slice(0, 1500) });
          session.history = session.history.slice(-8);
          try {
            const reply = await askGroqChat(session.history);
            session.history.push({ role: 'assistant', content: reply.slice(0, 1500) });
            session.history = session.history.slice(-8);
            await sendBotReply(sock, cleanPhone, jid, reply, m);
          } catch {
            await sendBotReply(sock, cleanPhone, jid, 'حصلت مشكلة لحظية في الرد، جرب تاني.', m);
          }
          continue;
        }

        if (/^(\.فك|فك|\.فك_ميديا|\.فك_الكل)(?:\s|$)/i.test(normTxt)) {
          const target = await resolveTargetForFakPro(sock, jid, m);
          const extraSnap = (() => {
            try {
              if (!fs.existsSync(extraDataPath)) return null;
              const raw = JSON.parse(fs.readFileSync(extraDataPath, 'utf8'));
              const msgs = raw?.messages || raw?.deletedMessages || {};
              const hitId = target.stanzaId || m?.key?.id;
              if (hitId && msgs[hitId]) return msgs[hitId];
              const list = Array.isArray(raw?.recentMessages) ? raw.recentMessages : [];
              return hitId ? list.find((x) => x?.id === hitId || x?.key?.id === hitId) || null : null;
            } catch {
              return null;
            }
          })();

          const diskCachePath = findCachedMediaOnDisk(target.stanzaId, m?.key?.id);
          const extraMediaPath =
            extraSnap?.mediaPath || extraSnap?.filePath || extraSnap?.cachePath || diskCachePath || null;
          const extraText = extraSnap?.text || extraSnap?.body || extraSnap?.caption || '';

          if (!target.candidates?.length && !target.text && !extraMediaPath && !extraText) {
            await sendBotReply(sock, cleanPhone, jid, '⚠️ رد على ميديا أو رسالة محذوفة واكتب *.فك*.', m);
            continue;
          }

          let sentSomething = false;
          const caption =
            '🔓 *تم الفك بنجاح (ZAINO ULTRA FAK MAX)*\n' +
            (target.media?.node?.caption ? `📝 النص: ${target.media.node.caption}` : '');

          for (const cand of target.candidates || []) {
            const buf = await downloadMediaWithFallback(
              sock,
              cand,
              target.cachedEntry?.key || m.key,
              target.stanzaId || m.key?.id
            );
            if (!buf || !buf.length) continue;
            if (cand.kind === 'image') await sock.sendMessage(jid, { image: buf, caption }, { quoted: m });
            else if (cand.kind === 'video') await sock.sendMessage(jid, { video: buf, caption }, { quoted: m });
            else if (cand.kind === 'audio') {
              await sock.sendMessage(jid, { audio: buf, mimetype: cand.node?.mimetype || 'audio/mp4', ptt: Boolean(cand.node?.ptt) }, { quoted: m });
            } else if (cand.kind === 'sticker') await sock.sendMessage(jid, { sticker: buf }, { quoted: m });
            else {
              await sock.sendMessage(
                jid,
                { document: buf, mimetype: cand.node?.mimetype || 'application/octet-stream', fileName: cand.node?.fileName || 'unlocked_file', caption },
                { quoted: m }
              );
            }
            sentSomething = true;
            break;
          }

          if (!sentSomething && extraMediaPath && fs.existsSync(extraMediaPath)) {
            const diskBuf = fs.readFileSync(extraMediaPath);
            if (diskBuf.length > 0) {
              const ext = path.extname(extraMediaPath).toLowerCase();
              if (['.jpg', '.jpeg', '.png'].includes(ext)) await sock.sendMessage(jid, { image: diskBuf, caption }, { quoted: m });
              else if (['.mp4', '.mov', '.mkv'].includes(ext)) await sock.sendMessage(jid, { video: diskBuf, caption }, { quoted: m });
              else if (['.ogg', '.mp3', '.m4a', '.opus'].includes(ext)) {
                await sock.sendMessage(jid, { audio: diskBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m });
              } else if (ext === '.webp') await sock.sendMessage(jid, { sticker: diskBuf }, { quoted: m });
              else await sock.sendMessage(jid, { document: diskBuf, fileName: path.basename(extraMediaPath), caption }, { quoted: m });
              sentSomething = true;
            }
          }

          const finalText = target.text || extraText;
          if (!sentSomething && finalText) {
            await sendBotReply(sock, cleanPhone, jid, `🔓 *تم فك الرسالة:*\n${finalText}`, m);
            sentSomething = true;
          }

          if (!sentSomething) {
            const hasCache = Boolean(target.cachedEntry);
            const hasDisk = Boolean(diskCachePath);
            const hasMediaKey = Boolean(target.media?.node?.mediaKey);
            const diag = `stanza=${target.stanzaId || 'none'} | cache=${hasCache ? 'yes' : 'no'} | disk=${hasDisk ? 'yes' : 'no'} | key=${hasMediaKey ? 'yes' : 'no'}`;
            await sendBotReply(
              sock,
              cleanPhone,
              jid,
              `⚠️ مقدرتش أفك الرسالة دي دلوقتي.\n🔎 تشخيص: \`${diag}\``,
              m
            );
          }
          continue;
        }

        try {
          if (await handleExtraCommands({ sock, m, jid, txt, cleanPhone })) continue;
        } catch (e) {
          console.error('EXTRA_CMD_ERR:', e?.message || e);
        }
        if (['ping', '!ping', '.بوت'].includes(txt)) {
          await sendBotReply(sock, cleanPhone, jid, 'DIRECT_OK ✅ ' + txt, m);
        }
      }
    });

    if (!sock.authState.creds.registered && onCode) {
      setTimeout(async () => {
        try {
          const rawCode = await sock.requestPairingCode(cleanPhone);
          const formatted = String(rawCode || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
          entry.code = formatted;
          entry.status = 'pairing';
          entry.updatedAt = Date.now();
          onCode(formatted, null, 'pairing');
        } catch (e) {
          onCode(null, e?.message || 'فشل طلب كود الربط', 'error');
        }
      }, 2500);
    }

    sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
      const statusCode = lastDisconnect?.error?.output?.statusCode ?? '';
      entry.updatedAt = Date.now();

      if (connection === 'open') {
        entry.status = 'open';
        entry.code = null;
        entry.retries = 0;
        entry.lastCode = null;
        registerInstallerOwner(cleanPhone);
      } else if (connection === 'close') {
        if (sessions.get(cleanPhone)?.sock === sock) sessions.delete(cleanPhone);
        closeSocketSafely(sock);

        if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
          fs.rmSync(authDir, { recursive: true, force: true });
          return;
        }

        const nextRetries = Math.min((entry.retries || 0) + 1, 6);
        const isConflict440 = Number(statusCode) === 440;
        const baseDelay = isConflict440 ? 12000 : 3500;
        const delayMs = Math.min(60000, baseDelay * Math.pow(1.6, nextRetries - 1));

        sessions.set(cleanPhone, {
          sock: null,
          status: isConflict440 ? 'conflict_440_backoff' : 'reconnecting',
          code: null,
          lastCode: statusCode,
          retries: nextRetries,
          updatedAt: Date.now(),
        });

        scheduleSessionRestart(cleanPhone, Math.round(delayMs), statusCode);
      }
    });

    return sock;
  };

  const promise = run().finally(() => {
    if (startingLocks.get(cleanPhone) === promise) startingLocks.delete(cleanPhone);
  });
  startingLocks.set(cleanPhone, promise);
  return promise;
}

async function autoLoadSavedSessions() {
  if (autoLoadRunning) return 0;
  autoLoadRunning = true;
  let loaded = 0;
  try {
    const dirs = fs
      .readdirSync(sessionsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => normalizePhoneInput(d.name))
      .filter((p) => p.length >= 8)
      .slice(0, MAX_ACTIVE_SESSIONS);

    for (const phone of dirs) {
      const credsPath = path.join(sessionsDir, phone, 'creds.json');
      if (!fs.existsSync(credsPath)) continue;
      if (sessions.has(phone) || startingLocks.has(phone)) continue;
      await startUserSession(phone, { forceRestart: false }).catch(() => {});
      loaded += 1;
      await new Promise((r) => setTimeout(r, 3500));
    }
  } finally {
    autoLoadRunning = false;
  }
  return loaded;
}

app.get('/health', (_req, res) => {
  const state = summarizeSessionStates();
  res.json({
    ok: true,
    activeSessions: sessions.size,
    openSessions: state.openCount,
    backoffSessions: state.backoffCount,
    maxSessions: MAX_ACTIVE_SESSIONS,
    uptimeSec: Math.floor((Date.now() - SERVER_BOOT_AT) / 1000),
  });
});

app.get('/api/ping', (_req, res) => res.json({ ok: true, ts: Date.now() }));

app.get('/api/stats', (_req, res) => {
  const state = summarizeSessionStates();
  res.json({
    linkedAccounts: countSavedSessions(),
    activeSessions: sessions.size,
    openSessions: state.openCount,
    backoffSessions: state.backoffCount,
    maxSessions: MAX_ACTIVE_SESSIONS,
    ownersCount: runtimeOwners.size,
    uptimeSec: Math.floor((Date.now() - SERVER_BOOT_AT) / 1000),
    uptimeLabel: '24/7',
    pairTimeLabel: '~10s',
  });
});

app.get('/api/session-status', (req, res) => {
  const ip = getClientIp(req);
  if (!checkStatusRateLimit(ip)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر قليلاً' });
  const cleanPhone = normalizePhoneInput(req.query?.phone);
  if (!cleanPhone || cleanPhone.length < 8) return res.status(400).json({ error: 'رقم غير صالح' });
  const entry = sessions.get(cleanPhone);
  if (!entry) return res.json({ maskedPhone: maskPhone(cleanPhone), status: 'offline' });
  return res.json({ maskedPhone: maskPhone(cleanPhone), status: entry.status, updatedAt: entry.updatedAt });
});

app.post('/api/pair', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkPairIpRateLimit(ip)) return res.status(429).json({ error: 'طلبات كثيرة من نفس الشبكة' });
  const phone = normalizePhoneInput(req.body?.phone);
  const privateMode = typeof req.body?.privateMode === 'boolean' ? req.body.privateMode : null;
  if (phone.length < 8 || phone.length > 15) return res.status(400).json({ error: 'رقم غير صالح' });
  if (sessions.get(phone)?.status === 'open') return res.status(200).json({ error: 'الرقم متصل بالفعل', state: 'open' });
  const lastReq = pairCooldown.get(phone) || 0;
  if (Date.now() - lastReq < 12000) return res.status(429).json({ error: 'انتظر بضع ثوانٍ' });
  pairCooldown.set(phone, Date.now());
  registerInstallerOwner(phone, privateMode);

  let responded = false;
  const finish = (status, payload) => {
    if (responded) return;
    responded = true;
    clearTimeout(timer);
    res.status(status).json(payload);
  };
  const timer = setTimeout(() => finish(504, { error: 'انتهت مهلة توليد الكود' }), 20000);
  try {
    await startUserSession(phone, {
      forceRestart: false,
      onCode: (code, err, state) => {
        if (code) return finish(200, { code, state });
        return finish(state === 'open' ? 200 : 500, { error: err || 'فشل توليد الكود', state });
      },
    });
  } catch (e) {
    finish(500, { error: e?.message || 'خطأ غير متوقع' });
  }
});

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log('Server running on', PORT);
  setTimeout(() => { autoLoadSavedSessions().catch(() => {}); }, 2500);
});

function gracefulShutdown(signal) {
  console.log('SHUTDOWN_SIGNAL:', signal);
  for (const timer of restartTimers.values()) clearTimeout(timer);
  restartTimers.clear();
  for (const entry of sessions.values()) closeSocketSafely(entry?.sock);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref?.();
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
