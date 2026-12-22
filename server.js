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
  <style>
    body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;margin:0;padding:24px}
    .box{max-width:480px;margin:24px auto;background:#1e293b;padding:24px;border-radius:14px}
    input,button{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:0;margin-top:10px;font-size:15px}
    input{background:#0f172a;color:#fff;border:1px solid #334155}
    button{background:#16a34a;color:#fff;font-weight:700;cursor:pointer}
    .code{margin-top:16px;padding:16px;background:#0f172a;border-radius:10px;text-align:center;font-size:24px;letter-spacing:4px;font-weight:800;color:#4ade80}
    .note{font-size:13px;color:#94a3b8;line-height:1.6;margin-top:14px}
  </style>
</head>
<body>
  <div class="box">
    <h2 style="margin:0 0 8px">تنصيب ZAINO BOT</h2>
    <div class="note" style="margin:0 0 12px">اكتب رقمك الدولي بدون أصفار بادئة أو + (مثال: 201012345678)، ثم أدخل الكود في <b>واتساب ← الأجهزة المرتبطة ← الربط برقم الهاتف</b>.</div>
    <form id="f">
      <input id="phone" placeholder="مثال: 201012345678" required>
      <button id="btn" type="submit">توليد كود الربط</button>
    </form>
    <div id="out" class="note"></div>
    <div id="codeBox" class="code" style="display:none"></div>
  </div>
  <script>
    const f = document.getElementById('f');
    const phone = document.getElementById('phone');
    const btn = document.getElementById('btn');
    const out = document.getElementById('out');
    const codeBox = document.getElementById('codeBox');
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
          codeBox.textContent = d.code;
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
