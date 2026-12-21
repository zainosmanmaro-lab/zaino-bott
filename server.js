import express from 'express';
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
import { handleExtraCommands, markMessageDeleted, handleGroupParticipantsEvent } from "./extraCommands.js";

// SOCK_CHANNEL_HOOK_START
function attachChannelHook(sock) {
  if (!sock || sock.__channelHooked) return sock;
  sock.__channelHooked = true;
  const origSend = sock.sendMessage.bind(sock);
  const header = "𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋";
  const footer = "https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R";
  sock.sendMessage = async (jid, content, options) => {
    if (content && typeof content === "object" && typeof content.text === "string") {
      const body = content.text.trim();
      if (body && !(body.includes(header) && body.includes(footer))) {
        const top = body.startsWith(header) ? "" : header + "\n\n";
        const bottom = body.endsWith(footer) ? "" : "\n\n" + footer;
        content = { ...content, text: top + body + bottom };
      }
    }
    return origSend(jid, content, options);
  };
  return sock;
}
// SOCK_CHANNEL_HOOK_END
const { attachBotEvents } = require('./botHandler.js');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sockets = new Map();
const sessionsDir = path.resolve('./sessions');
fs.mkdirSync(sessionsDir, { recursive: true });

async function startUserSession(phone, onCode) {
  const cleanPhone = phone.replace(/\D/g, '');
  if (sockets.has(cleanPhone)) return sockets.get(cleanPhone);

  const authDir = path.join(sessionsDir, cleanPhone);
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  const sock = makeWASocket({ auth: state, printQRInTerminal: false });
attachChannelHook(sock);
  sockets.set(cleanPhone, sock);

  sock.ev.on('creds.update', saveCreds);
  // OPEN_OK_DBG
    sock.ev.on("messages.upsert", ({ messages, type }) => {
      const m0 = messages && messages[0];
      console.log("RAW_UPSERT:", cleanPhone, type, m0?.key?.remoteJid, "fromMe=", m0?.key?.fromMe, "text=", JSON.stringify(m0?.message?.conversation || m0?.message?.extendedTextMessage?.text || ""));
    });
    
sock.ev.on("messages.delete", async (ev) => {
  try {
    const keys = ev?.keys || [];
    for (const k of keys) {
      if (k?.remoteJid && k?.id) await markMessageDeleted(k.remoteJid, k.id);
    }
  } catch {}
});

sock.ev.on("group-participants.update", async (ev) => { await handleGroupParticipantsEvent(sock, ev); });
attachBotEvents(sock, cleanPhone);
// SERVER_DIRECT_PING
sock.ev.on("messages.upsert", async ({ messages }) => {
  const m = messages && messages[0];
  if (!m || !m.key) return;
  const jid = m.key.remoteJid || "";
  const txt = (m.message?.conversation || m.message?.extendedTextMessage?.text || m.message?.ephemeralMessage?.message?.conversation || m.message?.ephemeralMessage?.message?.extendedTextMessage?.text || "").trim();
  if (txt === "اوامر" || txt === ".اوامر") {
        try {
          await sock.sendMessage(jid, { text: "الأوامر التجريبية شغالة:\n- ping\n- اوامر\n- معلومات" }, { quoted: m });
          console.log("EXTRA_CMD_OK:", jid, txt);
        } catch (e) { console.log("EXTRA_CMD_ERR:", e?.message || e); }
        return;
      }
      if (txt === "معلومات") {
        try {
          await sock.sendMessage(jid, { text: "البوت شغال على " + cleanPhone }, { quoted: m });
          console.log("EXTRA_CMD_OK:", jid, txt);
        } catch (e) { console.log("EXTRA_CMD_ERR:", e?.message || e); }
        return;
      }
      try { if (await handleExtraCommands({ sock, m, jid, txt, cleanPhone })) return; } catch (e) { console.log("EXTRA_CMD_ERR:", e?.message || e); }
      if (["ping", "!ping", ".بوت"].includes(txt)) {
    try {
      await sock.sendMessage(jid, { text: "DIRECT_OK ✅ " + txt }, { quoted: m });
      console.log("DIRECT_OK:", jid, txt);
    } catch (e) {
      console.log("DIRECT_ERR:", jid, txt, e?.message || e);
    }
  }
});

  if (!sock.authState.creds.registered && onCode) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(cleanPhone);
        onCode(code);
      } catch (e) {
        onCode(null, e.message);
      }
    }, 2500);
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
  console.log("CONN_UPDATE:", cleanPhone, connection, lastDisconnect?.error?.output?.statusCode || "");
  if (connection === 'close') {
    sockets.delete(cleanPhone);
    const statusCode = lastDisconnect?.error?.output?.statusCode;
    if (statusCode !== DisconnectReason.loggedOut) {
      setTimeout(() => startUserSession(cleanPhone), 3000);
    }
  }
});

  return sock;
}

app.get('/', (req, res) => {
  res.send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ربط ZAINO BOT</title></head><body style="font-family:sans-serif;max-width:480px;margin:40px auto;padding:16px"><h2>ربط ZAINO BOT</h2><form id="f"><input id="phone" placeholder="مثال: 201012345678" required style="width:100%;padding:10px;margin:8px 0"><button style="padding:10px 16px">توليد كود الربط</button></form><pre id="out"></pre><script>
    f.onsubmit = async (e) => {
      e.preventDefault();
      out.textContent = 'جاري توليد الكود...';
      const r = await fetch('/api/pair', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ phone: phone.value }) });
      const d = await r.json();
      out.textContent = d.code ? 'كود الربط: ' + d.code : (d.error || 'تعذر التوليد');
    };
  </script></body></html>`);
});

app.post('/api/pair', async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  if (phone.length < 8) return res.status(400).json({ error: 'رقم غير صالح' });

  let responded = false;
  await startUserSession(phone, (code, err) => {
    if (responded) return;
    responded = true;
    if (code) res.json({ code });
    else res.status(500).json({ error: err || 'فشل توليد الكود' });
  });

  setTimeout(() => {
    if (!responded) {
      responded = true;
      res.status(504).json({ error: 'انتهت مهلة توليد الكود، جرّب تاني' });
    }
  }, 15000);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Server running on', PORT));
