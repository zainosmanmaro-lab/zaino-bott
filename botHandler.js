function attachBotEvents(sock, phone = "default") {
  console.log("BOT_HANDLER_ATTACHED", phone);
  const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, downloadContentFromMessage } = require("@whiskeysockets/baileys");
  const pino = require("pino");
  const fs = require("fs");
  const { execFile } = require("child_process");
  const cmds = require("./commands");

  const PHONE = (process.argv[2] || "201282655010").replace(/\D/g, "");
  const ALLOW_ZARF = false;
  const CHANNEL_NAME = "𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋";
  const CHANNEL_URL = "https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R";
  const DEV_NUMBERS = ["201096593329", "201282655010"];
  const devCmdNames = [
    "رشق_قوي", "رشق", "نظام", "برا", "كتم",
    "الغاء_كتم", "رول", "قفل_الجروب", "فتح_الجروب", "زرف",
  ];

  const normalizePhone = (v = "") => {
    const d = String(v).split("@")[0].split(":")[0].replace(/\D/g, "");
    return d.startsWith("01") && d.length === 11 ? "2" + d : d;
  };

  const isDevSender = (msg, sockRef, jid) => {
    const sender = msg?.key?.fromMe ? (sockRef?.user?.id || "") : (msg?.key?.participant || jid || "");
    const alt = msg?.key?.participantAlt || "";
    return [normalizePhone(sender), normalizePhone(alt)].some((n) => n && DEV_NUMBERS.includes(n));
  };

  const CACHE_FILE = "./msg_cache.json";
  const DATA_FILE = "./bot_data.json";
  const loadJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
  const saveJson = (f, d) => { try { fs.writeFileSync(f, JSON.stringify(d, null, 2)); } catch {} };
  const msgCache = loadJson(CACHE_FILE, {});
  const botData = loadJson(DATA_FILE, { points: {}, muted: {}, botSpam: {}, botSpam4: {}, sessions: [] });
  botData.botSpam4 = botData.botSpam4 || {};
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  async function sendStyled(sockRef, jid, text, quoted, mentions = []) {
    const footer = "Follow the " + CHANNEL_NAME + " channel on WhatsApp: " + CHANNEL_URL;
    const payload = { text: text + "\n\n" + footer };
    if (mentions.length) payload.mentions = mentions;
    return sockRef.sendMessage(jid, payload, quoted ? { quoted } : {});
  }

  function unwrap(msg) {
    let m = msg;
    for (let i = 0; i < 5 && m; i++) {
      const next = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.editedMessage?.message || m;
      if (next === m) break;
      m = next;
    }
    return m;
  }

  function downloadVideo(url, outFile) {
    return new Promise((resolve, reject) => {
      execFile("yt-dlp", ["-f", "mp4", "-o", outFile, url], { timeout: 120000 }, (err) => err ? reject(err) : resolve(outFile));
    });
  }

  const xoGames = {};
  const XO_NUMS = ["1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣"];
  const XO_WINS = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  function renderXo(board) {
    const cell = (i) => board[i] === "X" ? "❌" : board[i] === "O" ? "⭕" : XO_NUMS[i];
    return [0,3,6].map((r) => cell(r) + " | " + cell(r+1) + " | " + cell(r+2)).join("\n━━━━━━━━━━\n");
  }
  function checkXoWin(board) {
    for (const [a,b,c] of XO_WINS) if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
    return board.every(Boolean) ? "DRAW" : null;
  }
  function pickBotMove(board) {
    for (const mark of ["O", "X"]) {
      for (const [a,b,c] of XO_WINS) {
        const line = [board[a], board[b], board[c]];
        if (line.filter((x) => x === mark).length === 2 && line.includes(null)) {
          return [a,b,c][line.indexOf(null)];
        }
      }
    }
    if (!board[4]) return 4;
    const free = board.map((v,i) => v ? null : i).filter((v) => v !== null);
    return free[Math.floor(Math.random() * free.length)];
  }

  async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState("./auth");
    const { version } = await fetchLatestBaileysVersion();
    const sockClient = makeWASocket({ version, auth: state, logger: pino({ level: "silent" }), printQRInTerminal: false, browser: ["Ubuntu", "Chrome", "20.0.0"] });
    sockClient.ev.on("creds.update", saveCreds);
    sockClient.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
      if (!state.creds.registered && (connection === "connecting" || qr) && !sockClient._pairRequested) {
        sockClient._pairRequested = true;
        setTimeout(async () => {
          try { console.log("PAIRING_CODE:", await sockClient.requestPairingCode(PHONE)); } catch (e) { console.log("PAIR_ERR:", e?.message || e); }
        }, 1500);
      }
      if (connection === "open") {
        console.log("BOT_CONNECTED_READY");
        if (!botData.sessions.includes(PHONE)) { botData.sessions.push(PHONE); saveJson(DATA_FILE, botData); }
      }
      if (connection === "close") {
        const code = lastDisconnect?.error?.output?.statusCode;
        if (code !== DisconnectReason.loggedOut) setTimeout(startBot, 4000);
      }
    });

    sockClient.ev.on("group-participants.update", async ({ id, participants, action }) => {
      for (const u of participants) {
        const num = u.split("@")[0];
        if (action === "add") await sendStyled(sockClient, id, "أهلاً بيك يا @" + num + " نورت الجروب 👋", null, [u]);
        if (action === "remove") await sendStyled(sockClient, id, "مع السلامة يا @" + num + " 👋", null, [u]);
      }
    });

    sockClient.ev.on("messages.upsert", async ({ messages, type }) => {
      const revStr = (t = "") => [...String(t)].reverse().join("");
      const cleanAr = (t = "") => String(t)
        .replace(/[\u064B-\u065F\u0670\u200B-\u200F\u202A-\u202E]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .normalize("NFC");
      const matchCmd = (cmdVal, target) => {
        const a = cleanAr(cmdVal);
        const b = cleanAr(target);
        const ra = cleanAr(revStr(cmdVal));
        const rb = cleanAr(revStr(target));
        return cmdVal === target || revStr(cmdVal) === target || a === b || ra === b || a === rb || ra === rb;
      };

      // FORCE_LID_PING_V2
      const mDbg = messages && messages[0];
      const jidDbg = mDbg?.key?.remoteJid || "";
      const txtDbg = (mDbg?.message?.conversation || mDbg?.message?.extendedTextMessage?.text || mDbg?.message?.ephemeralMessage?.message?.conversation || mDbg?.message?.ephemeralMessage?.message?.extendedTextMessage?.text || "").trim();
      if (["ping", "!ping", ".بوت", "!help"].includes(txtDbg)) {
        try {
          console.log("CMD_RAW:", JSON.stringify(txtDbg), "REV:", JSON.stringify(revStr(txtDbg)));
          await sockClient.sendMessage(jidDbg, { text: "شغال ✅ " + txtDbg }, { quoted: mDbg });
          console.log("FORCE_OK:", jidDbg, txtDbg);
        } catch (e) {
          console.log("FORCE_ERR:", jidDbg, txtDbg, e?.message || e);
        }
      }

      console.log("MSG_UPSERT_HIT", type, messages?.length || 0, messages?.[0]?.key?.remoteJid, messages?.[0]?.key?.fromMe);
      const m = messages?.[0];
      const msg = unwrap(m?.message);
      if (!m || !msg) return;
      const jid = m.key.remoteJid;
      const isGroup = jid.endsWith("@g.us");
      const sender = m.key.participant || jid;
      const body = (msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption || "").trim();
      if (!body && !msg.protocolMessage) return;

      if (m.key.id && !m.key.fromMe) {
        msgCache[m.key.id] = { jid, sender, text: body || null, hasImage: Boolean(msg.imageMessage), imageMsg: msg.imageMessage || null };
        saveJson(CACHE_FILE, msgCache);
      }
      const protocol = msg.protocolMessage;
      if (protocol?.type === 0 && protocol.key?.id) {
        const c = msgCache[protocol.key.id];
        if (c?.text) await sendStyled(sockClient, jid, "🗑️ استرجاع رسالة محذوفة:\n" + c.text, m);
        if (c?.hasImage && c.imageMsg) {
          try {
            const stream = await downloadContentFromMessage(c.imageMsg, "image");
            const chunks = []; for await (const ch of stream) chunks.push(ch);
            await sockClient.sendMessage(jid, { image: Buffer.concat(chunks), caption: "🖼️ استرجاع صورة محذوفة\n\nFollow the " + CHANNEL_NAME + " channel on WhatsApp: " + CHANNEL_URL }, { quoted: m });
          } catch {}
        }
        return;
      }

      if (botData.muted[jid + ":" + sender]) { try { await sockClient.sendMessage(jid, { delete: m.key }); } catch {} return; }

      // DBG_PING_FIX
      console.log("DBG_MSG:", jid, "fromMe=", m.key.fromMe, "body=", JSON.stringify(body));
      const parts = body.split(/\s+/);
      const cmd = (parts[0] || "").trim().normalize("NFC");
      if (matchCmd(cmd, "ping") || revStr(cmd) === "ping" || matchCmd(cmd, ".بوت")) {
        try {
          await sockClient.sendMessage(jid, { text: "شغال ✅ (" + cmd + ")" }, { quoted: m });
          console.log("DBG_SENT_OK:", cmd);
        } catch (err) {
          console.log("DBG_SEND_ERR:", err?.message || err);
        }
      }
      const rest = body.slice(parts[0]?.length || 0).trim();
      const ctx = msg.extendedTextMessage?.contextInfo || msg.imageMessage?.contextInfo;
      const target = ctx?.participant || ctx?.mentionedJid?.[0] || sender;

      const reactBurst = async (key, emojis, count = 10) => {
        for (let i = 0; i < count; i++) {
          await sockClient.sendMessage(jid, { react: { text: emojis[i % emojis.length], key } });
          await new Promise((r) => setTimeout(r, 180));
        }
      };
      const addPoints = (u, p) => { botData.points[u] = (botData.points[u] || 0) + p; saveJson(DATA_FILE, botData); };

      const replies = {
        "نور_عيوني": "رينو مرات زين ❤️❤️❤️ بحبك اوي",
        "رنودتي": "حقك عليا يرنودتي اني كنت مشغول ومش بكلمك بس ولله انا بحبك ومن دلوقتي مش هسيبك",
        "بحبك": "وانا مش بحبك",
        "بكرهك": "ومين قالك تحبني يا معفن انتا",
        "عمك": "عمك زينو صاحب البوت داا",
        "زينو": "صاحب البوت دا يعم خط احمر",
        "زينوو": "يعم دا صاحب البوت خط احمر يعم ليحبسنا",
        "مجال": "عايز تتعلم ليه بقا",
        "المجال": "زينو المجال من ايام زمان من ايام ما كان اسمو فلكس ومنيمكو من الضهر يشويه هلافيت",
        "زهقان": "عايز اي واسليك",
        "استفسار": "عايز اي يحلتها — معرفش والله عيط بعيد بقا",
        "استفسار_لصاحب_البوت": "اتفضل بس ياريت يكون حاجه مهمه اوي ابعت في اي رد ف القناه يا زين محتاجك بجد",
        "!help": cmds.HELP_TEXT,
        "ping": "شغال يمعلم ⚡",
        "!ping": "شغال يمعلم ⚡"
      };

      try {
        const isProtected = devCmdNames.some((name) => matchCmd(cmd, name));
        if (isProtected && !isDevSender(m, sockClient, jid)) {
          return sendStyled(sockClient, jid, "الأمر ده للمطورين والمشتركين بس (50 جنيه/شهر دعم للمستشفى).", m);
        }

        if (matchCmd(cmd, ".بوتت")) {
          const key = jid + ":" + sender;
          const c = (botData.botSpam4[key] || 0) + 1;
          botData.botSpam4[key] = c;
          saveJson(DATA_FILE, botData);
          const reply =
            c === 1 ? "اتفضل اقرفنا" :
            c === 2 ? "عايز يعم متقرفنيش بقا" :
            c === 3 ? "بقولك اي انت بضان خلي بالك" :
            "انت عيل بضان وانا هركبك بقا انا حذرتك تلت مرات";
          await sendStyled(sockClient, jid, reply, m);
          return;
        }
        if (matchCmd(cmd, ".نظامي")) {
          await sendStyled(sockClient, jid, "نظام اشتراك: لو عايز بوت مطور نسخه المطورين ابعت ف القناه زين عايز نسخه المطورين", m);
          return;
        }
        if (matchCmd(cmd, "معلم")) {
          await sendStyled(sockClient, jid, "دا زينو يعممم اوعي تتكلم", m);
          return;
        }
        if (matchCmd(cmd, "زين_بيحب_رينو")) {
          const loveMsg =
            "يا أجمل صدفة في عمري، وجودك لحاله بيخلي الدنيا أهدى وأحلى، وكل تفصيل فيكي بياخد قلبي من أول ثانية. مهما عدّت الأيام واختلفت الظروف، حبك ثابت جوايا ومش بيتغير.\n\nزين بيحبك اوي يا رينو ولله وبيعشقكك يا بنوتت زين";
          await sendStyled(sockClient, jid, loveMsg, m);
          return;
        }
        if (matchCmd(cmd, "تعارفنا")) {
          await sendStyled(sockClient, jid, "اتعرفنا يوم 7/20 يا رنودتي ومكملين لحد اخر العمر سوا ياروحي ان شاء الله", m);
          return;
        }

        if (matchCmd(cmd, ".اوامر")) { await sendStyled(sockClient, jid, cmds.HELP_TEXT, m); return; }
        if (matchCmd(cmd, ".لعبه") || revStr(cmd) === ".لعبه" || matchCmd(cmd, ".xo")) {
          xoGames[jid] = { board: Array(9).fill(null), player: sender };
          await sendStyled(sockClient, jid, "🎮 بدأت لعبة XO!\nأنت ❌ | البوت ⭕\nابعت رقم من 1 لـ 9 على طول:\n\n" + renderXo(xoGames[jid].board), m);
          return;
        }
        if (matchCmd(cmd, ".انهاء_لعبه")) { delete xoGames[jid]; await sendStyled(sockClient, jid, "🛑 تم إنهاء لعبة XO.", m); return; }
        if (xoGames[jid] && /^[1-9]$/.test(body.trim())) {
          const g = xoGames[jid];
          const idx = Number(body.trim()) - 1;
          if (g.board[idx]) { await sendStyled(sockClient, jid, "⚠️ الخانة دي محجوزة، اختار رقم فاضي من 1 لـ 9.", m); return; }
          g.board[idx] = "X";
          let res = checkXoWin(g.board);
          if (!res) {
            const bIdx = pickBotMove(g.board);
            if (bIdx !== undefined) g.board[bIdx] = "O";
            res = checkXoWin(g.board);
          }
          const status = res === "X" ? "🏆 مبروك كسبت الجولة!" : res === "O" ? "🤖 البوت كسب الجولة!" : res === "DRAW" ? "🤝 تعادل!" : "🎯 دورك — ابعت رقم من 1 لـ 9";
          await sendStyled(sockClient, jid, status + "\n\n" + renderXo(g.board), m);
          if (res) delete xoGames[jid];
          return;
        }

        const replyKey = Object.keys(replies).find((k) => matchCmd(cmd, k));
        if (replyKey) await sendStyled(sockClient, jid, "✨ " + replies[replyKey], m);
        else if (matchCmd(cmd, "بوت")) {
          const c = (botData.botSpam[jid] || 0) + 1; botData.botSpam[jid] = c; saveJson(DATA_FILE, botData);
          await sendStyled(sockClient, jid, c === 1 ? "اتفضل يعم اقرفنا 😒" : c === 2 ? "اي يعم بطل رخامه 🙄" : "دا انت بضان هوا مفيش غيري ولا اي 💀", m);
        } else if (matchCmd(cmd, "لوح")) await sendStyled(sockClient, jid, pick(cmds.LOW_KICK), m);
        else if (matchCmd(cmd, "قول")) await sendStyled(sockClient, jid, "🗣️ " + (rest || "اكتب كلام بعد قول."), m);
        else if (matchCmd(cmd, "بوتي")) await sendStyled(sockClient, jid, "📡 اتصال البوت: " + (process.memoryUsage().rss / 1024 / 1024).toFixed(1) + " MB | قوي وسريع", m);
        else if (matchCmd(cmd, "جلسات")) await sendStyled(sockClient, jid, "📱 الجلسات:\n" + (botData.sessions.join("\n") || PHONE), m);
        else if (matchCmd(cmd, "نكته")) await sendStyled(sockClient, jid, pick(cmds.JOKES), m);
        else if (matchCmd(cmd, "انصحني")) await sendStyled(sockClient, jid, pick(cmds.ADVICE), m);
        else if (matchCmd(cmd, "ديني")) await sendStyled(sockClient, jid, pick(cmds.RELIGIOUS), m);
        else if (matchCmd(cmd, "رعب")) await sendStyled(sockClient, jid, pick(cmds.HORROR), m);
        else if (matchCmd(cmd, "تنبؤ")) await sendStyled(sockClient, jid, "🔮 تنبؤ مستقبلك: " + rand(10, 99) + "% نجاح بعد ما تبطل تأجيل.", m);
        else if (matchCmd(cmd, "خمن_عمري")) await sendStyled(sockClient, jid, "🎂 بخمن عمرك: " + rand(15, 35) + " سنة.", m);
        else if (matchCmd(cmd, "حظك")) await sendStyled(sockClient, jid, "🍀 حظك اليوم: " + rand(1, 100) + "%", m);
        else if (matchCmd(cmd, "حب")) await sendStyled(sockClient, jid, "❤️ نسبة الحب: " + rand(1, 100) + "%", m);
        else if (matchCmd(cmd, "فضيحه")) await sendStyled(sockClient, jid, pick(cmds.SCANDALS), m);
        else if (matchCmd(cmd, "تحقيق")) await sendStyled(sockClient, jid, "🕵️ تحقيق مع @" + target.split("@")[0] + ": كنت فين الساعة 3 الفجر؟", m, [target]);
        else if (matchCmd(cmd, "لعبه_اسئله")) await sendStyled(sockClient, jid, pick(cmds.QUESTIONS), m);
        else if (matchCmd(cmd, "لو_خيروك")) await sendStyled(sockClient, jid, pick(cmds.THIS_OR_THAT), m);
        else if ((matchCmd(cmd, "مين_حبيبي") || revStr(cmd) === "مين_حبيبي") && isGroup) { const u = pick((await sockClient.groupMetadata(jid)).participants).id; await sendStyled(sockClient, jid, "❤️ هوا دا @" + u.split("@")[0], m, [u]); }
        else if ((matchCmd(cmd, "طلقي") || revStr(cmd) === "طلقي") && isGroup) { const u = pick((await sockClient.groupMetadata(jid)).participants).id; await sendStyled(sockClient, jid, "😅 طلاق عشوائي على @" + u.split("@")[0], m, [u]); }
        else if ((matchCmd(cmd, "مراتي") || revStr(cmd) === "مراتي") && isGroup) { const u = pick((await sockClient.groupMetadata(jid)).participants).id; await sendStyled(sockClient, jid, "💍 جوزك هو @" + u.split("@")[0], m, [u]); }
        else if (matchCmd(cmd, "نسبه_غباء")) { const p = rand(0, 100); await sendStyled(sockClient, jid, "🤡 نسبة الغباء: " + p + "%" + (p >= 70 ? " — غبي درجة أولى" : ""), m); }
        else if (matchCmd(cmd, "نسبه_ذكاء")) { const p = rand(0, 100); await sendStyled(sockClient, jid, "🧠 نسبة الذكاء: " + p + "%" + (p >= 70 ? " — ذكي درجة أولى" : ""), m); }
        else if (matchCmd(cmd, "نسبه_هبد")) { const p = rand(0, 100); await sendStyled(sockClient, jid, "🎭 نسبة الهبد: " + p + "%" + (p >= 70 ? " — هبيد فشخخ يلا" : ""), m); }
        else if (matchCmd(cmd, "سحب_صوره")) {
          try { const url = await sockClient.profilePictureUrl(target, "image"); await sockClient.sendMessage(jid, { image: { url }, caption: "🖼️ صورة @" + target.split("@")[0] + "\n\nFollow the " + CHANNEL_NAME + " channel on WhatsApp: " + CHANNEL_URL, mentions: [target] }, { quoted: m }); }
          catch { await sendStyled(sockClient, jid, "⚠️ مفيش صورة بروفايل ظاهرة.", m); }
        } else if ((matchCmd(cmd, "عرض") || revStr(cmd) === "عرض") && ctx?.quotedMessage?.imageMessage) {
          const stream = await downloadContentFromMessage(ctx.quotedMessage.imageMessage, "image");
          const chunks = []; for await (const ch of stream) chunks.push(ch);
          await sockClient.sendMessage(jid, { image: Buffer.concat(chunks), caption: "🖼️ تم عرض الصورة\n\nFollow the " + CHANNEL_NAME + " channel on WhatsApp: " + CHANNEL_URL }, { quoted: m });
        } else if (matchCmd(cmd, "اظهار_رقم")) await sendStyled(sockClient, jid, "📞 الرقم: " + target.split("@")[0], m);
        else if (matchCmd(cmd, "استرجاع_رسائل")) {
          const last = Object.values(msgCache).reverse().find((x) => x.jid === jid && x.text);
          await sendStyled(sockClient, jid, last ? "📩 آخر رسالة محفوظة:\n" + last.text : "⚠️ مفيش رسائل محفوظة.", m);
        } else if (matchCmd(cmd, "استرجاع_صوره")) {
          const lastImg = Object.values(msgCache).reverse().find((x) => x.jid === jid && x.hasImage && x.imageMsg);
          if (!lastImg) return sendStyled(sockClient, jid, "⚠️ مفيش صورة محفوظة.", m);
          const stream = await downloadContentFromMessage(lastImg.imageMsg, "image");
          const chunks = []; for await (const ch of stream) chunks.push(ch);
          await sockClient.sendMessage(jid, { image: Buffer.concat(chunks), caption: "🖼️ آخر صورة محفوظة\n\nFollow the " + CHANNEL_NAME + " channel on WhatsApp: " + CHANNEL_URL }, { quoted: m });
        } else if (matchCmd(cmd, "صوت")) {
          if (fs.existsSync("./laugh.ogg")) await sockClient.sendMessage(jid, { audio: fs.readFileSync("./laugh.ogg"), mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
          else await sendStyled(sockClient, jid, "🎙️ ارفع ملف laugh.ogg جوه ~/bot.", m);
        } else if (matchCmd(cmd, "رابط") || revStr(cmd) === "رابط" || matchCmd(cmd, "لينك")) {
          if (!rest || !/^https?:\/\//i.test(rest)) return sendStyled(sockClient, jid, "🔗 ابعت لينك فيديو صحيح بعد الأمر.", m);
          const outFile = "./dl_" + Date.now() + ".mp4";
          try { await sendStyled(sockClient, jid, "⏳ جاري التحميل...", m); await downloadVideo(rest, outFile); await sockClient.sendMessage(jid, { video: fs.readFileSync(outFile), caption: "✅ تم التحميل\n\nFollow the " + CHANNEL_NAME + " channel on WhatsApp: " + CHANNEL_URL }, { quoted: m }); }
          catch { await sendStyled(sockClient, jid, "⚠️ مفيش yt-dlp متثبت أو الرابط غير مدعوم.", m); }
          finally { try { fs.unlinkSync(outFile); } catch {} }
        } else if (matchCmd(cmd, "رشقق")) { await reactBurst(m.key, ["❤️"], 10); addPoints(sender, 1); }
        else if (matchCmd(cmd, "رشقق_قوي")) { const k = ctx?.stanzaId ? { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant } : m.key; await reactBurst(k, ["❤️"], 10); addPoints(sender, 1); }
        else if (matchCmd(cmd, "رشق")) { await reactBurst(m.key, ["😂", "❤️", "😭", "👍"], 10); addPoints(sender, 1); }
        else if (matchCmd(cmd, "نظام")) await sendStyled(sockClient, jid, "🏆 نقطك: " + (botData.points[sender] || 0), m);
        else if ((matchCmd(cmd, "برا") || revStr(cmd) === "برا") && isGroup) { await sockClient.groupParticipantsUpdate(jid, [target], "remove"); await sendStyled(sockClient, jid, "🚪 تم الطرد.", m); }
        else if ((matchCmd(cmd, "كتم") || revStr(cmd) === "كتم") && isGroup) { botData.muted[jid + ":" + target] = true; saveJson(DATA_FILE, botData); await sendStyled(sockClient, jid, "🔇 تم الكتم.", m); }
        else if ((matchCmd(cmd, "الغاء_كتم") || revStr(cmd) === "الغاء_كتم") && isGroup) { delete botData.muted[jid + ":" + target]; saveJson(DATA_FILE, botData); await sendStyled(sockClient, jid, "🔊 تم إلغاء الكتم.", m); }
        else if ((matchCmd(cmd, "رول") || revStr(cmd) === "رول") && isGroup) { await sockClient.groupParticipantsUpdate(jid, [target], "promote"); await sendStyled(sockClient, jid, "👑 تمت الترقية.", m); }
        else if ((matchCmd(cmd, "قفل_الجروب") || revStr(cmd) === "قفل_الجروب") && isGroup) { await sockClient.groupSettingUpdate(jid, "announcement"); await sendStyled(sockClient, jid, "🔒 تم قفل الجروب.", m); }
        else if ((matchCmd(cmd, "فتح_الجروب") || revStr(cmd) === "فتح_الجروب") && isGroup) { await sockClient.groupSettingUpdate(jid, "not_announcement"); await sendStyled(sockClient, jid, "🔓 تم فتح الجروب.", m); }
        else if ((matchCmd(cmd, "زرف") || revStr(cmd) === "زرف") && isGroup) {
          if (!ALLOW_ZARF) return sendStyled(sockClient, jid, "🛡️ زرف مقفول للأمان.", m);
          const members = (await sockClient.groupMetadata(jid)).participants.map((p) => p.id).filter((id) => !id.includes(PHONE));
          await sockClient.groupParticipantsUpdate(jid, members, "remove");
        } else if ((matchCmd(cmd, "ترحيب") || revStr(cmd) === "ترحيب") && isGroup) await sendStyled(sockClient, jid, "👋 أهلاً بيكم", m);
        else if ((matchCmd(cmd, "وداع") || revStr(cmd) === "وداع") && isGroup) await sendStyled(sockClient, jid, "👋 مع السلامة", m);
      } catch (e) {
        console.log("CMD_ERR:", e?.message || e);
      }
    });
  }

  startBot();
}

module.exports = { attachBotEvents };
