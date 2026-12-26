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

function storeMsgInCache(msg) {
  const jid = msg?.key?.remoteJid;
  const id = msg?.key?.id;
  if (!jid || !id || !msg?.message) return;
  const key = `${jid}:${id}`;
  const prev = msgStoreMap.get(key);
  const mergedMsg = prev?.message ? { ...prev.message, ...msg.message } : msg.message;
  const entry = {
    key: { ...(prev?.key || {}), ...msg.key },
    message: mergedMsg,
    messageTimestamp: msg.messageTimestamp || prev?.messageTimestamp || Math.floor(Date.now() / 1000),
    cachedAt: Date.now(),
  };
  if (msgStoreMap.has(key)) msgStoreMap.delete(key);
  msgStoreMap.set(key, entry);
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

async function downloadMediaWithFallback(sock, mediaInfo, fallbackKey) {
  if (!mediaInfo?.node) return null;
  const { kind, node } = mediaInfo;
  const { downloadContentFromMessage } = await import('@whiskeysockets/baileys');

  // 1) Direct Baileys stream decrypt
  try {
    const stream = await downloadContentFromMessage(node, kind);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    if (buf.length > 0) return buf;
  } catch {}

  // 2) sock.downloadMediaMessage fallback
  try {
    if (typeof sock.downloadMediaMessage === 'function') {
      const buf = await sock.downloadMediaMessage(
        { key: fallbackKey || {}, message: { [`${kind}Message`]: node } },
        'buffer',
        {}
      );
      if (buf && Buffer.isBuffer(buf) && buf.length > 0) return buf;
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

        // 1) تسجيل كل رسالة واردة (صور / فيديو / View Once / نصوص) قبل أي فلترة!
        if (m.message) {
          storeMsgInCache(m);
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
          await sendBotReply(
            sock,
            cleanPhone,
            jid,
            'تمام، الشات اتفتح! اتكلم معايا براحتك من غير ما تكتب .ai، ولما تخلص اكتب: .شات اقفل',
            m
          );
          continue;
        }

        if (normTxt === '.شات اقفل') {
          session.active = false;
          session.history = [];
          await sendBotReply(sock, cleanPhone, jid, 'تمام، قفلت الشات. اكتب .ai أو .شات افتح وقت ما تحب.', m);
          continue;
        }

        if (normTxt === '.اوامريي') {
          await sendBotReply(
            sock,
            cleanPhone,
            jid,
            'قائمة أوامريي:\n' +
              '- .قول <أي جملة> (فويس)\n' +
              '- .ai <سؤال أو بدون>\n' +
              '- .شات افتح\n' +
              '- .شات اقفل\n' +
              '- .اوامر / اوامر\n' +
              '- .بوت / ping\n' +
              '- معلومات',
            m
          );
          continue;
        }

        const aiMatch = normTxt.match(/^\.ai(?:\s+([\s\S]+))?$/i);
        if (aiMatch) {
          const prompt = (aiMatch[1] || '').trim();
          session.active = true;

          if (!prompt) {
            const greeting = 'إزيك يسطا، قول عايز إيه بدل ما نضيع وقت؟ إحنا في شات مفتوح (ولما تفصل اكتب .شات اقفل).';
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
          } catch (err) {
            const msg = err?.message || String(err);
            console.error('GROQ_AI_ERROR:', msg);
            const userMsg =
              msg === 'MISSING_GROQ_API_KEY'
                ? 'مفتاح GROQ_API_KEY مش متظبط في Railway.'
                : 'حصلت مشكلة لحظية في الرد، جرب تاني.';
            await sendBotReply(sock, cleanPhone, jid, userMsg, m);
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
          } catch (err) {
            const msg = err?.message || String(err);
            console.error('GROQ_AI_ERROR:', msg);
            await sendBotReply(sock, cleanPhone, jid, 'حصلت مشكلة لحظية في الرد، جرب تاني.', m);
          }
          continue;
        }

        if (txt === 'اوامر' || txt === '.اوامر') {
          await sendBotReply(sock, cleanPhone, jid, 'الأوامر التجريبية شغالة:\n- .قول <نص>\n- ping\n- اوامر\n- معلومات', m);
          continue;
        }
        if (txt === 'معلومات') {
          await sendBotReply(sock, cleanPhone, jid, 'البوت شغال بأمان على حسابك ✅', m);
          continue;
        }
        if (/^(\.فك|فك|\.فك_ميديا|\.فك_الكل)(?:\s|$)/i.test(normTxt)) {
          const target = await resolveTargetForFak(sock, jid, m);
          if (!target.media && !target.text) {
            await sendBotReply(
              sock,
              cleanPhone,
              jid,
              '⚠️ رد (Reply) على صورة/فيديو/صوت/رسالة View Once أو محذوفة واكتب *.فك* عشان أفكها فوريًا.',
              m
            );
            continue;
          }

          let sentSomething = false;
          if (target.media) {
            const buf = await downloadMediaWithFallback(sock, target.media, target.cachedEntry?.key);
            if (buf && buf.length > 0) {
              const caption =
                '🔓 *تم الفك بنجاح (ZAINO ULTRA FAK)*\n' +
                (target.media.node?.caption ? `📝 النص: ${target.media.node.caption}` : '');
              if (target.media.kind === 'image') {
                await sock.sendMessage(jid, { image: buf, caption }, { quoted: m });
                sentSomething = true;
              } else if (target.media.kind === 'video') {
                await sock.sendMessage(jid, { video: buf, caption }, { quoted: m });
                sentSomething = true;
              } else if (target.media.kind === 'audio') {
                await sock.sendMessage(
                  jid,
                  { audio: buf, mimetype: target.media.node?.mimetype || 'audio/mp4', ptt: Boolean(target.media.node?.ptt) },
                  { quoted: m }
                );
                sentSomething = true;
              } else if (target.media.kind === 'sticker') {
                await sock.sendMessage(jid, { sticker: buf }, { quoted: m });
                sentSomething = true;
              } else {
                await sock.sendMessage(
                  jid,
                  {
                    document: buf,
                    mimetype: target.media.node?.mimetype || 'application/octet-stream',
                    fileName: target.media.node?.fileName || 'unlocked_file',
                    caption,
                  },
                  { quoted: m }
                );
                sentSomething = true;
              }
            }
          }

          if (!sentSomething && target.text) {
            await sendBotReply(
              sock,
              cleanPhone,
              jid,
              `🔓 *تم فك الرسالة:*\n${target.text}`,
              m
            );
            sentSomething = true;
          }

          if (!sentSomething) {
            await sendBotReply(
              sock,
              cleanPhone,
              jid,
              '⚠️ الرسالة دي وصلت من واتساب بدون مفاتيح تشفير كاملة في الكاش أو اتبعتت قبل تشغيل السيرفر؛ جرب ترد على رسالة اتسجلت بعد الاتصال أو ابعت الميديا مع *.فك* مباشرة.',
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
      console.log('CONN_UPDATE:', maskPhone(cleanPhone), connection, statusCode);
      entry.updatedAt = Date.now();

      if (connection === 'open') {
        entry.status = 'open';
        entry.code = null;
        entry.retries = 0;
        entry.lastCode = null;
        registerInstallerOwner(cleanPhone);
      } else if (connection === 'close') {
        if (sessions.get(cleanPhone)?.sock === sock) {
          sessions.delete(cleanPhone);
        }
        closeSocketSafely(sock);

        if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
          console.warn('SESSION_LOGGED_OUT:', maskPhone(cleanPhone));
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
    if (startingLocks.get(cleanPhone) === promise) {
      startingLocks.delete(cleanPhone);
    }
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

      console.log('AUTO_LOAD_SESSION:', maskPhone(phone));
      await startUserSession(phone, { forceRestart: false }).catch((err) => {
        console.error('AUTO_LOAD_ERR:', maskPhone(phone), err?.message || err);
      });
      loaded += 1;
      await new Promise((r) => setTimeout(r, 3500));
    }
  } catch (e) {
    console.error('AUTO_LOAD_SCAN_ERR:', e?.message || e);
  } finally {
    autoLoadRunning = false;
  }
  return loaded;
}

setInterval(() => {
  const now = Date.now();
  for (const [phone, entry] of sessions.entries()) {
    if (entry.status === 'connecting' && now - (entry.updatedAt || 0) > 90 * 1000) {
      console.warn('STALE_CONNECTING_RECOVERY:', maskPhone(phone));
      scheduleSessionRestart(phone, 2000, 'STALE_CONNECTING');
    }
  }
}, 45 * 1000).unref();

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

app.get('/api/ping', (_req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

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
  if (!checkStatusRateLimit(ip)) {
    return res.status(429).json({ error: 'محاولات كثيرة، انتظر قليلاً' });
  }
  const cleanPhone = normalizePhoneInput(req.query?.phone);
  if (!cleanPhone || cleanPhone.length < 8) {
    return res.status(400).json({ error: 'رقم غير صالح' });
  }
  const entry = sessions.get(cleanPhone);
  if (!entry) {
    return res.json({ maskedPhone: maskPhone(cleanPhone), status: 'offline' });
  }
  return res.json({
    maskedPhone: maskPhone(cleanPhone),
    status: entry.status,
    updatedAt: entry.updatedAt,
  });
});

app.post('/api/session/action', (_req, res) => {
  return res.status(403).json({ error: 'تم تعطيل إجراءات التحكم بالجلسات لحماية الحسابات' });
});

app.get('/api/media/search', async (req, res) => {
  const q = String(req.query?.q || '').trim();
  if (!q) return res.status(400).json({ error: 'اكتب اسم الأغنية أو الفنان' });
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&limit=6`;
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
    const data = await r.json().catch(() => ({}));
    const items = (data?.results || []).map((it) => ({
      title: it.trackName || 'بدون عنوان',
      artist: it.artistName || '',
      artwork: (it.artworkUrl100 || '').replace('100x100', '300x300'),
      previewUrl: it.previewUrl || '',
      trackViewUrl: it.trackViewUrl || '',
    }));
    res.json({ items });
  } catch {
    res.status(502).json({ error: 'تعذر البحث حالياً' });
  }
});

app.post('/api/media/download', async (req, res) => {
  const rawUrl = String(req.body?.url || '').trim();
  const format = req.body?.format === 'mp4' ? 'mp4' : 'mp3';
  if (!/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ error: 'حط لينك صحيح يبدأ بـ http أو https' });
  }
  try {
    const args =
      format === 'mp3'
        ? ['-x', '--audio-format', 'mp3', '--no-playlist', '--dump-single-json', rawUrl]
        : ['-f', 'best[ext=mp4]/best', '--no-playlist', '--dump-single-json', rawUrl];
    const { stdout } = await execFileAsync('yt-dlp', args, { timeout: 25000 });
    const info = JSON.parse(stdout || '{}');
    const directUrl = info.url || info.webpage_url || '';
    if (!directUrl) return res.status(502).json({ error: 'لم يتم استخراج رابط التحميل' });
    res.json({
      title: info.title || 'Media',
      format,
      downloadUrl: directUrl,
    });
  } catch {
    res.status(501).json({
      error: 'أداة yt-dlp غير مفعّلة على السيرفر حالياً؛ جرّب البحث بالاسم للمعاينة أو استخدم رابط مباشر.',
    });
  }
});

app.get('/', (_req, res) => {
  const initialLinked = countSavedSessions();
  res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 — CRIMSON VOID LED</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root{
      --bg:#000000;
      --surface:#06020d;
      --glass:rgba(216, 180, 254, 0.16);
      --glass-strong:rgba(255, 255, 255, 0.08);
      --v-core:#24043b;
      --v-dark:#10011c;
      --v-neon:#7e22ce;
      --v-glow:#a855f7;
      --v-soft:#e9d5ff;
      --gold:#d4af37;
      --gold-soft:#f3e5ab;
      --crimson:#b91c1c;
      --rose:#f472b6;
      --text:#ffffff;
      --muted:#d8b4fe;
    }
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{
      margin:0;min-height:100vh;font-family:'Cairo',system-ui,sans-serif;color:var(--text);
      background:
        radial-gradient(ellipse 140% 68% at 50% -14%, rgba(126,34,206,0.42), transparent 62%),
        radial-gradient(circle at 14% 24%, rgba(36,4,59,0.88), transparent 54%),
        radial-gradient(circle at 86% 45%, rgba(212,175,55,0.12), transparent 48%),
        radial-gradient(circle at 50% 96%, rgba(16,1,28,0.94), transparent 66%),
        #000000;
      padding:16px 14px 126px;overflow-x:hidden;
    }
    .wrap{position:relative;z-index:2;width:100%;max-width:580px;margin:0 auto}

    /* Heavy multi-layer glass & luxury orbs */
    .gfx-sheen{
      position:fixed;inset:0;pointer-events:none;z-index:0;opacity:0.46;
      background-image:
        radial-gradient(circle at 18% 18%, rgba(168,85,247,0.32), transparent 34%),
        radial-gradient(circle at 84% 72%, rgba(212,175,55,0.16), transparent 36%),
        radial-gradient(circle at 55% 42%, rgba(244,114,182,0.12), transparent 42%),
        linear-gradient(to right, rgba(233,213,255,0.08) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(212,175,55,0.07) 1px, transparent 1px);
      background-size:100% 100%, 100% 100%, 100% 100%, 34px 34px, 34px 34px;
      filter:blur(1.1px);
      animation:orbPulse 6s ease-in-out infinite alternate;
    }
    @keyframes orbPulse{
      0%{transform:scale(1) translateY(0)}
      100%{transform:scale(1.06) translateY(-10px)}
    }

    .led-rail{
      height:8px;border-radius:999px;margin-bottom:12px;
      background:linear-gradient(90deg, var(--v-dark), var(--v-neon), var(--gold), var(--rose), var(--v-glow), var(--v-core));
      background-size:300% 100%;
      animation:ledFlow 3.4s linear infinite, borderPulse 2.5s ease-in-out infinite;
      box-shadow:0 0 26px rgba(168,85,247,0.75), 0 0 46px rgba(212,175,55,0.32);
    }
    @keyframes ledFlow{0%{background-position:0% 50%}100%{background-position:300% 50%}}
    @keyframes borderPulse{
      0%,100%{box-shadow:0 0 20px rgba(126,34,206,0.58), 0 0 34px rgba(36,4,59,0.55)}
      50%{box-shadow:0 0 34px rgba(168,85,247,0.88), 0 0 58px rgba(212,175,55,0.38)}
    }

    .ticker{
      overflow:hidden;white-space:nowrap;
      background:linear-gradient(90deg, #000000, rgba(36,4,59,0.88), rgba(126,34,206,0.36), rgba(212,175,55,0.16), #000000);
      border:1px solid rgba(212,175,55,0.48);border-radius:999px;
      padding:8px 16px;margin-bottom:13px;
      box-shadow:0 0 24px rgba(126,34,206,0.38), inset 0 1px 0 var(--glass);
      backdrop-filter:blur(18px);
    }
    .ticker-track{display:inline-block;padding-right:100%;animation:marquee 13s linear infinite;font-size:12.5px;font-weight:900;color:var(--gold-soft)}
    @keyframes marquee{0%{transform:translateX(0)}100%{transform:translateX(100%)}}

    .safe-marquee{
      margin-top:14px;overflow:hidden;white-space:nowrap;
      border-radius:16px;padding:10px 14px;
      background:linear-gradient(90deg, #000000, rgba(36,4,59,0.92), rgba(126,34,206,0.32), #000000);
      border:1px solid rgba(233,213,255,0.36);
      box-shadow:0 0 20px rgba(88,28,135,0.42), inset 0 1px 0 var(--glass);
      backdrop-filter:blur(16px);
    }
    .safe-marquee-track{display:inline-block;padding-right:100%;animation:marquee 12s linear infinite;font-size:13px;font-weight:900;color:var(--v-soft)}

    .topbar{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      background:linear-gradient(155deg, rgba(36,4,59,0.72), rgba(10,1,20,0.84) 55%, rgba(0,0,0,0.94));
      border:1px solid rgba(233,213,255,0.34);border-radius:22px;
      padding:10px 15px;backdrop-filter:blur(28px) saturate(185%);margin-bottom:15px;
      box-shadow:0 22px 58px rgba(0,0,0,0.96), 0 0 32px rgba(126,34,206,0.38), inset 0 1.5px 0 var(--glass);
      animation:borderPulse 3.6s ease-in-out infinite;
    }
    .live-pill{
      display:inline-flex;align-items:center;gap:7px;
      background:rgba(16,1,28,0.86);border:1px solid rgba(212,175,55,0.68);
      color:var(--gold-soft);font-size:11.5px;font-weight:900;padding:6px 12px;border-radius:999px;
      box-shadow:0 0 16px rgba(212,175,55,0.28);
    }
    .live-dot{width:8px;height:8px;border-radius:50%;background:var(--gold);box-shadow:0 0 12px var(--gold)}
    .brand-mini{display:flex;align-items:center;gap:10px;text-align:right}
    .brand-mini strong{display:block;font-size:15px;color:#ffffff;line-height:1.15}
    .brand-mini span{display:block;font-size:10px;color:var(--gold-soft);letter-spacing:1.3px;font-weight:800}
    .avatar{
      width:52px;height:52px;border-radius:50%;overflow:hidden;
      border:2px solid var(--gold);background:var(--v-dark);
      display:grid;place-items:center;color:#fff;font-weight:900;flex-shrink:0;
      box-shadow:0 0 26px rgba(168,85,247,0.65), 0 0 0 2px rgba(212,175,55,0.35);
    }
    .avatar img{width:100%;height:100%;object-fit:cover;object-position:center 20%;display:block}

    .card{
      position:relative;
      background:linear-gradient(160deg, rgba(36,4,59,0.66) 0%, rgba(16,1,28,0.82) 52%, rgba(0,0,0,0.95) 100%);
      border-radius:26px;padding:20px 18px;backdrop-filter:blur(30px) saturate(190%);margin-bottom:16px;
      border:1px solid rgba(233,213,255,0.28);
      box-shadow:0 28px 72px rgba(0,0,0,0.98), 0 0 42px rgba(126,34,206,0.34), inset 0 1.5px 0 var(--glass);
      animation:borderPulse 4.2s ease-in-out infinite;
    }
    .card::before{
      content:"";position:absolute;inset:0;border-radius:26px;pointer-events:none;
      padding:1.4px;
      background:linear-gradient(135deg, var(--gold-soft), rgba(168,85,247,0.65) 45%, var(--rose) 75%, var(--v-neon));
      -webkit-mask:linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
      -webkit-mask-composite:xor;mask-composite:exclude;
    }

    .hero-art{
      width:100%;aspect-ratio:16/10;border-radius:20px;overflow:hidden;
      border:1.5px solid rgba(212,175,55,0.58);margin-bottom:15px;
      background:
        linear-gradient(180deg, rgba(36,4,59,0.18) 0%, rgba(16,1,28,0.62) 55%, rgba(0,0,0,0.98) 100%),
        url('/assets/banner.jpg'),
        url('/assets/bg.jpg');
      background-size:cover;background-position:center 22%;
      position:relative;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding:13px;
      box-shadow:0 18px 46px rgba(88,28,135,0.55), inset 0 1px 0 rgba(255,255,255,0.24);
    }
    .hero-badge{
      background:rgba(0,0,0,0.84);border:1px solid rgba(212,175,55,0.72);
      color:var(--gold-soft);font-size:11.5px;font-weight:900;padding:5px 12px;border-radius:999px;
      backdrop-filter:blur(12px);
    }
    .slot-badge{
      background:rgba(36,4,59,0.88);border:1px solid rgba(233,213,255,0.65);
      color:#ffffff;font-size:11.5px;font-weight:900;padding:5px 12px;border-radius:999px;direction:ltr;
      backdrop-filter:blur(12px);
    }
    .crown-title{
      display:flex;align-items:center;justify-content:center;gap:8px;margin:0;
      font-size:25px;font-weight:900;white-space:pre-wrap;
      background:linear-gradient(180deg, #ffffff 0%, var(--gold-soft) 38%, var(--v-soft) 72%, var(--v-neon) 100%);
      -webkit-background-clip:text;-webkit-text-fill-color:transparent;
      filter:drop-shadow(0 0 18px rgba(168,85,247,0.55));
    }
    .subtitle{margin:8px 0 13px;text-align:center;font-size:13px;color:var(--muted);line-height:1.68}

    .guard-strip{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-bottom:13px}
    .guard-chip{
      font-size:11px;font-weight:800;padding:4px 11px;border-radius:999px;
      background:rgba(36,4,59,0.82);border:1px solid rgba(212,175,55,0.55);color:var(--gold-soft);
      backdrop-filter:blur(10px);
    }
    .guard-chip.warn{
      background:rgba(16,1,28,0.92);border:1px solid rgba(244,114,182,0.58);color:var(--v-soft);
    }

    .cta-main{
      width:100%;padding:13px 16px;
      border:1px solid rgba(243,229,171,0.62);border-radius:16px;
      font-family:inherit;font-size:16px;font-weight:900;cursor:pointer;color:#ffffff;
      background:linear-gradient(135deg, var(--v-neon) 0%, var(--v-core) 52%, rgba(212,175,55,0.45) 100%);
      box-shadow:0 14px 38px rgba(126,34,206,0.58), inset 0 1.5px 0 rgba(255,255,255,0.28);
      transition:transform 0.14s ease, filter 0.14s ease;
    }
    .cta-main:hover{filter:brightness(1.12);transform:translateY(-1px)}
    .cta-main:active{transform:scale(0.985)}

    .btn-row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
    .cta-sec{
      width:100%;padding:10px 10px;border-radius:14px;
      border:1px solid rgba(233,213,255,0.34);
      background:linear-gradient(135deg, rgba(36,4,59,0.74), rgba(0,0,0,0.94));
      color:#ffffff;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;
      backdrop-filter:blur(18px);box-shadow:inset 0 1px 0 var(--glass);
    }
    .cta-sec:hover{border-color:var(--gold)}

    .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin-bottom:15px}
    .stat{
      background:linear-gradient(155deg, rgba(36,4,59,0.74), rgba(0,0,0,0.95));
      border:1px solid rgba(233,213,255,0.28);border-radius:18px;
      padding:13px 6px;text-align:center;backdrop-filter:blur(24px);
      box-shadow:0 0 24px rgba(88,28,135,0.34), inset 0 1px 0 var(--glass);
    }
    .stat .val{font-size:18px;font-weight:900;color:var(--gold-soft);direction:ltr;text-shadow:0 0 12px rgba(212,175,55,0.35)}
    .stat .lbl{font-size:10.5px;color:var(--muted);margin-top:3px}

    .section-title{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      margin:0 0 11px;font-size:15.5px;font-weight:900;color:#ffffff;
    }
    .vip-tag{
      font-size:10.5px;padding:3px 11px;border-radius:999px;
      background:linear-gradient(135deg, var(--v-core), rgba(0,0,0,0.95));
      border:1px solid rgba(212,175,55,0.65);color:var(--gold-soft);
      box-shadow:0 0 14px rgba(212,175,55,0.24);
    }

    .tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:11px}
    .tab-btn{
      padding:10px;border-radius:13px;border:1px solid rgba(233,213,255,0.30);
      background:rgba(16,1,28,0.82);color:var(--v-soft);font-family:inherit;font-weight:800;cursor:pointer;
      backdrop-filter:blur(14px);
    }
    .tab-btn.active{
      background:linear-gradient(135deg,var(--v-neon),var(--v-core));
      color:#ffffff;border-color:var(--gold);box-shadow:0 0 18px rgba(168,85,247,0.5);
    }
    .media-results{margin-top:11px;display:grid;gap:8px}
    .track-item{
      display:flex;align-items:center;gap:10px;padding:10px;border-radius:15px;
      background:rgba(16,1,28,0.80);border:1px solid rgba(233,213,255,0.24);
      backdrop-filter:blur(16px);
    }
    .track-item img{width:46px;height:46px;border-radius:10px;object-fit:cover;flex-shrink:0}
    .track-meta{flex:1;min-width:0;text-align:right}
    .track-meta strong{display:block;font-size:12.5px;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .track-meta span{display:block;font-size:11px;color:var(--muted)}
    .track-dl{
      padding:6px 10px;border-radius:10px;border:1px solid rgba(212,175,55,0.68);
      background:rgba(36,4,59,0.88);color:var(--gold-soft);font-size:11.5px;font-weight:800;text-decoration:none;
    }

    .cmd-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
    .cmd-box{
      background:rgba(16,1,28,0.78);border:1px solid rgba(233,213,255,0.24);
      border-radius:18px;padding:12px;backdrop-filter:blur(18px);
      box-shadow:0 0 20px rgba(36,4,59,0.45), inset 0 1px 0 var(--glass);
    }
    .cmd-box h3{margin:0 0 8px;font-size:13.5px;color:var(--gold-soft);border-bottom:1px solid rgba(212,175,55,0.38);padding-bottom:6px}
    .cmd-list{display:flex;flex-wrap:wrap;gap:6px}
    .cmd-chip{
      background:rgba(36,4,59,0.82);border:1px solid rgba(168,85,247,0.48);
      color:#ffffff;font-size:11.5px;font-weight:700;padding:4px 9px;border-radius:9px;
      cursor:pointer;font-family:inherit;
    }
    .cmd-chip:hover{border-color:var(--gold);color:var(--gold-soft)}

    label{display:block;font-size:12.5px;font-weight:800;color:var(--gold-soft);margin-bottom:6px}
    input,select{
      width:100%;padding:12px 14px;border-radius:14px;background:rgba(0,0,0,0.88);
      color:#fff;border:1px solid rgba(233,213,255,0.34);font-size:15px;
      font-family:inherit;outline:none;backdrop-filter:blur(12px);
    }
    #phone{direction:ltr;text-align:center}
    input:focus,select:focus{border-color:var(--gold);box-shadow:0 0 0 3px rgba(168,85,247,0.28)}
    .quick-opts{margin-top:9px}
    .toggle-pill{
      display:flex;align-items:center;justify-content:center;gap:8px;padding:10px 14px;border-radius:13px;
      background:rgba(36,4,59,0.74);border:1px solid rgba(233,213,255,0.28);
      font-size:12.5px;font-weight:800;color:var(--v-soft);cursor:pointer;backdrop-filter:blur(14px);
    }
    .toggle-pill input{width:auto;margin:0;accent-color:var(--gold)}
    .session-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
    .sess-btn,.sess-link{
      display:flex;align-items:center;justify-content:center;gap:6px;text-decoration:none;
      padding:10px 8px;border-radius:13px;border:1px solid rgba(212,175,55,0.56);
      background:rgba(16,1,28,0.88);color:var(--gold-soft);font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;
    }
    .sess-link{
      border-color:rgba(244,114,182,0.65);
      background:linear-gradient(135deg,var(--v-neon),var(--v-core));
      color:#ffffff;
    }
    .status{margin-top:11px;min-height:20px;text-align:center;font-size:13px;color:var(--v-soft)}
    .code-box{
      display:none;margin-top:10px;padding:15px;border-radius:17px;
      background:rgba(0,0,0,0.92);border:1.5px dashed rgba(212,175,55,0.85);text-align:center;
      box-shadow:0 0 30px rgba(126,34,206,0.48);backdrop-filter:blur(16px);
    }
    .code{font-size:30px;font-weight:900;letter-spacing:5px;color:var(--gold-soft);direction:ltr;user-select:all;text-shadow:0 0 18px rgba(168,85,247,0.75)}
    .ttl{margin-top:6px;font-size:12px;color:var(--muted);font-weight:700}
    .copy-btn{
      margin-top:10px;width:100%;padding:10px 14px;border-radius:12px;
      border:1px solid rgba(212,175,55,0.75);background:rgba(36,4,59,0.88);
      color:#ffffff;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;
    }

    .guide-sheet{
      background:rgba(16,1,28,0.78);border:1px solid rgba(233,213,255,0.24);
      border-radius:18px;padding:14px;font-size:13.5px;line-height:1.9;color:#ffffff;
      white-space:pre-line;backdrop-filter:blur(16px);
    }

    .channel-box{
      background:linear-gradient(135deg, rgba(36,4,59,0.82), rgba(16,1,28,0.92), #000000);
      border:1px solid rgba(212,175,55,0.55);border-radius:19px;padding:14px;
      font-size:12.5px;color:#ffffff;line-height:1.65;
      backdrop-filter:blur(24px);box-shadow:0 0 28px rgba(88,28,135,0.42), inset 0 1px 0 var(--glass);
    }
    .channel-box a{display:inline-block;margin-top:6px;color:var(--gold-soft);font-weight:800;text-decoration:none;word-break:break-all}

    .dock{
      position:fixed;bottom:10px;left:50%;transform:translateX(-50%);
      width:calc(100% - 24px);max-width:560px;z-index:20;
      display:grid;grid-template-columns:repeat(5,1fr);gap:4px;
      background:rgba(10,1,20,0.86);border:1px solid rgba(233,213,255,0.38);
      border-radius:22px;padding:6px;backdrop-filter:blur(28px) saturate(185%);
      box-shadow:0 18px 50px rgba(0,0,0,0.98), 0 0 32px rgba(126,34,206,0.52), inset 0 1px 0 var(--glass);
    }
    .dock a,.dock button{
      text-decoration:none;border:0;background:transparent;font-family:inherit;cursor:pointer;
      color:var(--v-soft);font-size:10.5px;font-weight:800;text-align:center;padding:8px 2px;border-radius:14px;
    }
    .dock a.active{
      background:linear-gradient(135deg,var(--v-neon),var(--v-core));
      color:#ffffff;border:1px solid rgba(212,175,55,0.72);
      box-shadow:0 0 18px rgba(168,85,247,0.68);
    }

    .gfx-sheen,.led-rail,.card,.topbar,.dock{will-change:transform;transform:translateZ(0)}
    .card,.topbar,.dock,.ticker,.safe-marquee{contain:layout style}
    @media (max-width:480px){.cmd-grid,.btn-row,.session-actions{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}}
  </style>
</head>
<body>
  <div class="gfx-sheen" aria-hidden="true"></div>

  <div class="wrap">
    <div class="led-rail"></div>
    <div class="ticker">
      <div class="ticker-track">👑 بوتيي امان اربط وانت متطمن يخويا دا بوت 𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 • 440 CONFLICT SHIELD • PRIVACY LOCK • 👑</div>
    </div>

    <div class="topbar">
      <div class="live-pill"><span class="live-dot"></span><span id="pingPill">ONLINE • -- FPS • --ms</span></div>
      <div class="brand-mini">
        <div class="avatar"><img src="/assets/banner.jpg" alt="ZAINO" onerror="this.onerror=null;this.src='/assets/bg.jpg';"></div>
        <div>
          <strong>𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳</strong>
          <span>ROYAL GLASS PURPLE • GOLD</span>
        </div>
      </div>
    </div>

    <section id="home" class="card">
      <div class="hero-art">
        <span class="hero-badge">👑 ZAINO ROYAL GLASS</span>
        <span id="slotBadge" class="slot-badge">0 / ${MAX_ACTIVE_SESSIONS}</span>
      </div>
      <h1 class="crown-title">👑 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋</h1>
      <p class="subtitle">بوتيي امان اربط وانت متطمن يخويا دا بوت 𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 — حماية كاملة من فصل 440 ومنع تام لظهور الأرقام.</p>
      <div class="guard-strip">
        <span class="guard-chip">🛡️ 440 Lock Active</span>
        <span class="guard-chip">🔒 Numbers Hidden</span>
        <span id="openChip" class="guard-chip warn">OPEN: 0 • 440: 0</span>
      </div>
      <button class="cta-main" type="button" onclick="goPair()">👑 ابدأ التنصيب الآن</button>
      <div class="btn-row">
        <button class="cta-sec" type="button" onclick="document.getElementById('media').scrollIntoView({behavior:'smooth'})">🎵 تحميل أغاني</button>
        <a class="cta-sec" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${BOT_FOOTER}" target="_blank" rel="noopener">📢 قناة الواتساب</a>
        <button class="cta-sec" type="button" onclick="openGuide()">📖 شرح التنصيب</button>
      </div>
    </section>

    <div class="stats">
      <div class="stat">
        <div id="fpsStat" class="val">-- FPS</div>
        <div id="fpsSub" class="lbl">120Hz Compositor</div>
      </div>
      <div class="stat">
        <div id="pingStat" class="val">--ms</div>
        <div class="lbl">سرعة البنج</div>
      </div>
      <div class="stat">
        <div id="linkedCount" class="val">${initialLinked}</div>
        <div class="lbl">حساب اتربط</div>
      </div>
      <div class="stat">
        <div id="ownersCount" class="val">0</div>
        <div class="lbl">المُلاّك</div>
      </div>
    </div>

    <section id="pair" class="card">
      <div class="section-title">
        <span>تنصيب البوت برقم الهاتف</span>
        <span class="vip-tag">010 / 2010</span>
      </div>
      <p class="subtitle" style="text-align:right;margin-top:0">اكتب رقمك بأي صيغة (<b>0109****</b> أو <b>20109***</b>)، وخد الكود ودخّله قبل <b>30 ثانية</b>.</p>
      <form id="f">
        <label for="phone">رقم الواتساب</label>
        <input id="phone" placeholder="01096593329 أو 201096593329" required>
        <div class="quick-opts">
          <label class="toggle-pill"><input id="privateModeToggle" type="checkbox"> وضع خاص</label>
        </div>
        <button id="btn" class="cta-main" style="margin-top:10px" type="submit">توليد كود الربط</button>
      </form>
      <div class="session-actions">
        <button id="checkSessBtn" class="sess-btn" type="button">📡 فحص حالة رقمي</button>
        <a class="sess-link" href="${BOT_FOOTER}" target="_blank" rel="noopener">📢 دخول قناة زينو</a>
      </div>
      <div id="out" class="status"></div>
      <div id="codeBox" class="code-box">
        <div id="codeVal" class="code"></div>
        <div id="ttlText" class="ttl"></div>
        <button id="copyBtn" type="button" class="copy-btn">نسخ الكود</button>
      </div>
      <div class="safe-marquee" aria-label="شريط الأمان">
        <div class="safe-marquee-track">🛡️ بوتيي امان اربط وانت متطمن يخويا دا بوت 𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 • 🛡️ بوتيي امان اربط وانت متطمن يخويا دا بوت 𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 •</div>
      </div>
    </section>

    <section id="media" class="card">
      <div class="section-title">
        <span>🎵 تحميل أغاني وفيديو</span>
        <span class="vip-tag">AUTO</span>
      </div>
      <div class="tabs">
        <button id="tabSearch" class="tab-btn active" type="button" onclick="switchMediaTab('search')">بحث باسم الأغنية</button>
        <button id="tabUrl" class="tab-btn" type="button" onclick="switchMediaTab('url')">تحميل بلينك فيديو</button>
      </div>

      <form id="mediaSearchForm">
        <label for="songQuery">اسم الأغنية أو الفنان</label>
        <input id="songQuery" placeholder="مثال: ويجز، عمرو دياب، مهرجان...">
        <button class="cta-main" style="margin-top:10px" type="submit">بحث ومعاينة</button>
      </form>

      <form id="mediaUrlForm" style="display:none">
        <label for="mediaUrl">لينك الفيديو أو الأغنية</label>
        <input id="mediaUrl" placeholder="https://...">
        <label for="mediaFormat" style="margin-top:8px">الصيغة</label>
        <select id="mediaFormat">
          <option value="mp3">MP3 (صوت فقط)</option>
          <option value="mp4">MP4 (فيديو)</option>
        </select>
        <button class="cta-main" style="margin-top:10px" type="submit">استخراج وتحميل</button>
      </form>

      <div id="mediaStatus" class="status"></div>
      <div id="mediaResults" class="media-results"></div>
    </section>

    <section id="commands" class="card">
      <div class="section-title">
        <span>أقسام الأوامر (اضغط للنسخ)</span>
        <span class="vip-tag">VIP</span>
      </div>
      <input id="cmdSearch" placeholder="ابحث عن أمر (مثال: .قول، .كراش، .بوت نام، xo)..." style="margin-bottom:10px;text-align:right;direction:rtl;">
      <div class="cmd-grid">
        <div class="cmd-box">
          <h3>👑 أوامر البوت (.امر)</h3>
          <div class="cmd-list">
            <button class="cmd-chip" type="button" data-cmd=".قول انت عبيط ولا اي">.قول (فويس)</button>
            <button class="cmd-chip" type="button" data-cmd=".شات افتح">.شات افتح</button>
            <button class="cmd-chip" type="button" data-cmd=".شات اقفل">.شات اقفل</button>
            <button class="cmd-chip" type="button" data-cmd=".اوامر">.اوامر</button>
            <button class="cmd-chip" type="button" data-cmd=".امر">.امر</button>
            <button class="cmd-chip" type="button" data-cmd=".وقف">.وقف</button>
            <button class="cmd-chip" type="button" data-cmd=".بوت نام">.بوت نام</button>
            <button class="cmd-chip" type="button" data-cmd=".بوت اصحي">.بوت اصحي</button>
            <button class="cmd-chip" type="button" data-cmd=".بوت خاص">.بوت خاص</button>
            <button class="cmd-chip" type="button" data-cmd=".فحص_مكتبات">.فحص_مكتبات</button>
            <button class="cmd-chip" type="button" data-cmd=".حاله_كرتش">.حاله_كرتش</button>
            <button class="cmd-chip" type="button" data-cmd=".mp3">.mp3</button>
            <button class="cmd-chip" type="button" data-cmd=".رابط">.رابط</button>
            <button class="cmd-chip" type="button" data-cmd=".ستيكر">.ستيكر</button>
            <button class="cmd-chip" type="button" data-cmd=".استرجاع_رسائل">.استرجاع_رسائل</button>
            <button class="cmd-chip" type="button" data-cmd=".استرجاع_صوره">.استرجاع_صوره</button>
            <button class="cmd-chip" type="button" data-cmd=".استرجاع فيديو">.استرجاع فيديو</button>
            <button class="cmd-chip" type="button" data-cmd=".فك">.فك</button>
            <button class="cmd-chip" type="button" data-cmd="منشن">منشن</button>
            <button class="cmd-chip" type="button" data-cmd=".زرف">.زرف</button>
          </div>
        </div>

        <div class="cmd-box">
          <h3>💥 قسم الكراش</h3>
          <div class="cmd-list">
            <button class="cmd-chip" type="button" data-cmd=".طير 100">.طير</button>
            <button class="cmd-chip" type="button" data-cmd=".كراش 30">.كراش</button>
            <button class="cmd-chip" type="button" data-cmd=".كراش تدمير 20">.كراش تدمير</button>
            <button class="cmd-chip" type="button" data-cmd=".كرتش 15">.كرتش</button>
            <button class="cmd-chip" type="button" data-cmd=".كراتش 15">.كراتش</button>
            <button class="cmd-chip" type="button" data-cmd=".رخامه 20">.رخامه</button>
            <button class="cmd-chip" type="button" data-cmd=".رخامهه 100">.رخامهه</button>
            <button class="cmd-chip" type="button" data-cmd=".رشق">.رشق</button>
            <button class="cmd-chip" type="button" data-cmd=".رشقق">.رشقق</button>
          </div>
        </div>

        <div class="cmd-box">
          <h3>🎮 قسم الألعاب</h3>
          <div class="cmd-list">
            <button class="cmd-chip" type="button" data-cmd="xo">xo</button>
            <button class="cmd-chip" type="button" data-cmd=".ممنوع">.ممنوع</button>
            <button class="cmd-chip" type="button" data-cmd=".فيلم">.فيلم</button>
            <button class="cmd-chip" type="button" data-cmd=".مافيا">.مافيا</button>
            <button class="cmd-chip" type="button" data-cmd=".تصويت 1">.تصويت</button>
            <button class="cmd-chip" type="button" data-cmd=".غاره">.غاره</button>
            <button class="cmd-chip" type="button" data-cmd=".مبارزه">.مبارزه</button>
            <button class="cmd-chip" type="button" data-cmd=".روليت_روسي">.روليت_روسي</button>
            <button class="cmd-chip" type="button" data-cmd=".رهان_نرد">.رهان_نرد</button>
            <button class="cmd-chip" type="button" data-cmd=".بروفايلي">.بروفايلي</button>
            <button class="cmd-chip" type="button" data-cmd=".بنك">.بنك</button>
            <button class="cmd-chip" type="button" data-cmd=".توب">.توب</button>
            <button class="cmd-chip" type="button" data-cmd=".درع">.درع</button>
            <button class="cmd-chip" type="button" data-cmd=".سرقه">.سرقه</button>
          </div>
        </div>

        <div class="cmd-box">
          <h3>😂 أوامر ترفيهية</h3>
          <div class="cmd-list">
            <button class="cmd-chip" type="button" data-cmd=".نكته">.نكته</button>
            <button class="cmd-chip" type="button" data-cmd=".انصحني">.انصحني</button>
            <button class="cmd-chip" type="button" data-cmd=".ديني">.ديني</button>
            <button class="cmd-chip" type="button" data-cmd=".رعب">.رعب</button>
            <button class="cmd-chip" type="button" data-cmd=".فضيحه">.فضيحه</button>
            <button class="cmd-chip" type="button" data-cmd=".تحقيق">.تحقيق</button>
            <button class="cmd-chip" type="button" data-cmd=".حظك">.حظك</button>
            <button class="cmd-chip" type="button" data-cmd=".حب">.حب</button>
            <button class="cmd-chip" type="button" data-cmd=".نسبه_غباء">.نسبه_غباء</button>
            <button class="cmd-chip" type="button" data-cmd=".نسبه_ذكاء">.نسبه_ذكاء</button>
            <button class="cmd-chip" type="button" data-cmd=".نسبه_هبد">.نسبه_هبد</button>
            <button class="cmd-chip" type="button" data-cmd=".زينو">.زينو</button>
            <button class="cmd-chip" type="button" data-cmd=".عمك">.عمك</button>
            <button class="cmd-chip" type="button" data-cmd=".بوت">.بوت</button>
          </div>
        </div>
      </div>
      <div id="cmdToast" class="status"></div>
    </section>

    <section id="guide" class="card">
      <div class="section-title">
        <span>📖 شرح التنصيب</span>
        <span class="vip-tag">30s</span>
      </div>
      <div class="guide-sheet">هيحح بص يقلب زينو انت هتحط رقمك ب اي صيغه تمام كدا مثال
0109****
20109***
وهو هيطلعلك كود اتفقنا
هتاخد الكود و تفتحح واتساب يقلبي
وبعدها هتدوس علي التلت نقط الي فوق
ع يمين واختار
الاجهزه المرتبطه او
Linked devices
وهتدخل هتطلعلك قايمه بيقولك حط QR
فكك منها بص تحت خالص
هتلاقي
الاقتران بي رقم الهاتف او
Link with phone number instead
وهيطعلك مكان حط
حط في الكود كوبي بس حاول قبل
30 ثانيه عشان الكود صلاحيتو بتنتهي
وكان معاكو زينو ءلل مجال للشرحح</div>
    </section>

    <div class="channel-box">
      <div>👑 زينو ءلل مجاال بيمسي عليكو — Follow 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋:</div>
      <a href="${BOT_FOOTER}" target="_blank" rel="noopener">${BOT_FOOTER}</a>
    </div>
  </div>

  <nav class="dock">
    <a href="#home" data-nav="home" class="active">الرئيسية</a>
    <a href="#pair" data-nav="pair">الربط</a>
    <a href="#media" data-nav="media">الأغاني</a>
    <a href="#commands" data-nav="commands">الأوامر</a>
    <button type="button" onclick="openGuide()">الشرح</button>
  </nav>

  <script>
    let ttlTimer = null;

    let currentFps = 0;
    let frameCount = 0;
    let lastFpsTs = performance.now();
    function measureFps(now) {
      frameCount += 1;
      const elapsed = now - lastFpsTs;
      if (elapsed >= 500) {
        currentFps = Math.round((frameCount * 1000) / elapsed);
        frameCount = 0;
        lastFpsTs = now;
        const fpsEl = document.getElementById('fpsStat');
        const subEl = document.getElementById('fpsSub');
        if (fpsEl) fpsEl.textContent = currentFps + ' FPS';
        if (subEl) subEl.textContent = currentFps >= 100 ? 'Ultra 120Hz Lock' : (currentFps >= 58 ? 'Smooth 60Hz+' : 'Eco GPU');
      }
      requestAnimationFrame(measureFps);
    }
    requestAnimationFrame(measureFps);

    let pollTimer = null;
    let activePairPhone = '';

    function formatUptime(sec) {
      if (typeof sec !== 'number' || sec < 60) return '24/7';
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return h > 0 ? h + 'h' : m + 'm';
    }

    function goPair() {
      const el = document.getElementById('pair');
      el.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => document.getElementById('phone')?.focus(), 350);
    }

    function openGuide() {
      document.getElementById('guide')?.scrollIntoView({ behavior: 'smooth' });
    }

    function switchMediaTab(tab) {
      const isSearch = tab === 'search';
      document.getElementById('tabSearch').classList.toggle('active', isSearch);
      document.getElementById('tabUrl').classList.toggle('active', !isSearch);
      document.getElementById('mediaSearchForm').style.display = isSearch ? '' : 'none';
      document.getElementById('mediaUrlForm').style.display = isSearch ? 'none' : '';
      document.getElementById('mediaStatus').textContent = '';
      document.getElementById('mediaResults').innerHTML = '';
    }

    document.getElementById('mediaSearchForm').onsubmit = async (e) => {
      e.preventDefault();
      const q = document.getElementById('songQuery').value.trim();
      const st = document.getElementById('mediaStatus');
      const box = document.getElementById('mediaResults');
      if (!q) return;
      st.textContent = 'جاري البحث...';
      box.innerHTML = '';
      try {
        const r = await fetch('/api/media/search?q=' + encodeURIComponent(q));
        const d = await r.json();
        if (!d.items?.length) {
          st.textContent = d.error || 'مفيش نتائج';
          return;
        }
        st.textContent = 'اختر نتيجة للمعاينة أو التحميل:';
        box.innerHTML = d.items.map((it) => \`
          <div class="track-item">
            <img src="\${it.artwork || '/assets/banner.jpg'}" alt="">
            <div class="track-meta">
              <strong>\${it.title}</strong>
              <span>\${it.artist}</span>
              \${it.previewUrl ? \`<audio controls preload="none" src="\${it.previewUrl}" style="width:100%;height:26px;margin-top:4px"></audio>\` : ''}
            </div>
            \${(it.previewUrl || it.trackViewUrl) ? \`<a class="track-dl" href="\${it.previewUrl || it.trackViewUrl}" target="_blank" rel="noopener">فتح</a>\` : ''}
          </div>
        \`).join('');
      } catch {
        st.textContent = 'حصل خطأ في البحث';
      }
    };

    document.getElementById('mediaUrlForm').onsubmit = async (e) => {
      e.preventDefault();
      const url = document.getElementById('mediaUrl').value.trim();
      const format = document.getElementById('mediaFormat').value;
      const st = document.getElementById('mediaStatus');
      const box = document.getElementById('mediaResults');
      if (!url) return;
      st.textContent = 'جاري المعالجة...';
      box.innerHTML = '';
      try {
        const r = await fetch('/api/media/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, format })
        });
        const d = await r.json();
        if (!r.ok) {
          st.textContent = d.error || 'تعذر التحميل';
          return;
        }
        st.textContent = 'تم استخراج الملف:';
        box.innerHTML = \`
          <div class="track-item">
            <div class="track-meta">
              <strong>\${d.title}</strong>
              <span>صيغة: \${d.format.toUpperCase()}</span>
            </div>
            <a class="track-dl" href="\${d.downloadUrl}" target="_blank" rel="noopener">تحميل</a>
          </div>
        \`;
      } catch {
        st.textContent = 'حدث خطأ في السيرفر';
      }
    };

    function formatCode(raw) {
      const clean = String(raw || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
      return clean.length > 4 ? clean.slice(0, 4) + '-' + clean.slice(4) : clean;
    }

    function startCodeTtl(seconds = 30) {
      clearInterval(ttlTimer);
      const el = document.getElementById('ttlText');
      let rem = seconds;
      const tick = () => {
        if (!el) return;
        if (rem <= 0) {
          el.textContent = 'انتهت صلاحية الـ 30 ثانية، اطلب كود جديد.';
          clearInterval(ttlTimer);
          return;
        }
        el.textContent = 'حاول قبل انتهاء الكود: ' + rem + ' ثانية';
        rem -= 1;
      };
      tick();
      ttlTimer = setInterval(tick, 1000);
    }

    function stopSessionPolling() {
      clearInterval(pollTimer);
      pollTimer = null;
    }

    function startSessionPolling(phoneRaw) {
      stopSessionPolling();
      const target = String(phoneRaw || '').replace(/\\D/g, '');
      if (!target) return;
      let checks = 0;
      pollTimer = setInterval(async () => {
        checks += 1;
        if (checks > 40) return stopSessionPolling();
        try {
          const r = await fetch('/api/session-status?phone=' + encodeURIComponent(target));
          const d = await r.json();
          if (d.status === 'open') {
            stopSessionPolling();
            clearInterval(ttlTimer);
            out.textContent = 'تم الربط بنجاح ✅';
            codeBox.style.display = 'none';
            refreshStats();
          }
        } catch {}
      }, 3000);
    }

    async function refreshStats() {
      const t0 = performance.now();
      try {
        const [pingRes, statsRes] = await Promise.all([
          fetch('/api/ping'),
          fetch('/api/stats'),
        ]);
        await pingRes.json().catch(() => ({}));
        const d = await statsRes.json();
        const ms = Math.max(1, Math.round(performance.now() - t0));
        const pill = document.getElementById('pingPill');
        const pingStat = document.getElementById('pingStat');
        const uptimeStat = document.getElementById('uptimeStat');
        const ownersCount = document.getElementById('ownersCount');
        const openChip = document.getElementById('openChip');
        if (pill) pill.textContent = 'ONLINE • ' + (currentFps || '--') + ' FPS • ' + ms + 'ms';
        if (pingStat) pingStat.textContent = ms + 'ms';
        if (uptimeStat) uptimeStat.textContent = formatUptime(d.uptimeSec);
        if (ownersCount && typeof d.ownersCount === 'number') ownersCount.textContent = d.ownersCount;
        if (openChip) openChip.textContent = 'OPEN: ' + (d.openSessions || 0) + ' • 440: ' + (d.backoffSessions || 0);
        if (typeof d.linkedAccounts === 'number') {
          document.getElementById('linkedCount').textContent = d.linkedAccounts;
        }
        if (typeof d.activeSessions === 'number' && typeof d.maxSessions === 'number') {
          document.getElementById('slotBadge').textContent = d.activeSessions + ' / ' + d.maxSessions;
        }
      } catch {
        const pill = document.getElementById('pingPill');
        if (pill) pill.textContent = 'DEGRADED';
      }
    }
    refreshStats();
    setInterval(refreshStats, 12000);

    const navLinks = [...document.querySelectorAll('.dock a[data-nav]')];
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          navLinks.forEach((a) => a.classList.toggle('active', a.dataset.nav === id));
        }
      });
    }, { threshold: 0.35 });
    ['home', 'pair', 'media', 'commands'].forEach((id) => {
      const sec = document.getElementById(id);
      if (sec) observer.observe(sec);
    });

    document.getElementById('cmdSearch')?.addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('.cmd-box').forEach((box) => {
        let anyVisible = false;
        box.querySelectorAll('.cmd-chip').forEach((chip) => {
          const match = !q || chip.textContent.toLowerCase().includes(q) || (chip.dataset.cmd || '').toLowerCase().includes(q);
          chip.style.display = match ? '' : 'none';
          if (match) anyVisible = true;
        });
        box.style.display = anyVisible ? '' : 'none';
      });
    });

    document.querySelectorAll('.cmd-chip').forEach((chip) => {
      chip.addEventListener('click', async () => {
        const cmd = chip.dataset.cmd || '';
        try { await navigator.clipboard.writeText(cmd); } catch {}
        const t = document.getElementById('cmdToast');
        t.textContent = 'تم نسخ الأمر: ' + cmd;
        setTimeout(() => (t.textContent = ''), 1800);
      });
    });

    const f = document.getElementById('f');
    const phone = document.getElementById('phone');
    const privateModeToggle = document.getElementById('privateModeToggle');
    const btn = document.getElementById('btn');
    const out = document.getElementById('out');
    const codeBox = document.getElementById('codeBox');
    const codeVal = document.getElementById('codeVal');
    const copyBtn = document.getElementById('copyBtn');

    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(codeVal.textContent.replace(/-/g, '').trim());
        copyBtn.textContent = 'تم النسخ ✓';
        setTimeout(() => (copyBtn.textContent = 'نسخ الكود'), 1800);
      } catch {}
    };

    document.getElementById('checkSessBtn').onclick = async () => {
      const target = (phone.value || activePairPhone).trim().replace(/\\D/g, '');
      if (!target) return (out.textContent = 'اكتب رقمك أولاً');
      try {
        const r = await fetch('/api/session-status?phone=' + encodeURIComponent(target));
        const d = await r.json();
        out.textContent = 'حالة الحساب (' + (d.maskedPhone || '***') + '): ' + (d.status || 'offline');
      } catch {
        out.textContent = 'تعذر فحص الحالة';
      }
    };

    f.onsubmit = async (e) => {
      e.preventDefault();
      btn.disabled = true;
      codeBox.style.display = 'none';
      clearInterval(ttlTimer);
      stopSessionPolling();
      activePairPhone = phone.value.trim();
      out.textContent = 'جاري توليد كود الربط...';
      try {
        const r = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phone.value,
            privateMode: Boolean(privateModeToggle?.checked),
            forceRestart: false
          })
        });
        const d = await r.json();
        if (d.code) {
          out.textContent = 'الكود جاهز:';
          codeVal.textContent = formatCode(d.code);
          codeBox.style.display = 'block';
          startCodeTtl(30);
          startSessionPolling(activePairPhone);
          refreshStats();
        } else {
          out.textContent = d.error || 'تعذر التوليد';
        }
      } catch {
        out.textContent = 'حدث خطأ في الاتصال بالسيرفر';
      } finally {
        btn.disabled = false;
      }
    };

  </script>
</body>
</html>`);
});

app.post('/api/pair', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkPairIpRateLimit(ip)) {
    return res.status(429).json({ error: 'طلبات كثيرة من نفس الشبكة، انتظر دقيقة' });
  }

  const phone = normalizePhoneInput(req.body?.phone);
  const privateMode = typeof req.body?.privateMode === 'boolean' ? req.body.privateMode : null;
  if (phone.length < 8 || phone.length > 15) {
    return res.status(400).json({ error: 'رقم غير صالح، اكتب الرقم بصيغة 010xxxxxxxx أو 2010xxxxxxxx' });
  }

  const currentEntry = sessions.get(phone);
  if (currentEntry?.status === 'open') {
    return res.status(200).json({ error: 'الرقم متصل بالفعل ولا يحتاج كود ربط جديد', state: 'open' });
  }

  const lastReq = pairCooldown.get(phone) || 0;
  if (Date.now() - lastReq < 12000) {
    return res.status(429).json({ error: 'انتظر بضع ثوانٍ قبل طلب كود جديد لنفس الرقم' });
  }
  pairCooldown.set(phone, Date.now());
  registerInstallerOwner(phone, privateMode);

  let responded = false;
  const finish = (status, payload) => {
    if (responded) return;
    responded = true;
    clearTimeout(timer);
    res.status(status).json(payload);
  };

  const timer = setTimeout(() => {
    finish(504, { error: 'انتهت مهلة توليد الكود، جرّب تاني' });
  }, 20000);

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
  setTimeout(() => {
    autoLoadSavedSessions().catch(() => {});
  }, 2500);
});

function gracefulShutdown(signal) {
  console.log('SHUTDOWN_SIGNAL:', signal);
  for (const timer of restartTimers.values()) clearTimeout(timer);
  restartTimers.clear();
  for (const entry of sessions.values()) {
    closeSocketSafely(entry?.sock);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref?.();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
