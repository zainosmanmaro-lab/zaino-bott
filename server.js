import express from 'express';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { createRequire } from 'module';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { handleExtraCommands, markMessageDeleted, handleGroupParticipantsEvent } from './extraCommands.js';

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

const sessions = new Map(); // cleanPhone -> { sock, status, code, updatedAt, retries, lastCode }
const startingLocks = new Map(); // cleanPhone -> Promise
const pairCooldown = new Map(); // cleanPhone -> timestamp
const ipRateMap = new Map(); // ip -> { count, resetAt }
const restartTimers = new Map(); // cleanPhone -> Timeout
const aiChatSessions = new Map(); // `${cleanPhone}:${jid}` -> { active, history, lastTouch }
const recentBotTexts = new Map(); // `${cleanPhone}:${jid}` -> { list, lastTouch }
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
  let curr = msg;
  for (let i = 0; i < 5 && curr; i++) {
    if (curr.ephemeralMessage?.message) curr = curr.ephemeralMessage.message;
    else if (curr.viewOnceMessage?.message) curr = curr.viewOnceMessage.message;
    else if (curr.viewOnceMessageV2?.message) curr = curr.viewOnceMessageV2.message;
    else if (curr.viewOnceMessageV2Extension?.message) curr = curr.viewOnceMessageV2Extension.message;
    else break;
  }
  return curr;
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
              {
                role: 'system',
                content: ZAINO_SYSTEM_PROMPT,
              },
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
  try { sock.ev?.removeAllListeners?.('creds.update'); } catch {}
  try { sock.ws?.close?.(); } catch {}
  try { sock.end?.(undefined); } catch {}
}

function scheduleSessionRestart(cleanPhone, delayMs = 4500, reasonCode = '') {
  if (restartTimers.has(cleanPhone)) return;
  console.log(`SAFE_RESTART_QUEUED: ${cleanPhone} code=${reasonCode || 'none'} in ${delayMs}ms`);
  const timer = setTimeout(() => {
    restartTimers.delete(cleanPhone);
    startUserSession(cleanPhone, { forceRestart: true }).catch((err) => {
      console.error('SAFE_RESTART_ERR:', cleanPhone, err?.message || err);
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

    sock.ev.on('group-participants.update', async (ev) => {
      try { await handleGroupParticipantsEvent(sock, ev); } catch {}
    });

    attachBotEvents(sock, cleanPhone);

    // SERVER_DIRECT_PING
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      const m = messages?.[0];
      if (!m?.key) return;
      const jid = m.key.remoteJid || '';
      const txt = getTextFromMessage(m);
      if (!txt) return;

      const chatKey = `${cleanPhone}:${jid}`;
      if (isEchoFromBot(chatKey, m, txt)) return;

      console.log('INCOMING_MSG:', cleanPhone, jid, m.key.fromMe ? 'FROM_ME' : 'INCOMING', JSON.stringify(txt));

      const normTxt = normalizeCmdText(txt);
      const session = getAiSession(chatKey);

      const sayMatch = normTxt.match(/^\.قول(?:\s+([\s\S]+))?$/i);
      if (sayMatch) {
        const phrase = (sayMatch[1] || '').trim();
        if (!phrase) {
          await sendBotReply(sock, cleanPhone, jid, 'اكتب الكلام بعد الأمر، مثال: .قول انت عبيط ولا اي', m);
          return;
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
          console.error('SAY_TTS_ERR:', cleanPhone, jid, err?.message || err);
          await sendBotReply(sock, cleanPhone, jid, `معلش الصوت وقع لحظة، بس رسالتك: ${phrase.slice(0, 220)}`, m);
        }
        return;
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
        return;
      }

      if (normTxt === '.شات اقفل') {
        session.active = false;
        session.history = [];
        await sendBotReply(sock, cleanPhone, jid, 'تمام، قفلت الشات. اكتب .ai أو .شات افتح وقت ما تحب.', m);
        return;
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
        return;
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
          return;
        }

        session.history.push({ role: 'user', content: prompt.slice(0, 1500) });
        session.history = session.history.slice(-8);

        try {
          const reply = await askGroqChat(session.history);
          session.history.push({ role: 'assistant', content: reply.slice(0, 1500) });
          session.history = session.history.slice(-8);
          console.log('EXTRA_CMD_OK:', cleanPhone, jid, '.ai');
          await sendBotReply(sock, cleanPhone, jid, reply, m);
        } catch (err) {
          const msg = err?.message || String(err);
          console.error('GROQ_AI_ERROR:', cleanPhone, jid, msg);
          const userMsg =
            msg === 'MISSING_GROQ_API_KEY'
              ? 'مفتاح GROQ_API_KEY مش متظبط في Railway.'
              : 'حصلت مشكلة لحظية في الرد، جرب تاني.';
          await sendBotReply(sock, cleanPhone, jid, userMsg, m);
        }
        return;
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
          console.error('GROQ_AI_ERROR:', cleanPhone, jid, msg);
          await sendBotReply(sock, cleanPhone, jid, 'حصلت مشكلة لحظية في الرد، جرب تاني.', m);
        }
        return;
      }

      if (txt === 'اوامر' || txt === '.اوامر') {
        await sendBotReply(sock, cleanPhone, jid, 'الأوامر التجريبية شغالة:\n- .قول <نص>\n- ping\n- اوامر\n- معلومات', m);
        return;
      }
      if (txt === 'معلومات') {
        await sendBotReply(sock, cleanPhone, jid, 'البوت شغال على ' + cleanPhone, m);
        return;
      }
      try {
        if (await handleExtraCommands({ sock, m, jid, txt, cleanPhone })) return;
      } catch (e) {
        console.error('EXTRA_CMD_ERR:', e?.message || e);
      }
      if (['ping', '!ping', '.بوت'].includes(txt)) {
        await sendBotReply(sock, cleanPhone, jid, 'DIRECT_OK ✅ ' + txt, m);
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
      console.log('CONN_UPDATE:', cleanPhone, connection, statusCode);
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
          console.warn('SESSION_LOGGED_OUT:', cleanPhone);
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
      if (sessions.get(phone)?.status === 'open' || startingLocks.has(phone)) continue;

      console.log('AUTO_LOAD_SESSION:', phone);
      await startUserSession(phone, { forceRestart: true }).catch((err) => {
        console.error('AUTO_LOAD_ERR:', phone, err?.message || err);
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

// مراقبة صحة الجلسات كل 45 ثانية لإعادة تنشيط أي جلسة عالقة في connecting
setInterval(() => {
  const now = Date.now();
  for (const [phone, entry] of sessions.entries()) {
    if (entry.status === 'connecting' && now - (entry.updatedAt || 0) > 90 * 1000) {
      console.warn('STALE_CONNECTING_RECOVERY:', phone);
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
  const cleanPhone = normalizePhoneInput(req.query?.phone);
  if (!cleanPhone) return res.status(400).json({ error: 'رقم غير صالح' });
  const entry = sessions.get(cleanPhone);
  if (!entry) return res.json({ phone: cleanPhone, status: 'offline', code: null });
  return res.json({
    phone: cleanPhone,
    status: entry.status,
    code: entry.code,
    lastCode: entry.lastCode || null,
    retries: entry.retries || 0,
    updatedAt: entry.updatedAt,
  });
});

app.post('/api/session/action', async (req, res) => {
  const cleanPhone = normalizePhoneInput(req.body?.phone);
  const action = String(req.body?.action || '');

  if (action === 'autoload') {
    const count = await autoLoadSavedSessions();
    return res.json({ ok: true, status: 'autoloaded', count });
  }

  if (!cleanPhone) return res.status(400).json({ error: 'رقم غير صالح' });

  const existing = sessions.get(cleanPhone);
  const authDir = path.join(sessionsDir, cleanPhone);

  if (action === 'restart') {
    await startUserSession(cleanPhone, { forceRestart: true }).catch(() => {});
    return res.json({ ok: true, status: 'restarting' });
  }
  if (action === 'logout') {
    if (restartTimers.has(cleanPhone)) {
      clearTimeout(restartTimers.get(cleanPhone));
      restartTimers.delete(cleanPhone);
    }
    if (existing?.sock) {
      closeSocketSafely(existing.sock);
    }
    sessions.delete(cleanPhone);
    fs.rmSync(authDir, { recursive: true, force: true });
    return res.json({ ok: true, status: 'logged_out' });
  }
  return res.status(400).json({ error: 'إجراء غير معروف' });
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
  <title>𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋 — LED PRO MAX</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root{
      --bg:#030104;
      --panel:rgba(14, 5, 11, 0.92);
      --border:rgba(245, 208, 97, 0.56);
      --crimson:#ff2e4c;
      --gold:#f5d061;
      --neon-cyan:#22d3ee;
      --neon-violet:#a855f7;
      --neon-emerald:#10b981;
      --text:#fff7ed;
      --muted:#e9d1d6;
    }
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{
      margin:0;min-height:100vh;font-family:'Cairo',system-ui,sans-serif;color:var(--text);
      background:
        radial-gradient(ellipse at 50% -10%, rgba(255,46,76,0.48), transparent 52%),
        radial-gradient(circle at 8% 32%, rgba(168,85,247,0.25), transparent 44%),
        radial-gradient(circle at 92% 48%, rgba(34,211,238,0.18), transparent 44%),
        radial-gradient(circle at 85% 84%, rgba(245,208,97,0.22), transparent 52%),
        var(--bg);
      padding:14px 13px 116px;overflow-x:hidden;
    }
    body::before{
      content:'';position:fixed;inset:0;pointer-events:none;z-index:0;
      background-image:
        linear-gradient(rgba(245,208,97,0.035) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,46,76,0.045) 1px, transparent 1px);
      background-size:24px 24px;
    }
    .wrap{position:relative;z-index:1;width:100%;max-width:565px;margin:0 auto}

    .led-rail{
      height:4.5px;border-radius:999px;margin-bottom:10px;
      background:linear-gradient(90deg, #ff2e4c, #f5d061, #10b981, #22d3ee, #a855f7, #ff2e4c);
      background-size:240% 100%;
      animation:ledFlow 3.8s linear infinite;
      box-shadow:0 0 20px rgba(255,46,76,0.75), 0 0 30px rgba(34,211,238,0.45);
    }
    @keyframes ledFlow{0%{background-position:0% 50%}100%{background-position:240% 50%}}

    .ticker{
      overflow:hidden;white-space:nowrap;
      background:linear-gradient(90deg, rgba(127,29,29,0.85), rgba(88,28,135,0.46), rgba(245,208,97,0.25), rgba(127,29,29,0.85));
      border:1px solid rgba(245,208,97,0.78);border-radius:999px;
      padding:8px 14px;margin-bottom:12px;
      box-shadow:0 0 28px rgba(255,46,76,0.38), inset 0 0 14px rgba(34,211,238,0.18);
    }
    .ticker-track{display:inline-block;padding-right:100%;animation:marquee 11s linear infinite;font-size:12.5px;font-weight:900;color:#fef08a;text-shadow:0 0 12px rgba(255,46,76,0.85)}
    @keyframes marquee{0%{transform:translateX(0)}100%{transform:translateX(100%)}}

    .topbar{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      background:var(--panel);border:1px solid var(--border);border-radius:20px;
      padding:10px 14px;backdrop-filter:blur(18px);margin-bottom:14px;
      box-shadow:0 14px 40px rgba(0,0,0,0.86), 0 0 22px rgba(168,85,247,0.16);
    }
    .live-pill{
      display:inline-flex;align-items:center;gap:6px;
      background:linear-gradient(135deg, rgba(153,27,27,0.82), rgba(88,28,135,0.68));
      border:1px solid rgba(16,185,129,0.68);
      color:#a7f3d0;font-size:11.5px;font-weight:900;padding:5px 12px;border-radius:999px;
      box-shadow:0 0 16px rgba(16,185,129,0.28);
    }
    .live-dot{
      width:8px;height:8px;border-radius:50%;background:#10b981;
      box-shadow:0 0 10px #10b981;animation:pulseDot 1.3s ease-in-out infinite;
    }
    @keyframes pulseDot{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.35);opacity:0.55}}
    .brand-mini{display:flex;align-items:center;gap:10px;text-align:right}
    .brand-mini strong{display:block;font-size:14.5px;color:#fde047;line-height:1.15;text-shadow:0 0 10px rgba(245,208,97,0.4)}
    .brand-mini span{display:block;font-size:10px;color:#67e8f9;letter-spacing:1.3px;font-weight:800}
    .avatar{
      width:50px;height:50px;border-radius:50%;overflow:hidden;
      border:2px solid var(--gold);
      box-shadow:0 0 18px rgba(245,208,97,0.5), 0 0 28px rgba(255,46,76,0.35);
      background:linear-gradient(135deg,#7f1d1d,#14080c);
      display:grid;place-items:center;color:#fde047;font-weight:900;flex-shrink:0;
    }
    .avatar img{width:100%;height:100%;object-fit:cover;object-position:center 20%;display:block}

    .card{
      position:relative;background:var(--panel);border:1px solid transparent;border-radius:24px;
      padding:20px 18px;backdrop-filter:blur(20px);margin-bottom:15px;
      box-shadow:0 26px 70px rgba(0,0,0,0.92), inset 0 1px 0 rgba(255,224,130,0.2);
      background-clip:padding-box;
    }
    .card::before{
      content:'';position:absolute;inset:-1.5px;border-radius:25px;z-index:-1;
      background:linear-gradient(135deg, rgba(255,46,76,0.78), rgba(245,208,97,0.72), rgba(168,85,247,0.58), rgba(34,211,238,0.52));
      opacity:0.82;
    }

    .hero-art{
      width:100%;aspect-ratio:16/10;border-radius:18px;overflow:hidden;
      border:1.5px solid rgba(245,208,97,0.72);margin-bottom:14px;
      background:
        linear-gradient(180deg, rgba(3,1,4,0.12) 0%, rgba(3,1,4,0.94) 100%),
        url('/assets/banner.jpg'),
        url('/assets/bg.jpg');
      background-size:cover;background-position:center 22%;
      position:relative;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding:14px;
      box-shadow:0 18px 46px rgba(0,0,0,0.85), 0 0 28px rgba(255,46,76,0.28);
    }
    .hero-badge{
      background:rgba(5,4,8,0.9);border:1px solid rgba(34,211,238,0.72);
      color:#67e8f9;font-size:11.5px;font-weight:900;padding:5px 12px;border-radius:999px;
      box-shadow:0 0 14px rgba(34,211,238,0.28);
    }
    .slot-badge{
      background:rgba(127,29,29,0.9);border:1px solid rgba(245,208,97,0.75);
      color:#fef08a;font-size:11.5px;font-weight:900;padding:5px 11px;border-radius:999px;direction:ltr;
    }
    .crown-title{
      display:flex;align-items:center;justify-content:center;gap:8px;margin:0;
      font-size:22px;font-weight:900;white-space:pre-wrap;
      background:linear-gradient(180deg, #fff8cc 0%, #f59e0b 45%, #ff2e4c 100%);
      -webkit-background-clip:text;-webkit-text-fill-color:transparent;
    }
    .subtitle{margin:6px 0 14px;text-align:center;font-size:13px;color:var(--muted)}

    .guard-strip{
      display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-bottom:12px;
    }
    .guard-chip{
      font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px;
      background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.52);color:#a7f3d0;
    }
    .guard-chip.warn{
      background:rgba(245,158,11,0.16);border:1px solid rgba(245,208,97,0.58);color:#fde047;
    }

    .cta-main{
      position:relative;overflow:hidden;width:100%;padding:14px 16px;
      border:1px solid rgba(253,224,71,0.88);border-radius:16px;
      font-family:inherit;font-size:16px;font-weight:900;cursor:pointer;color:#1a0704;
      background:linear-gradient(135deg, #fef08a 0%, #f59e0b 42%, #ff2e4c 100%);
      box-shadow:0 14px 36px rgba(255,46,76,0.45), 0 0 22px rgba(245,208,97,0.28);
    }
    .cta-main::after{
      content:'';position:absolute;top:0;left:-120%;width:58%;height:100%;
      background:linear-gradient(90deg,transparent,rgba(255,255,255,0.48),transparent);
      animation:shimmer 2.6s infinite;
    }
    @keyframes shimmer{0%{left:-120%}60%,100%{left:165%}}

    .btn-row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
    .cta-sec{
      width:100%;padding:11px 10px;border-radius:14px;
      border:1px solid rgba(168,85,247,0.58);
      background:linear-gradient(135deg, rgba(153,27,27,0.68), rgba(46,16,101,0.72));
      color:#fef2f2;font-family:inherit;font-size:12.5px;font-weight:800;cursor:pointer;
      box-shadow:0 6px 18px rgba(0,0,0,0.45);
    }

    .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}
    .stat{
      background:var(--panel);border:1px solid rgba(245,208,97,0.48);border-radius:18px;
      padding:12px 6px;text-align:center;
      box-shadow:0 12px 28px rgba(0,0,0,0.75), 0 0 18px rgba(34,211,238,0.1);
    }
    .stat .val{font-size:17px;font-weight:900;color:#67e8f9;direction:ltr;text-shadow:0 0 12px rgba(34,211,238,0.4)}
    .stat .lbl{font-size:10.5px;color:var(--muted);margin-top:3px}

    .section-title{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      margin:0 0 12px;font-size:15.5px;font-weight:900;color:#fde047;
    }
    .vip-tag{
      font-size:10.5px;padding:3px 9px;border-radius:999px;
      background:linear-gradient(135deg, rgba(255,46,76,0.34), rgba(168,85,247,0.32));
      border:1px solid rgba(34,211,238,0.55);color:#e0f2fe;
    }

    .tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}
    .tab-btn{
      padding:10px;border-radius:13px;border:1px solid rgba(245,208,97,0.42);
      background:rgba(12,4,10,0.88);color:#fecaca;font-family:inherit;font-weight:800;cursor:pointer;
    }
    .tab-btn.active{
      background:linear-gradient(135deg,rgba(255,46,76,0.62),rgba(168,85,247,0.45));
      color:#fef08a;border-color:#fde047;
    }
    .media-results{margin-top:12px;display:grid;gap:8px}
    .track-item{
      display:flex;align-items:center;gap:10px;padding:9px;border-radius:14px;
      background:rgba(8,3,8,0.92);border:1px solid rgba(34,211,238,0.35);
    }
    .track-item img{width:46px;height:46px;border-radius:10px;object-fit:cover;flex-shrink:0}
    .track-meta{flex:1;min-width:0;text-align:right}
    .track-meta strong{display:block;font-size:12.5px;color:#fde047;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .track-meta span{display:block;font-size:11px;color:var(--muted)}
    .track-dl{
      padding:6px 10px;border-radius:10px;border:1px solid rgba(245,208,97,0.65);
      background:rgba(153,27,27,0.65);color:#fff;font-size:11.5px;font-weight:800;text-decoration:none;
    }

    .cmd-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
    .cmd-box{
      background:rgba(8,3,9,0.92);border:1px solid rgba(168,85,247,0.42);
      border-radius:17px;padding:12px;
    }
    .cmd-box h3{margin:0 0 8px;font-size:13.5px;color:#67e8f9;border-bottom:1px solid rgba(245,208,97,0.24);padding-bottom:5px}
    .cmd-list{display:flex;flex-wrap:wrap;gap:6px}
    .cmd-chip{
      background:rgba(127,29,29,0.45);border:1px solid rgba(245,208,97,0.48);
      color:#fef3c7;font-size:11.5px;font-weight:700;padding:4px 8px;border-radius:9px;
      cursor:pointer;font-family:inherit;
    }
    .cmd-chip:active{transform:scale(0.95)}

    label{display:block;font-size:12.5px;font-weight:800;color:#fde047;margin-bottom:6px}
    input,select{
      width:100%;padding:12px 14px;border-radius:14px;background:rgba(6,3,8,0.96);
      color:#fff;border:1px solid rgba(245,208,97,0.52);font-size:15px;
      font-family:inherit;outline:none;
    }
    #phone,#ownerPhone{direction:ltr;text-align:center}
    input:focus,select:focus{border-color:#22d3ee;box-shadow:0 0 0 3px rgba(34,211,238,0.24)}
    .quick-opts{display:grid;grid-template-columns:1fr auto;gap:8px;margin-top:8px;align-items:center}
    .toggle-pill{
      display:flex;align-items:center;gap:6px;padding:10px 12px;border-radius:14px;
      background:rgba(12,4,10,0.95);border:1px solid rgba(34,211,238,0.45);
      font-size:12px;font-weight:800;color:#e0f2fe;cursor:pointer;
    }
    .toggle-pill input{width:auto;margin:0}
    .session-actions{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px}
    .sess-btn{
      padding:9px 6px;border-radius:12px;border:1px solid rgba(245,208,97,0.48);
      background:rgba(20,7,18,0.92);color:#fef08a;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer;
    }
    .sess-btn.danger{border-color:rgba(255,46,76,0.72);color:#fecaca}
    .terminal-box{
      margin-top:12px;padding:10px 12px;border-radius:14px;
      background:#050207;border:1px solid rgba(168,85,247,0.48);
      font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;
      color:#67e8f9;direction:ltr;text-align:left;max-height:130px;overflow:auto;
      line-height:1.55;
    }
    .status{margin-top:12px;min-height:20px;text-align:center;font-size:13px;color:#fde047}
    .code-box{
      display:none;margin-top:10px;padding:16px;border-radius:16px;
      background:rgba(8,3,9,0.97);border:1.5px dashed rgba(34,211,238,0.85);text-align:center;
      box-shadow:0 0 24px rgba(34,211,238,0.2);
    }
    .code{font-size:29px;font-weight:900;letter-spacing:5px;color:#fde047;direction:ltr;user-select:all}
    .ttl{margin-top:6px;font-size:12px;color:#fca5a5;font-weight:700}
    .copy-btn{
      margin-top:10px;width:100%;padding:10px 14px;border-radius:12px;
      border:1px solid rgba(34,211,238,0.72);background:rgba(88,28,135,0.48);
      color:#e0f2fe;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer;
    }

    .guide-sheet{
      background:rgba(8,3,8,0.92);border:1px solid rgba(245,208,97,0.48);
      border-radius:18px;padding:15px;font-size:13.5px;line-height:1.95;color:#fef2f2;
      white-space:pre-line;
    }

    .channel-box{
      background:linear-gradient(135deg, rgba(153,27,27,0.55), rgba(46,16,101,0.52), rgba(16,7,11,0.97));
      border:1px solid rgba(245,208,97,0.58);border-radius:18px;padding:14px;
      font-size:12.5px;color:#fef2f2;line-height:1.65;
    }
    .channel-box a{display:inline-block;margin-top:6px;color:#67e8f9;font-weight:800;text-decoration:none;word-break:break-all}

    .dock{
      position:fixed;bottom:12px;left:50%;transform:translateX(-50%);
      width:calc(100% - 24px);max-width:545px;z-index:20;
      display:grid;grid-template-columns:repeat(5,1fr);gap:4px;
      background:rgba(12,4,10,0.97);border:1px solid rgba(245,208,97,0.58);
      border-radius:21px;padding:7px;backdrop-filter:blur(18px);
      box-shadow:0 18px 45px rgba(0,0,0,0.95), 0 0 24px rgba(255,46,76,0.22);
    }
    .dock a,.dock button{
      text-decoration:none;border:0;background:transparent;font-family:inherit;cursor:pointer;
      color:#fecaca;font-size:10.5px;font-weight:800;text-align:center;padding:8px 2px;border-radius:13px;
    }
    .dock a.active{
      background:linear-gradient(135deg,rgba(255,46,76,0.6),rgba(168,85,247,0.42));
      color:#fde047;border:1px solid rgba(34,211,238,0.6);
    }
    @media (max-width:480px){.cmd-grid,.btn-row,.quick-opts,.session-actions{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="led-rail"></div>
    <div class="ticker">
      <div class="ticker-track">👑 زينو ءلل مجاال بيمسي عليكو • ZAINO BOT LED PRO MAX • 440 CONFLICT SHIELD • AUTO-LOAD • VIP EDITION • 👑</div>
    </div>

    <div class="topbar">
      <div class="live-pill"><span class="live-dot"></span><span id="pingPill">ONLINE • --ms</span></div>
      <div class="brand-mini">
        <div class="avatar"><img src="/assets/banner.jpg" alt="ZAINO" onerror="this.onerror=null;this.src='/assets/bg.jpg';"></div>
        <div>
          <strong>𝒁𝑨𝑰𝑵𝑶 𝑩𝑶𝑻</strong>
          <span>NEON • BLACK • RED • GOLD</span>
        </div>
      </div>
    </div>

    <section id="home" class="card">
      <div class="hero-art">
        <span class="hero-badge">⚡ ZAINO LED PRO MAX</span>
        <span id="slotBadge" class="slot-badge">0 / ${MAX_ACTIVE_SESSIONS}</span>
      </div>
      <h1 class="crown-title">👑 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋</h1>
      <p class="subtitle">زينو ءلل مجاال بيمسي عليكو — حماية كاملة من فصل 440 واستعادة تلقائية للجلسات.</p>
      <div class="guard-strip">
        <span class="guard-chip">🛡️ 440 Lock Active</span>
        <span class="guard-chip">♻️ Auto-Load Ready</span>
        <span id="openChip" class="guard-chip warn">OPEN: 0 • 440: 0</span>
      </div>
      <button class="cta-main" type="button" onclick="goPair()">👑 ابدأ التنصيب الآن</button>
      <div class="btn-row">
        <button class="cta-sec" type="button" onclick="document.getElementById('media').scrollIntoView({behavior:'smooth'})">🎵 تحميل أغاني</button>
        <button class="cta-sec" type="button" onclick="document.getElementById('commands').scrollIntoView({behavior:'smooth'})">📜 الأوامر</button>
        <button class="cta-sec" type="button" onclick="openGuide()">📖 شرح التنصيب</button>
      </div>
    </section>

    <div class="stats">
      <div class="stat">
        <div id="pingStat" class="val">--ms</div>
        <div class="lbl">سرعة البنج</div>
      </div>
      <div class="stat">
        <div id="uptimeStat" class="val">24/7</div>
        <div class="lbl">مدة التشغيل</div>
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
          <input id="ownerPhone" placeholder="رقم مالك إضافي لـ .بوت خاص (اختياري)">
          <label class="toggle-pill"><input id="privateModeToggle" type="checkbox"> وضع خاص</label>
        </div>
        <button id="btn" class="cta-main" style="margin-top:10px" type="submit">توليد كود الربط</button>
      </form>
      <div class="session-actions">
        <button id="checkSessBtn" class="sess-btn" type="button">📡 فحص الجلسة</button>
        <button id="autoloadBtn" class="sess-btn" type="button">♻️ استعادة الكل</button>
        <button id="restartSessBtn" class="sess-btn" type="button">🔄 إعادة تشغيل</button>
        <button id="logoutSessBtn" class="sess-btn danger" type="button">🗑️ فصل وحذف</button>
      </div>
      <div id="out" class="status"></div>
      <div id="codeBox" class="code-box">
        <div id="codeVal" class="code"></div>
        <div id="ttlText" class="ttl"></div>
        <button id="copyBtn" type="button" class="copy-btn">نسخ الكود</button>
      </div>
      <div id="termLog" class="terminal-box">[ZAINO LED] 440 Conflict Shield + Watchdog Armed...</div>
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
      <a href="https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R" target="_blank" rel="noopener">https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R</a>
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
    let pollTimer = null;
    let activePairPhone = '';

    function pushTermLog(line) {
      const el = document.getElementById('termLog');
      if (!el) return;
      const stamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
      const rows = el.textContent.split('\\n').slice(-9);
      rows.push('[' + stamp + '] ' + line);
      el.textContent = rows.join('\\n');
      el.scrollTop = el.scrollHeight;
    }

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
            pushTermLog('Session OPEN for ' + d.phone);
            refreshStats();
          } else if (d.status === 'conflict_440_backoff') {
            pushTermLog('440 Conflict Shield backing off (retry #' + d.retries + ')');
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
        if (pill) pill.textContent = 'ONLINE • ' + ms + 'ms';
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
    const ownerPhone = document.getElementById('ownerPhone');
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
        pushTermLog('Pairing code copied to clipboard.');
        setTimeout(() => (copyBtn.textContent = 'نسخ الكود'), 1800);
      } catch {}
    };

    document.getElementById('checkSessBtn').onclick = async () => {
      const target = (phone.value || activePairPhone).trim().replace(/\\D/g, '');
      if (!target) return (out.textContent = 'اكتب الرقم أولاً');
      try {
        const r = await fetch('/api/session-status?phone=' + encodeURIComponent(target));
        const d = await r.json();
        out.textContent = 'حالة الجلسة: ' + (d.status || 'offline');
        pushTermLog('Status ' + target + ': ' + d.status + ' (retries=' + (d.retries || 0) + ')');
      } catch {
        out.textContent = 'تعذر فحص الحالة';
      }
    };

    document.getElementById('autoloadBtn').onclick = async () => {
      out.textContent = 'جاري استعادة الجلسات المحفوظة...';
      pushTermLog('Triggering safe Auto-Load...');
      try {
        const r = await fetch('/api/session/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'autoload' })
        });
        const d = await r.json().catch(() => ({}));
        out.textContent = r.ok ? ('تم فحص واستعادة ' + (d.count || 0) + ' جلسة ✅') : (d.error || 'فشل الاستعادة');
        pushTermLog('Auto-Load finished: ' + (d.count || 0) + ' sessions');
        refreshStats();
      } catch {
        out.textContent = 'تعذر الاستعادة';
      }
    };

    document.getElementById('restartSessBtn').onclick = async () => {
      const target = (phone.value || activePairPhone).trim();
      if (!target) return (out.textContent = 'اكتب الرقم أولاً');
      out.textContent = 'جاري إعادة تشغيل الجلسة...';
      pushTermLog('Restarting session for ' + target + '...');
      const r = await fetch('/api/session/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: target, action: 'restart' })
      });
      const d = await r.json().catch(() => ({}));
      out.textContent = r.ok ? 'تم بدء إعادة التشغيل ✅' : (d.error || 'فشل الإجراء');
      startSessionPolling(target);
    };

    document.getElementById('logoutSessBtn').onclick = async () => {
      const target = (phone.value || activePairPhone).trim();
      if (!target) return (out.textContent = 'اكتب الرقم أولاً');
      stopSessionPolling();
      clearInterval(ttlTimer);
      codeBox.style.display = 'none';
      out.textContent = 'جاري فصل وحذف الجلسة...';
      pushTermLog('Logging out session ' + target + '...');
      const r = await fetch('/api/session/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: target, action: 'logout' })
      });
      const d = await r.json().catch(() => ({}));
      out.textContent = r.ok ? 'تم فصل الجلسة وحذفها ✅' : (d.error || 'فشل الإجراء');
      refreshStats();
    };

    f.onsubmit = async (e) => {
      e.preventDefault();
      btn.disabled = true;
      codeBox.style.display = 'none';
      clearInterval(ttlTimer);
      stopSessionPolling();
      activePairPhone = phone.value.trim();
      out.textContent = 'جاري توليد كود الربط...';
      pushTermLog('Requesting pairing code for ' + activePairPhone + '...');
      try {
        const r = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phone.value,
            ownerPhone: ownerPhone?.value || '',
            privateMode: Boolean(privateModeToggle?.checked),
            forceRestart: true
          })
        });
        const d = await r.json();
        if (d.code) {
          out.textContent = 'الكود جاهز:';
          codeVal.textContent = formatCode(d.code);
          codeBox.style.display = 'block';
          startCodeTtl(30);
          startSessionPolling(activePairPhone);
          pushTermLog('Code ready (' + d.state + ') • TTL 30s • Polling...');
          refreshStats();
        } else {
          out.textContent = d.error || 'تعذر التوليد';
          pushTermLog('ERR: ' + (d.error || 'failed'));
        }
      } catch {
        out.textContent = 'حدث خطأ في الاتصال بالسيرفر';
        pushTermLog('ERR: network failure');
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
  const ownerPhone = normalizePhoneInput(req.body?.ownerPhone);
  const privateMode = typeof req.body?.privateMode === 'boolean' ? req.body.privateMode : null;
  const forceRestart = Boolean(req.body?.forceRestart);
  if (phone.length < 8 || phone.length > 15) {
    return res.status(400).json({ error: 'رقم غير صالح، اكتب الرقم بصيغة 010xxxxxxxx أو 2010xxxxxxxx' });
  }

  const lastReq = pairCooldown.get(phone) || 0;
  if (Date.now() - lastReq < 12000) {
    return res.status(429).json({ error: 'انتظر بضع ثوانٍ قبل طلب كود جديد لنفس الرقم' });
  }
  pairCooldown.set(phone, Date.now());
  registerInstallerOwner(phone, privateMode);
  if (ownerPhone.length >= 8) {
    registerInstallerOwner(ownerPhone);
  }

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
      forceRestart,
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
