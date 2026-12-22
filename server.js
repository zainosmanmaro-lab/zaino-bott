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
function attachChannelHook(sock) {
  if (!sock || sock.__channelHooked) return sock;
  sock.__channelHooked = true;
  const origSend = sock.sendMessage.bind(sock);
  const header = '𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋';
  const footer = 'https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R';
  sock.sendMessage = async (jid, content, options) => {
    if (content && typeof content === 'object' && typeof content.text === 'string') {
      const body = content.text.trim();
      if (body && !(body.includes(header) && body.includes(footer))) {
        const top = body.startsWith(header) ? '' : header + '\n\n';
        const bottom = body.endsWith(footer) ? '' : '\n\n' + footer;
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
const sessionsDir = path.resolve('./sessions');
fs.mkdirSync(sessionsDir, { recursive: true });

const MAX_ACTIVE_SESSIONS = Number(process.env.MAX_SESSIONS || 25);

function getTextFromMessage(m) {
  return (
    m?.message?.conversation ||
    m?.message?.extendedTextMessage?.text ||
    m?.message?.ephemeralMessage?.message?.conversation ||
    m?.message?.ephemeralMessage?.message?.extendedTextMessage?.text ||
    ''
  ).trim();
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
    if (!m?.key || m.key.fromMe) return;
    const jid = m.key.remoteJid || '';
    const txt = getTextFromMessage(m);
    if (!txt) return;

    if (txt === 'اوامر' || txt === '.اوامر') {
      await sock.sendMessage(jid, { text: 'الأوامر التجريبية شغالة:\n- ping\n- اوامر\n- معلومات' }, { quoted: m }).catch(() => {});
      return;
    }
    if (txt === 'معلومات') {
      await sock.sendMessage(jid, { text: 'البوت شغال على ' + cleanPhone }, { quoted: m }).catch(() => {});
      return;
    }
    try {
      if (await handleExtraCommands({ sock, m, jid, txt, cleanPhone })) return;
    } catch (e) {
      console.log('EXTRA_CMD_ERR:', e?.message || e);
    }
    if (['ping', '!ping', '.بوت'].includes(txt)) {
      await sock.sendMessage(jid, { text: 'DIRECT_OK ✅ ' + txt }, { quoted: m }).catch(() => {});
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

app.get('/', (_req, res) => {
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
      --panel:rgba(12, 11, 14, 0.82);
      --border:rgba(212, 175, 55, 0.34);
      --gold:#f5d061;
      --gold-deep:#b8860b;
      --crimson:#dc2626;
      --text:#f8fafc;
      --muted:#cbd5e1;
    }
    *{box-sizing:border-box}
    body{
      margin:0;
      min-height:100vh;
      font-family:'Cairo',system-ui,sans-serif;
      color:var(--text);
      background:
        radial-gradient(circle at 50% 15%, rgba(220,38,38,0.18), transparent 45%),
        radial-gradient(circle at 50% 85%, rgba(212,175,55,0.14), transparent 50%),
        url('/assets/bg.jpg') center/cover no-repeat fixed,
        var(--bg);
      display:flex;
      align-items:center;
      justify-content:center;
      padding:22px 16px;
      position:relative;
      overflow-x:hidden;
    }
    body::before{
      content:'';
      position:fixed;
      inset:0;
      background:linear-gradient(180deg, rgba(5,5,7,0.68) 0%, rgba(5,5,7,0.82) 55%, rgba(5,5,7,0.94) 100%);
      pointer-events:none;
      z-index:0;
    }
    .card{
      position:relative;
      z-index:1;
      width:100%;
      max-width:465px;
      background:var(--panel);
      border:1px solid var(--border);
      border-radius:24px;
      padding:26px 22px;
      backdrop-filter:blur(16px);
      box-shadow:
        0 28px 80px rgba(0,0,0,0.85),
        0 0 38px rgba(212,175,55,0.14),
        inset 0 1px 0 rgba(255,255,255,0.08);
    }
    .crown-banner{
      text-align:center;
      padding-bottom:16px;
      margin-bottom:16px;
      border-bottom:1px solid rgba(212,175,55,0.22);
    }
    .sub-tag{
      display:inline-flex;
      align-items:center;
      gap:6px;
      font-family:'Cinzel','Cairo',serif;
      font-size:11px;
      letter-spacing:2.4px;
      color:#fca5a5;
      background:rgba(127,29,29,0.32);
      border:1px solid rgba(220,38,38,0.45);
      padding:4px 12px;
      border-radius:999px;
      margin-bottom:10px;
    }
    h1{
      margin:0;
      font-size:21px;
      font-weight:900;
      background:linear-gradient(180deg, #fff3b0 0%, #eab308 52%, #92400e 100%);
      -webkit-background-clip:text;
      -webkit-text-fill-color:transparent;
      filter:drop-shadow(0 4px 14px rgba(234,179,8,0.25));
      white-space:pre-wrap;
    }
    .steps{
      background:rgba(5,5,7,0.68);
      border:1px solid rgba(255,255,255,0.08);
      border-radius:16px;
      padding:12px 14px;
      font-size:12.8px;
      color:var(--muted);
      line-height:1.75;
      margin-bottom:16px;
    }
    .steps b{color:#fde68a}
    .steps span{color:#f87171;font-weight:800;margin-left:4px}
    label{
      display:block;
      font-size:12.5px;
      font-weight:700;
      color:#fde68a;
      margin-bottom:6px;
    }
    input{
      width:100%;
      padding:13px 14px;
      border-radius:14px;
      background:rgba(5,5,7,0.88);
      color:#fff;
      border:1px solid rgba(212,175,55,0.35);
      font-size:15.5px;
      font-family:inherit;
      direction:ltr;
      text-align:center;
      outline:none;
      transition:border-color .2s, box-shadow .2s;
    }
    input:focus{
      border-color:var(--gold);
      box-shadow:0 0 0 3px rgba(245,208,97,0.2);
    }
    button.main-btn{
      width:100%;
      margin-top:12px;
      padding:13px 16px;
      border:0;
      border-radius:14px;
      font-family:inherit;
      font-size:15.5px;
      font-weight:900;
      color:#1a0f00;
      background:linear-gradient(135deg, #fde047 0%, #eab308 55%, #b45309 100%);
      box-shadow:0 12px 30px rgba(234,179,8,0.28);
      cursor:pointer;
      transition:transform .15s, opacity .2s;
    }
    button.main-btn:active{transform:scale(0.98)}
    button.main-btn:disabled{opacity:.6;cursor:not-allowed}
    .status{
      margin-top:14px;
      min-height:20px;
      text-align:center;
      font-size:13px;
      color:#fde68a;
    }
    .code-box{
      display:none;
      margin-top:10px;
      padding:16px;
      border-radius:16px;
      background:rgba(5,5,7,0.9);
      border:1px dashed rgba(245,208,97,0.65);
      text-align:center;
    }
    .code{
      font-size:29px;
      font-weight:900;
      letter-spacing:6px;
      color:#fde047;
      direction:ltr;
      user-select:all;
    }
    .copy-btn{
      margin-top:10px;
      width:100%;
      padding:9px 14px;
      border-radius:11px;
      border:1px solid rgba(220,38,38,0.55);
      background:rgba(127,29,29,0.35);
      color:#fecaca;
      font-family:inherit;
      font-size:13px;
      font-weight:700;
      cursor:pointer;
    }
    .channel-box{
      margin-top:18px;
      padding:13px 14px;
      border-radius:16px;
      background:linear-gradient(135deg, rgba(127,29,29,0.26), rgba(24,24,27,0.85));
      border:1px solid rgba(212,175,55,0.28);
      font-size:12.5px;
      color:#e2e8f0;
      line-height:1.65;
    }
    .channel-box a{
      display:inline-block;
      margin-top:6px;
      color:#fde047;
      font-weight:800;
      text-decoration:none;
      word-break:break-all;
    }
    .channel-box a:hover{text-decoration:underline}
  </style>
</head>
<body>
  <div class="card">
    <div class="crown-banner">
      <div class="sub-tag">DARK • POWER • CONTROL</div>
      <h1>𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋</h1>
    </div>

    <div class="steps">
      <div><span>1.</span> اكتب رقمك الدولي بدون أصفار بادئة أو <b>+</b> (مثال: 201012345678).</div>
      <div><span>2.</span> اضغط توليد الكود، ثم أدخله في <b>واتساب ← الأجهزة المرتبطة ← الربط برقم الهاتف</b>.</div>
    </div>

    <form id="f">
      <label for="phone">رقم الواتساب الدولي</label>
      <input id="phone" placeholder="201012345678" required>
      <button id="btn" class="main-btn" type="submit">توليد كود الربط</button>
    </form>

    <div id="out" class="status"></div>
    <div id="codeBox" class="code-box">
      <div id="codeVal" class="code"></div>
      <button id="copyBtn" type="button" class="copy-btn">نسخ الكود</button>
    </div>

    <div class="channel-box">
      <div>Follow the 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋 channel on WhatsApp:</div>
      <a href="https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R" target="_blank" rel="noopener">https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R</a>
    </div>
  </div>

  <script>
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
