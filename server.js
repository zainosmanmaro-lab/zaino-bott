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
  <title>تنصيب ZAINO BOT</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    :root{
      --bg:#060b14;
      --card:#0e1726;
      --card-2:#132035;
      --border:rgba(148,163,184,0.16);
      --text:#f8fafc;
      --muted:#94a3b8;
      --accent:#22c55e;
      --accent-2:#10b981;
      --glow:rgba(34,197,94,0.28);
    }
    *{box-sizing:border-box}
    body{
      font-family:'Cairo',system-ui,sans-serif;
      background:
        radial-gradient(circle at 15% 10%, rgba(34,197,94,0.16), transparent 40%),
        radial-gradient(circle at 85% 90%, rgba(16,185,129,0.12), transparent 45%),
        var(--bg);
      color:var(--text);
      margin:0;
      min-height:100vh;
      display:flex;
      align-items:center;
      justify-content:center;
      padding:20px;
    }
    .box{
      width:100%;
      max-width:460px;
      background:linear-gradient(180deg, rgba(19,32,53,0.92), rgba(14,23,38,0.96));
      border:1px solid var(--border);
      padding:26px 22px;
      border-radius:22px;
      box-shadow:0 24px 60px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.03) inset;
      backdrop-filter:blur(14px);
    }
    .top{
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:12px;
      margin-bottom:16px;
    }
    .brand{display:flex;align-items:center;gap:12px}
    .logo{
      width:46px;height:46px;border-radius:14px;
      background:linear-gradient(135deg, #22c55e, #059669);
      display:grid;place-items:center;
      font-weight:800;font-size:20px;color:#052e16;
      box-shadow:0 10px 24px var(--glow);
    }
    h1{margin:0;font-size:20px;font-weight:800;letter-spacing:0.2px}
    .badge{
      font-size:11px;font-weight:700;color:#86efac;
      background:rgba(34,197,94,0.12);
      border:1px solid rgba(34,197,94,0.35);
      padding:4px 10px;border-radius:999px;
      white-space:nowrap;
    }
    .note{font-size:13px;color:var(--muted);line-height:1.7;margin:0 0 14px}
    .steps{
      display:grid;gap:8px;margin-bottom:16px;
      background:rgba(6,11,20,0.55);border:1px solid var(--border);
      border-radius:14px;padding:12px;font-size:12.5px;color:#cbd5e1;
    }
    .steps span{color:#4ade80;font-weight:700;margin-left:4px}
    label{display:block;font-size:12.5px;color:#cbd5e1;font-weight:700;margin-bottom:6px}
    input{
      width:100%;padding:13px 14px;border-radius:12px;
      background:#060b14;color:#fff;
      border:1px solid rgba(148,163,184,0.24);
      font-size:15px;font-family:inherit;direction:ltr;text-align:center;
      outline:none;transition:border-color .2s, box-shadow .2s;
    }
    input:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--glow)}
    button{
      width:100%;padding:13px 16px;border-radius:12px;border:0;margin-top:12px;
      font-size:15px;font-weight:800;font-family:inherit;cursor:pointer;
      background:linear-gradient(135deg, var(--accent), var(--accent-2));
      color:#052e16;box-shadow:0 12px 26px var(--glow);
      transition:transform .15s, opacity .2s;
    }
    button:active{transform:scale(0.98)}
    button:disabled{opacity:0.6;cursor:not-allowed}
    .status{
      margin-top:14px;font-size:13px;color:var(--muted);
      min-height:20px;text-align:center;
    }
    .code-wrap{
      display:none;margin-top:10px;padding:16px;
      background:#060b14;border:1px dashed rgba(74,222,128,0.55);
      border-radius:14px;text-align:center;
    }
    .code{
      font-size:28px;letter-spacing:6px;font-weight:800;
      color:#4ade80;direction:ltr;user-select:all;
    }
    .copy-btn{
      margin-top:10px;padding:8px 14px;font-size:13px;font-weight:700;
      background:rgba(34,197,94,0.14);color:#86efac;
      border:1px solid rgba(34,197,94,0.35);box-shadow:none;
    }
    .footer{
      margin-top:18px;padding-top:12px;border-top:1px solid var(--border);
      display:flex;justify-content:space-between;align-items:center;
      font-size:12px;color:var(--muted);
    }
    .footer a{color:#4ade80;text-decoration:none;font-weight:700}
  </style>
</head>
<body>
  <div class="box">
    <div class="top">
      <div class="brand">
        <div class="logo">Z</div>
        <div>
          <h1>تنصيب ZAINO BOT</h1>
        </div>
      </div>
      <div class="badge">متصل وجاهز</div>
    </div>

    <div class="steps">
      <div><span>1.</span> اكتب رقمك الدولي بدون أصفار بادئة أو <b>+</b> (مثال: 201012345678).</div>
      <div><span>2.</span> اضغط توليد الكود، ثم افتح <b>واتساب ← الأجهزة المرتبطة ← الربط برقم الهاتف</b>.</div>
    </div>

    <form id="f">
      <label for="phone">رقم الواتساب الدولي</label>
      <input id="phone" placeholder="201012345678" required>
      <button id="btn" type="submit">توليد كود الربط</button>
    </form>

    <div id="out" class="status"></div>
    <div id="codeBox" class="code-wrap">
      <div id="codeVal" class="code"></div>
      <button id="copyBtn" type="button" class="copy-btn">نسخ الكود</button>
    </div>

    <div class="footer">
      <span>ربط فوري وآمن</span>
      <a href="https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R" target="_blank" rel="noopener">قناة البوت</a>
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
