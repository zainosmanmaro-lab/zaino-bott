import express from 'express';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { createRequire } from 'module';
import { handleExtraCommands, markMessageDeleted, handleGroupParticipantsEvent } from './extraCommands.js';

const require = createRequire(import.meta.url);
const { attachBotEvents } = require('./botHandler.js');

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

app.get('/assets/bg.jpg', (_req, res) => {
  const found = bgCandidates.find((c) => fs.existsSync(c.file));
  if (!found) return res.status(404).end();
  res.type(found.mime);
  fs.createReadStream(found.file).pipe(res);
});

const sessions = new Map(); // cleanPhone -> { sock, status, code, updatedAt }
const pairCooldown = new Map(); // cleanPhone -> timestamp
const aiChatSessions = new Map(); // `${cleanPhone}:${jid}` -> { active, history }
const recentBotTexts = new Map(); // `${cleanPhone}:${jid}` -> Set/Array of recent normalized bot texts
const sessionsDir = path.resolve('./sessions');
fs.mkdirSync(sessionsDir, { recursive: true });

const MAX_ACTIVE_SESSIONS = Number(process.env.MAX_SESSIONS || 25);

let cachedGroqModels = { list: [], expiresAt: 0 };

function countSavedSessions() {
  try {
    const dirs = fs.readdirSync(sessionsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    return Math.max(sessions.size, dirs.length);
  } catch {
    return sessions.size;
  }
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
  const arr = recentBotTexts.get(key) || [];
  arr.push(clean);
  recentBotTexts.set(key, arr.slice(-25));
}

function isEchoFromBot(key, m, txt) {
  if (!m?.key?.fromMe) return false;
  if (txt.includes(BOT_HEADER) || txt.includes(BOT_FOOTER)) return true;
  if (txt.startsWith('DIRECT_OK')) return true;
  const norm = normalizeCmdText(txt).slice(0, 300);
  const arr = recentBotTexts.get(key) || [];
  return arr.includes(norm);
}

async function sendBotReply(sock, cleanPhone, jid, text, quoted) {
  rememberBotText(`${cleanPhone}:${jid}`, text);
  return sock.sendMessage(jid, { text }, quoted ? { quoted } : undefined).catch(() => {});
}

function getAiSession(key) {
  if (!aiChatSessions.has(key)) {
    aiChatSessions.set(key, { active: false, history: [] });
  }
  return aiChatSessions.get(key);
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

async function startUserSession(phone, { forceRestart = false, onCode } = {}) {
  const cleanPhone = String(phone).replace(/\D/g, '');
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

  if (existing?.sock) {
    try { existing.sock.end(undefined); } catch {}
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
  });

  attachChannelHook(sock);

  const entry = { sock, status: 'connecting', code: null, updatedAt: Date.now() };
  sessions.set(cleanPhone, entry);

  sock.ev.on('creds.update', saveCreds);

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
      await sendBotReply(sock, cleanPhone, jid, 'الأوامر التجريبية شغالة:\n- ping\n- اوامر\n- معلومات', m);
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
        onCode(formatted, null, 'pairing');
      } catch (e) {
        onCode(null, e?.message || 'فشل طلب كود الربط', 'error');
      }
    }, 2500);
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    const statusCode = lastDisconnect?.error?.output?.statusCode || '';
    console.log('CONN_UPDATE:', cleanPhone, connection, statusCode);

    if (connection === 'open') {
      entry.status = 'open';
      entry.code = null;
    } else if (connection === 'close') {
      sessions.delete(cleanPhone);
      if (statusCode === DisconnectReason.loggedOut) {
        fs.rmSync(authDir, { recursive: true, force: true });
      } else {
        setTimeout(() => startUserSession(cleanPhone), 3500);
      }
    }
  });

  return sock;
}

app.get('/health', (_req, res) => {
  res.json({ ok: true, activeSessions: sessions.size, maxSessions: MAX_ACTIVE_SESSIONS });
});

app.get('/api/stats', (_req, res) => {
  res.json({
    linkedAccounts: countSavedSessions(),
    activeSessions: sessions.size,
    uptimeLabel: '24/7',
    pairTimeLabel: '~10s',
  });
});

app.get('/', (_req, res) => {
  const initialLinked = countSavedSessions();
  res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&family=Cinzel:wght@700;900&display=swap" rel="stylesheet">
  <style>
    :root{
      --bg:#050507;
      --panel:rgba(14, 12, 17, 0.86);
      --border:rgba(212, 175, 55, 0.34);
      --gold:#f5d061;
      --crimson:#dc2626;
      --text:#f8fafc;
      --muted:#cbd5e1;
    }
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{
      margin:0;
      min-height:100vh;
      font-family:'Cairo',system-ui,sans-serif;
      color:var(--text);
      background:
        radial-gradient(circle at 50% 10%, rgba(220,38,38,0.22), transparent 45%),
        radial-gradient(circle at 50% 85%, rgba(212,175,55,0.16), transparent 52%),
        url('/assets/bg.jpg') center/cover no-repeat fixed,
        var(--bg);
      padding:16px 14px 96px;
      position:relative;
      overflow-x:hidden;
    }
    body::before{
      content:'';
      position:fixed;
      inset:0;
      background:linear-gradient(180deg, rgba(5,5,7,0.72) 0%, rgba(5,5,7,0.86) 55%, rgba(5,5,7,0.96) 100%);
      pointer-events:none;
      z-index:0;
    }
    .wrap{position:relative;z-index:1;width:100%;max-width:520px;margin:0 auto}

    .topbar{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      background:var(--panel);border:1px solid var(--border);border-radius:18px;
      padding:10px 14px;backdrop-filter:blur(14px);margin-bottom:14px;
    }
    .live-pill{
      display:inline-flex;align-items:center;gap:6px;
      background:rgba(20,83,45,0.55);border:1px solid rgba(74,222,128,0.45);
      color:#86efac;font-size:12px;font-weight:800;padding:5px 11px;border-radius:999px;
    }
    .dot{width:8px;height:8px;border-radius:50%;background:#4ade80;box-shadow:0 0 10px #4ade80}
    .brand-mini{display:flex;align-items:center;gap:10px;text-align:right}
    .brand-mini strong{display:block;font-size:13.5px;color:#fde047;line-height:1.2}
    .brand-mini span{display:block;font-size:10.5px;color:#fca5a5;letter-spacing:1.2px}
    .avatar{
      width:40px;height:40px;border-radius:50%;overflow:hidden;
      border:1.5px solid var(--gold);background:#141118;flex-shrink:0;
    }
    .avatar img{width:100%;height:100%;object-fit:cover}

    .card{
      background:var(--panel);border:1px solid var(--border);border-radius:22px;
      padding:20px 18px;backdrop-filter:blur(16px);margin-bottom:14px;
      box-shadow:0 20px 60px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.06);
    }
    .hero-art{
      width:100%;aspect-ratio:16/9;border-radius:16px;overflow:hidden;
      border:1px solid rgba(212,175,55,0.28);margin-bottom:14px;
      background:#09080c url('/assets/bg.jpg') center/cover no-repeat;
      position:relative;
    }
    .hero-art::after{
      content:'';position:absolute;inset:0;
      background:linear-gradient(180deg, transparent 40%, rgba(5,5,7,0.88) 100%);
    }
    h1{
      margin:0;text-align:center;font-size:20px;font-weight:900;white-space:pre-wrap;
      background:linear-gradient(180deg, #fff3b0 0%, #eab308 55%, #92400e 100%);
      -webkit-background-clip:text;-webkit-text-fill-color:transparent;
    }
    .subtitle{margin:6px 0 14px;text-align:center;font-size:13px;color:var(--muted)}

    .cta-main{
      width:100%;padding:14px 16px;border:0;border-radius:15px;
      font-family:inherit;font-size:16px;font-weight:900;cursor:pointer;
      color:#1a0f00;
      background:linear-gradient(135deg, #fde047 0%, #eab308 55%, #b45309 100%);
      box-shadow:0 12px 28px rgba(234,179,8,0.28);
    }
    .cta-sec{
      width:100%;margin-top:10px;padding:12px 16px;border-radius:14px;
      border:1px solid rgba(220,38,38,0.5);background:rgba(127,29,29,0.28);
      color:#fecaca;font-family:inherit;font-size:13.5px;font-weight:700;cursor:pointer;
    }

    .stats{
      display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px;
    }
    .stat{
      background:var(--panel);border:1px solid var(--border);border-radius:16px;
      padding:13px 8px;text-align:center;backdrop-filter:blur(12px);
    }
    .stat .val{font-size:20px;font-weight:900;color:#fde047;direction:ltr}
    .stat .lbl{font-size:11.5px;color:var(--muted);margin-top:3px}

    .section-title{
      display:flex;align-items:center;justify-content:space-between;
      margin:0 0 12px;font-size:15px;font-weight:900;color:#fde68a;
    }
    .cmd-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
    .cmd-box{
      background:rgba(5,5,7,0.72);border:1px solid rgba(212,175,55,0.22);
      border-radius:16px;padding:12px;
    }
    .cmd-box h3{margin:0 0 6px;font-size:13.5px;color:#fca5a5}
    .cmd-list{display:flex;flex-wrap:wrap;gap:6px}
    .cmd-chip{
      background:rgba(234,179,8,0.12);border:1px solid rgba(234,179,8,0.35);
      color:#fde047;font-size:12px;font-weight:700;padding:4px 9px;border-radius:9px;
      cursor:pointer;font-family:inherit;
    }
    .cmd-chip:active{transform:scale(0.96)}

    label{display:block;font-size:12.5px;font-weight:700;color:#fde68a;margin-bottom:6px}
    input{
      width:100%;padding:13px 14px;border-radius:14px;background:rgba(5,5,7,0.9);
      color:#fff;border:1px solid rgba(212,175,55,0.36);font-size:15.5px;
      font-family:inherit;direction:ltr;text-align:center;outline:none;
    }
    input:focus{border-color:var(--gold);box-shadow:0 0 0 3px rgba(245,208,97,0.2)}
    .status{margin-top:12px;min-height:20px;text-align:center;font-size:13px;color:#fde68a}
    .code-box{
      display:none;margin-top:10px;padding:15px;border-radius:16px;
      background:rgba(5,5,7,0.92);border:1px dashed rgba(245,208,97,0.65);text-align:center;
    }
    .code{font-size:28px;font-weight:900;letter-spacing:6px;color:#fde047;direction:ltr;user-select:all}
    .copy-btn{
      margin-top:10px;width:100%;padding:9px 14px;border-radius:11px;
      border:1px solid rgba(220,38,38,0.55);background:rgba(127,29,29,0.35);
      color:#fecaca;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;
    }

    .channel-box{
      background:linear-gradient(135deg, rgba(127,29,29,0.28), rgba(15,14,18,0.9));
      border:1px solid rgba(212,175,55,0.3);border-radius:18px;padding:14px;
      font-size:12.5px;color:#e2e8f0;line-height:1.65;
    }
    .channel-box a{display:inline-block;margin-top:6px;color:#fde047;font-weight:800;text-decoration:none;word-break:break-all}

    .dock{
      position:fixed;bottom:12px;left:50%;transform:translateX(-50%);
      width:calc(100% - 24px);max-width:500px;z-index:20;
      display:grid;grid-template-columns:repeat(4,1fr);gap:6px;
      background:rgba(12,11,15,0.92);border:1px solid var(--border);
      border-radius:20px;padding:8px;backdrop-filter:blur(16px);
      box-shadow:0 16px 40px rgba(0,0,0,0.8);
    }
    .dock a{
      text-decoration:none;color:#cbd5e1;font-size:11.5px;font-weight:800;
      text-align:center;padding:8px 4px;border-radius:13px;
    }
    .dock a.active{background:rgba(234,179,8,0.18);color:#fde047;border:1px solid rgba(234,179,8,0.35)}
    @media (max-width:440px){.cmd-grid{grid-template-columns:1fr}}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <div class="live-pill"><span class="dot"></span> شغال</div>
      <div class="brand-mini">
        <div class="avatar"><img src="/assets/bg.jpg" alt="ZAINO"></div>
        <div>
          <strong>ZAINO BOT</strong>
          <span>DARK • POWER • CONTROL</span>
        </div>
      </div>
    </div>

    <section id="home" class="card">
      <div class="hero-art"></div>
      <h1>𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋</h1>
      <p class="subtitle">اربط حسابك بكود واحد، وابدأ تستخدم البوت في ثواني.</p>
      <button class="cta-main" type="button" onclick="goPair()">⚡ ابدأ التنصيب الآن</button>
      <button class="cta-sec" type="button" onclick="document.getElementById('commands').scrollIntoView({behavior:'smooth'})">📜 تصفح الأوامر السريعة</button>
    </section>

    <div class="stats">
      <div class="stat">
        <div class="val">~10s</div>
        <div class="lbl">وقت الربط</div>
      </div>
      <div class="stat">
        <div class="val">24/7</div>
        <div class="lbl">شغال</div>
      </div>
      <div class="stat">
        <div id="linkedCount" class="val">${initialLinked}</div>
        <div class="lbl">حساب اتربط</div>
      </div>
    </div>

    <section id="pair" class="card">
      <div class="section-title">
        <span>تنصيب البوت برقم الهاتف</span>
      </div>
      <p class="subtitle" style="text-align:right;margin-top:0">اكتب رقمك الدولي بدون أصفار بادئة أو + (مثال: 201012345678)، ثم أدخل الكود في <b>واتساب ← الأجهزة المرتبطة ← الربط برقم الهاتف</b>.</p>
      <form id="f">
        <label for="phone">رقم الواتساب الدولي</label>
        <input id="phone" placeholder="201012345678" required>
        <button id="btn" class="cta-main" type="submit">توليد كود الربط</button>
      </form>
      <div id="out" class="status"></div>
      <div id="codeBox" class="code-box">
        <div id="codeVal" class="code"></div>
        <button id="copyBtn" type="button" class="copy-btn">نسخ الكود</button>
      </div>
    </section>

    <section id="commands" class="card">
      <div class="section-title">
        <span>الأوامر (اضغط للنسخ)</span>
      </div>
      <div class="cmd-grid">
        <div class="cmd-box">
          <h3>التشغيل والحالة</h3>
          <div class="cmd-list">
            <button class="cmd-chip" type="button" data-cmd=".بوت">.بوت</button>
            <button class="cmd-chip" type="button" data-cmd="ping">ping</button>
            <button class="cmd-chip" type="button" data-cmd="معلومات">معلومات</button>
          </div>
        </div>
        <div class="cmd-box">
          <h3>الذكاء والقوائم</h3>
          <div class="cmd-list">
            <button class="cmd-chip" type="button" data-cmd=".اوامريي">.اوامريي</button>
            <button class="cmd-chip" type="button" data-cmd=".ai">.ai</button>
            <button class="cmd-chip" type="button" data-cmd=".شات افتح">.شات افتح</button>
            <button class="cmd-chip" type="button" data-cmd=".شات اقفل">.شات اقفل</button>
            <button class="cmd-chip" type="button" data-cmd=".اوامر">.اوامر</button>
            <button class="cmd-chip" type="button" data-cmd="اوامر">اوامر</button>
            <button class="cmd-chip" type="button" data-cmd="!ping">!ping</button>
          </div>
        </div>
      </div>
      <div id="cmdToast" class="status"></div>
    </section>

    <div class="channel-box">
      <div>Follow the 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋 channel on WhatsApp:</div>
      <a href="https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R" target="_blank" rel="noopener">https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R</a>
    </div>
  </div>

  <nav class="dock">
    <a href="#home" class="active">الرئيسية</a>
    <a href="#pair">التنصيب</a>
    <a href="#commands">الأوامر</a>
    <a href="https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R" target="_blank" rel="noopener">القناة</a>
  </nav>

  <script>
    function goPair() {
      const el = document.getElementById('pair');
      el.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => document.getElementById('phone')?.focus(), 350);
    }

    async function refreshStats() {
      try {
        const r = await fetch('/api/stats');
        const d = await r.json();
        if (typeof d.linkedAccounts === 'number') {
          document.getElementById('linkedCount').textContent = d.linkedAccounts;
        }
      } catch {}
    }
    refreshStats();
    setInterval(refreshStats, 15000);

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
    const btn = document.getElementById('btn');
    const out = document.getElementById('out');
    const codeBox = document.getElementById('codeBox');
    const codeVal = document.getElementById('codeVal');
    const copyBtn = document.getElementById('copyBtn');

    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(codeVal.textContent.trim());
        copyBtn.textContent = 'تم النسخ ✓';
        setTimeout(() => (copyBtn.textContent = 'نسخ الكود'), 1800);
      } catch {}
    };

    f.onsubmit = async (e) => {
      e.preventDefault();
      btn.disabled = true;
      codeBox.style.display = 'none';
      out.textContent = 'جاري توليد كود الربط...';
      try {
        const r = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: phone.value, forceRestart: true })
        });
        const d = await r.json();
        if (d.code) {
          out.textContent = 'الكود جاهز (صالح لفترة قصيرة):';
          codeVal.textContent = d.code;
          codeBox.style.display = 'block';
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
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  const forceRestart = Boolean(req.body?.forceRestart);
  if (phone.length < 8 || phone.length > 15) {
    return res.status(400).json({ error: 'رقم غير صالح، اكتب الرقم الدولي كاملًا' });
  }

  const lastReq = pairCooldown.get(phone) || 0;
  if (Date.now() - lastReq < 12000) {
    return res.status(429).json({ error: 'انتظر بضع ثوانٍ قبل طلب كود جديد لنفس الرقم' });
  }
  pairCooldown.set(phone, Date.now());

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
app.listen(PORT, () => console.log('Server running on', PORT));
