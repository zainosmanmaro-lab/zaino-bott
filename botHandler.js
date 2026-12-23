const fs = require("fs");
const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const cmds = require("./commands");

const CHANNEL_NAME = "ZAINO BOT 😋";
const CHANNEL_URL = "https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R";
const DEV_NUMBERS = ["201096593329", "201282655010"];

const CACHE_FILE = "./msg_cache.json";
const DATA_FILE = "./bot_data.json";

const loadJson = (f, d) => {
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; }
};
const saveJson = (f, d) => {
  try { fs.writeFileSync(f, JSON.stringify(d, null, 2)); } catch {}
};

const msgCache = loadJson(CACHE_FILE, {});
const botData = loadJson(DATA_FILE, {
  muted: {},
  antiLink: {},
  antiWords: {},
  spamTracker: {},
  disabledCmds: {},
  publicMode: true,
  botSpam: {},
  secretGame: {},
  fastGame: {},
  guessGame: {},
  backups: {},
});

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const normalizePhone = (v = "") => {
  const d = String(v || "").split("@")[0].split(":")[0].replace(/\D/g, "");
  return d.startsWith("01") && d.length === 11 ? "2" + d : d;
};

const extractJid = (v) => {
  if (!v) return "";
  if (typeof v === "string") return v;
  return v.id || v.jid || v.phoneNumber || v.lid || "";
};

const shortNum = (v) => normalizePhone(v) || String(extractJid(v) || "").split("@")[0].split(":")[0] || "user";

const cleanCmd = (t = "") =>
  String(t)
    .replace(/[\u200B-\u200F\u202A-\u202E]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function unwrap(msg) {
  let m = msg;
  for (let i = 0; i < 5 && m; i++) {
    const next =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.editedMessage?.message ||
      m;
    if (next === m) break;
    m = next;
  }
  return m;
}

function buildChannelContext(mentions = []) {
  return {
    mentionedJid: mentions.map(extractJid).filter(Boolean),
  };
}

async function sendStyled(sock, jid, text, quoted, mentions = [], extra = {}) {
  const badge = pick(["⚡", "🔥", "🧛🏻", "✨", "🚀", "👑"]);
  const formatted =
    `${badge} *${CHANNEL_NAME}* ${badge}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `${text}\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `🔗 View channel: ${CHANNEL_URL}`;

  return sock.sendMessage(
    jid,
    { text: formatted, contextInfo: buildChannelContext(mentions), ...extra },
    quoted ? { quoted } : {}
  );
}

async function sendMediaStyled(sock, jid, type, buffer, caption, quoted, mentions = []) {
  const badge = pick(["🔥", "⚡", "✨", "🧛🏻"]);
  const fullCaption =
    `${badge} *${CHANNEL_NAME}* ${badge}\n` +
    `${caption}\n` +
    `🔗 View channel: ${CHANNEL_URL}`;

  return sock.sendMessage(
    jid,
    { [type]: buffer, caption: fullCaption, contextInfo: buildChannelContext(mentions) },
    quoted ? { quoted } : {}
  );
}

function isDev(m, sock, jid) {
  const sender = m.key?.fromMe ? (sock.user?.id || "") : (m.key?.participant || m.key?.participantAlt || jid || "");
  const alt = m.key?.participantAlt || "";
  return [normalizePhone(sender), normalizePhone(alt)].some((n) => n && DEV_NUMBERS.includes(n));
}

async function isGroupAdmin(sock, jid, userJid) {
  if (!jid.endsWith("@g.us")) return false;
  try {
    const meta = await sock.groupMetadata(jid);
    const uNum = normalizePhone(userJid);
    const p = meta.participants.find((x) => normalizePhone(extractJid(x)) === uNum || extractJid(x) === userJid);
    return Boolean(p && (p.admin === "admin" || p.admin === "superadmin"));
  } catch {
    return false;
  }
}

async function getProfilePicBuffer(sock, jid) {
  const targetJid = extractJid(jid);
  if (!targetJid) return null;
  try {
    const url = await sock.profilePictureUrl(targetJid, "image");
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  } catch {
    return null;
  }
}

function attachBotEvents(sock, phone = "default") {
  console.log("BOT_HANDLER_ATTACHED", phone);

  sock.ev.on("group-participants.update", async ({ id, participants, action }) => {
    for (const u of participants || []) {
      const userJid = extractJid(u);
      if (!userJid) continue;
      const num = shortNum(userJid);
      const pic = await getProfilePicBuffer(sock, userJid);
      if (action === "add") {
        const txt = `نورت الجروب يا @${num} 😘\nزينو بيمسي عليك يعم 😋`;
        if (pic) await sendMediaStyled(sock, id, "image", pic, txt, null, [userJid]);
        else await sendStyled(sock, id, txt, null, [userJid]);
      }
      if (action === "remove") {
        const txt = `بايي بايي يا @${num} نورتنا لو حبيت ترجع تاني تنور ♥️`;
        if (pic) await sendMediaStyled(sock, id, "image", pic, txt, null, [userJid]);
        else await sendStyled(sock, id, txt, null, [userJid]);
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages }) => {
    const m = messages?.[0];
    const msg = unwrap(m?.message);
    if (!m || !msg) return;

    const jid = m.key?.remoteJid;
    if (!jid) return;
    const isGroup = jid.endsWith("@g.us");
    const sender = extractJid(m.key?.participant || m.key?.participantAlt || jid);
    const body = (
      msg.conversation ||
      msg.extendedTextMessage?.text ||
      msg.imageMessage?.caption ||
      msg.videoMessage?.caption ||
      ""
    ).trim();

    if (m.key?.id && !m.key?.fromMe) {
      const mediaType = msg.imageMessage ? "image" : msg.videoMessage ? "video" : msg.audioMessage ? "audio" : msg.documentMessage ? "document" : null;
      const mediaObj = msg.imageMessage || msg.videoMessage || msg.audioMessage || msg.documentMessage || null;
      msgCache[m.key.id] = { jid, sender, text: body || null, mediaType, mediaObj, ts: Date.now() };
      saveJson(CACHE_FILE, msgCache);
    }

    if (botData.muted[`${jid}:${sender}`] && !m.key?.fromMe) {
      try { await sock.sendMessage(jid, { delete: m.key }); } catch {}
      return;
    }

    if (isGroup && botData.antiLink[jid] && /(https?:\/\/|chat\.whatsapp\.com|t\.me)/i.test(body) && !m.key?.fromMe) {
      try { await sock.sendMessage(jid, { delete: m.key }); } catch {}
      return;
    }

    if (isGroup && Array.isArray(botData.antiWords[jid]) && !m.key?.fromMe) {
      const lower = body.toLowerCase();
      if (botData.antiWords[jid].some((w) => w && lower.includes(w.toLowerCase()))) {
        try { await sock.sendMessage(jid, { delete: m.key }); } catch {}
        return;
      }
    }

    if (isGroup && !m.key?.fromMe && body) {
      const key = `${jid}:${sender}`;
      const now = Date.now();
      const tr = botData.spamTracker[key] || { times: [], strikes: 0 };
      tr.times = tr.times.filter((t) => now - t < 5000);
      tr.times.push(now);
      if (tr.times.length >= 5) {
        tr.strikes += 1;
        tr.times = [];
        const mins = tr.strikes === 1 ? 5 : 10;
        botData.muted[key] = true;
        saveJson(DATA_FILE, botData);
        await sendStyled(sock, jid, `🚫 تم كتم @${shortNum(sender)} لمدة ${mins} دقائق بسبب السبام.`, m, [sender]);
        setTimeout(() => {
          delete botData.muted[key];
          saveJson(DATA_FILE, botData);
        }, mins * 60 * 1000);
      }
      botData.spamTracker[key] = tr;
      saveJson(DATA_FILE, botData);
    }

    if (!body) return;

    const normalized = cleanCmd(body);
    const parts = normalized.split(" ");
    const cmdTwo = parts.slice(0, 2).join(" ");
    const cmdOne = parts[0];
    const rest = body.indexOf(" ") >= 0 ? body.slice(body.indexOf(" ") + 1).trim() : "";

    const ctx = msg.extendedTextMessage?.contextInfo || msg.imageMessage?.contextInfo || msg.videoMessage?.contextInfo || {};
    const target = extractJid(ctx.participant || ctx.mentionedJid?.[0] || sender);

    if (botData.secretGame[jid] && !normalized.startsWith(".")) {
      const g = botData.secretGame[jid];
      if (normalized === g.word.toLowerCase()) {
        delete botData.secretGame[jid];
        saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `🏆 مبروك يا @${shortNum(sender)}! خمنت كلمة السر صح: *${g.word}*`, m, [sender]);
      }
    }
    if (botData.fastGame[jid] && !normalized.startsWith(".")) {
      delete botData.fastGame[jid];
      saveJson(DATA_FILE, botData);
      return sendStyled(sock, jid, `⚡ مبروك فزت يا @${shortNum(sender)}!`, m, [sender]);
    }
    if (botData.guessGame[jid] && /^[1-9]$|^[12][0-9]$|^30$/.test(normalized)) {
      const secretNum = botData.guessGame[jid];
      const userNum = Number(normalized);
      delete botData.guessGame[jid];
      saveJson(DATA_FILE, botData);
      return sendStyled(
        sock,
        jid,
        userNum === secretNum
          ? `🎯 جامد! رقمك *${userNum}* صح 100%!`
          : `🎲 اختارت *${userNum}* والرقم الصحيح كان *${secretNum}*.`,
        m
      );
    }

    if (!botData.publicMode && !isDev(m, sock, jid) && normalized.startsWith(".")) {
      return sendStyled(sock, jid, "🔒 البوت في وضع الخاص حالياً للمطورين فقط.", m);
    }

    const matchedKey =
      [".استرجاع صوره", ".استرجاع رسائل", ".عرضض قوي", ".بوت عام", ".بوت خاص", ".رخامه البوت", ".قفل الجروب", ".فتح الجروب", ".الغاء كتم", ".نسخ الجروب", ".اسم_جروب", ".رابط_الجروب", ".وصف_الجروب", ".حاله_البوت", ".مضاد_روابط", ".مضاد_كلمات", ".مضاد_سبام", ".تخمين_رقم", ".نسبه_غباء", ".نسبه_ذكاء", ".نسبه حب", ".زين_بيحب_رينو", ".كلمه_السر", ".اسرع_اجابه", ".صح_غلط", ".لو_خيروك", ".سحب صوره", ".اوامريي", ".بوتي", ".طرد", ".رول", ".كتم", ".تحكم", ".ترحيب", ".وداع", ".زوجني", ".طلاق", ".تثبيت", ".منشن", ".لخص", ".معلوماتي", ".وقت", ".نكته", ".حكمه", ".لغر", ".حقيقه", ".سؤال", ".صراحه", ".مستواي", ".قرعه", "الغاء_مضاد", ".حظك", ".احح", ".لقب", ".نرد", ".عمله", ".لون", ".اختار", ".عرض", "زينو", "استفسار", "بحبك", "مش_بحبك", "نور_عيوني", "بوت", "رينو", "محتاج", "زينن", "رنودتيي"].find(
        (k) => normalized === k || cmdTwo === k || cmdOne === k
      );

    if (matchedKey && botData.disabledCmds[matchedKey] && matchedKey !== ".تحكم" && !isDev(m, sock, jid)) {
      return sendStyled(sock, jid, `⛔ الأمر *${matchedKey}* متوقف حالياً.`, m);
    }

    const isDevCmd =
      normalized.startsWith(".استرجاع صوره") ||
      normalized.startsWith(".استرجاع رسائل") ||
      normalized.startsWith(".عرضض قوي") ||
      normalized.startsWith(".عرض") ||
      normalized.startsWith(".سحب صوره");

    if (isDevCmd && !isDev(m, sock, jid)) {
      return sendStyled(sock, jid, "هذا الأمر للمطورين الأعلى فقط.", m);
    }

    try {
      if (normalized.startsWith(".استرجاع صوره")) {
        const lastImg = Object.values(msgCache).reverse().find((x) => x.jid === jid && x.mediaType === "image" && x.mediaObj);
        if (!lastImg) return sendStyled(sock, jid, "⚠️ مفيش صورة ممسوحة محفوظة.", m);
        const stream = await downloadContentFromMessage(lastImg.mediaObj, "image");
        const chunks = [];
        for await (const ch of stream) chunks.push(ch);
        return sendMediaStyled(sock, jid, "image", Buffer.concat(chunks), "تم استرجاع الصوره بواسطه عمك زينو 😋", m);
      }

      if (normalized.startsWith(".استرجاع رسائل")) {
        const items = Object.values(msgCache).filter((x) => x.jid === jid && x.text).slice(-10);
        if (!items.length) return sendStyled(sock, jid, "⚠️ مفيش رسائل محفوظة.", m);
        const list = items.map((x, i) => `${i + 1}. ${x.text}`).join("\n");
        return sendStyled(sock, jid, `📩 الرسائل المحفوظة:\n${list}\n\nتم استرجاع الرسائل بواسطه عمك زينو 😋`, m);
      }

      if (normalized === ".عرض") {
        const qImg = ctx.quotedMessage?.imageMessage;
        if (!qImg) return sendStyled(sock, jid, "⚠️ اعمل ريبلاي على صورة بالأمر .عرض", m);
        const stream = await downloadContentFromMessage(qImg, "image");
        const chunks = [];
        for await (const ch of stream) chunks.push(ch);
        return sendMediaStyled(sock, jid, "image", Buffer.concat(chunks), "تم عرض الصورة 📸", m);
      }

      if (normalized.startsWith(".عرضض قوي")) {
        const q = ctx.quotedMessage;
        if (!q) return sendStyled(sock, jid, "⚠️ اعمل ريبلاي على أي رسالة أو ميديا بالأمر .عرضض قوي", m);
        if (q.imageMessage) {
          const stream = await downloadContentFromMessage(q.imageMessage, "image");
          const chunks = []; for await (const ch of stream) chunks.push(ch);
          return sendMediaStyled(sock, jid, "image", Buffer.concat(chunks), "عرض قوي لصورة 🔥", m);
        }
        if (q.videoMessage) {
          const stream = await downloadContentFromMessage(q.videoMessage, "video");
          const chunks = []; for await (const ch of stream) chunks.push(ch);
          return sendMediaStyled(sock, jid, "video", Buffer.concat(chunks), "عرض قوي لفيديو 🔥", m);
        }
        if (q.audioMessage) {
          const stream = await downloadContentFromMessage(q.audioMessage, "audio");
          const chunks = []; for await (const ch of stream) chunks.push(ch);
          return sock.sendMessage(jid, { audio: Buffer.concat(chunks), ptt: true, contextInfo: buildChannelContext() }, { quoted: m });
        }
        const txt = q.conversation || q.extendedTextMessage?.text || "محتوى غير نصي";
        return sendStyled(sock, jid, `📜 محتوى الرسالة:\n${txt}`, m);
      }

      if (normalized.startsWith(".سحب صوره")) {
        const pic = await getProfilePicBuffer(sock, target);
        if (!pic) return sendStyled(sock, jid, "⚠️ مفيش صورة ملف شخصي متاحة.", m);
        return sendMediaStyled(sock, jid, "image", pic, `صورة @${shortNum(target)}`, m, [target]);
      }

      if (normalized === ".بوت عام") {
        botData.publicMode = true; saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, "🌐 تم تفعيل وضع *البوت العام* — الكل يقدر يستخدمه في الشات.", m);
      }

      if (normalized === ".بوت خاص") {
        if (!isDev(m, sock, jid)) return sendStyled(sock, jid, "هذا الأمر للمطورين الأعلى فقط.", m);
        botData.publicMode = false; saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, "🔒 تم تفعيل وضع *البوت الخاص*.", m);
      }

      if (normalized === ".بوتي") {
        const ram = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
        return sendStyled(sock, jid, `📡 حالة الاتصال: متصل ومستقر ✅\n⚡ السرعة: فورية\n💾 الذاكرة: ${ram} MB\n🔥 التفاعل: 100%`, m);
      }

      if (normalized === ".اوامريي") return sendStyled(sock, jid, cmds.HELP_TEXT, m);

      if (normalized === ".رخامه البوت") {
        for (let i = 0; i < 20; i++) {
          await sendStyled(sock, jid, `(${i + 1}/20) زينو عمكم 🧛🏻جايي يرخم جاهزين 😋`, m);
          await sleep(250);
        }
        return;
      }

      const adminOnly = [".طرد", ".رول", ".قفل الجروب", ".فتح الجروب", ".كتم", ".الغاء كتم", ".نسخ الجروب", ".تحكم"];
      if (adminOnly.some((c) => normalized.startsWith(c)) && isGroup && !isDev(m, sock, jid)) {
        if (!(await isGroupAdmin(sock, jid, sender))) return sendStyled(sock, jid, "🛡️ الأمر ده للأدمن فقط.", m);
      }

      if (normalized.startsWith(".طرد") && isGroup) {
        await sock.groupParticipantsUpdate(jid, [target], "remove");
        return sendStyled(sock, jid, `ثواني ويطير @${shortNum(target)} برعايه 😋 ZAINO BOT`, m, [target]);
      }
      if (normalized.startsWith(".رول") && isGroup) {
        await sock.groupParticipantsUpdate(jid, [target], "promote");
        return sendStyled(sock, jid, `👑 تمت ترقية @${shortNum(target)} لأدمن.`, m, [target]);
      }
      if (normalized === ".قفل الجروب" && isGroup) {
        await sock.groupSettingUpdate(jid, "announcement");
        return sendStyled(sock, jid, "🔒 تم قفل الجروب — الأدمن فقط يقدر يتكلم.", m);
      }
      if (normalized === ".فتح الجروب" && isGroup) {
        await sock.groupSettingUpdate(jid, "not_announcement");
        return sendStyled(sock, jid, "🔓 تم فتح الجروب — الكل يقدر يتكلم.", m);
      }
      if (normalized.startsWith(".كتم") && isGroup) {
        botData.muted[`${jid}:${target}`] = true; saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `🔇 تم كتم @${shortNum(target)} وهتمسح رسائله تلقائياً.`, m, [target]);
      }
      if (normalized.startsWith(".الغاء كتم") && isGroup) {
        delete botData.muted[`${jid}:${target}`]; saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `🔊 تم إلغاء الكتم عن @${shortNum(target)}.`, m, [target]);
      }
      if (normalized === ".نسخ الجروب" && isGroup) {
        const meta = await sock.groupMetadata(jid);
        botData.backups[jid] = {
          subject: meta.subject,
          desc: meta.desc || "",
          participants: meta.participants.map((p) => extractJid(p)).filter(Boolean),
          savedAt: Date.now(),
        };
        saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `📦 تم النسخ برعايه زينوو 🧛🏻\nالاسم: ${meta.subject}\nالأعضاء: ${meta.participants.length}`, m);
      }
      if (normalized.startsWith(".تحكم")) {
        const [, action, ...cmdParts] = normalized.split(" ");
        const targetCmd = cmdParts.join(" ").trim();
        if (!action || !targetCmd || !["on", "off"].includes(action)) {
          return sendStyled(sock, jid, "⚙️ الاستخدام:\n.تحكم off .نكته\n.تحكم on .نكته", m);
        }
        if (action === "off") botData.disabledCmds[targetCmd] = true;
        else delete botData.disabledCmds[targetCmd];
        saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `✅ تم ${action === "off" ? "إيقاف" : "تشغيل"} الأمر: *${targetCmd}*`, m);
      }
      if (normalized.startsWith(".ترحيب") && isGroup) {
        const pic = await getProfilePicBuffer(sock, target);
        const txt = `نورت الجروب يا @${shortNum(target)} 😘\nزينو بيمسي عليك يعم 😋`;
        return pic ? sendMediaStyled(sock, jid, "image", pic, txt, m, [target]) : sendStyled(sock, jid, txt, m, [target]);
      }
      if (normalized.startsWith(".وداع") && isGroup) {
        const pic = await getProfilePicBuffer(sock, target);
        const txt = `بايي بايي يا @${shortNum(target)} نورتنا لو حبيت ترجع تاني تنور ♥️`;
        return pic ? sendMediaStyled(sock, jid, "image", pic, txt, m, [target]) : sendStyled(sock, jid, txt, m, [target]);
      }

      if (normalized.startsWith(".زوجني") && isGroup) {
        const meta = await sock.groupMetadata(jid);
        const members = meta.participants.map((p) => extractJid(p)).filter((id) => id && id !== sender);
        const partner = extractJid(ctx.participant || ctx.mentionedJid?.[0]) || pick(members);
        return sendStyled(sock, jid, `💍 تم عقد زواج الكتروني بواسطه المائذون زينو و البوت 😋😂 مبروك للعروسين @${shortNum(sender)} ❤️ @${shortNum(partner)}`, m, [sender, partner]);
      }
      if (normalized.startsWith(".طلاق") && isGroup) {
        const partner = extractJid(ctx.participant || ctx.mentionedJid?.[0] || sender);
        return sendStyled(sock, jid, `💔 للاسف اتطلقتو @${shortNum(sender)} و @${shortNum(partner)} لو حبين تتزوجو تاني اكتبو امر زوجني`, m, [sender, partner]);
      }
      if (normalized === ".تثبيت") {
        if (!ctx.stanzaId) return sendStyled(sock, jid, "📌 اعمل ريبلاي على الرسالة اللي عايز تثبتها.", m);
        await sock.sendMessage(jid, { pin: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, type: 1 });
        return sendStyled(sock, jid, "📌 تم تثبيت الرسالة في الشات.", m);
      }
      if (normalized === ".منشن" && isGroup) {
        const meta = await sock.groupMetadata(jid);
        const mentions = meta.participants.map((p) => extractJid(p)).filter(Boolean);
        return sendStyled(sock, jid, "📢 اسمعو في حد مهم عايز يقول حاجه 😂", m, mentions);
      }
      if (normalized === ".لخص") {
        const recent = Object.values(msgCache).filter((x) => x.jid === jid && x.text).slice(-100);
        if (!recent.length) return sendStyled(sock, jid, "📝 مفيش رسائل كافية للتلخيص.", m);
        const sample = recent.slice(-8).map((x, i) => `${i + 1}) ${x.text.slice(0, 40)}`).join("\n");
        return sendStyled(sock, jid, `📝 ملخص آخر ${recent.length} رسالة:\n${sample}`, m);
      }
      if (normalized === ".اسم_جروب" && isGroup) {
        const meta = await sock.groupMetadata(jid);
        return sendStyled(sock, jid, `🏷️ اسم الجروب: *${meta.subject}*\nبرعايه ZAINO BOT 😋`, m);
      }
      if (normalized === ".معلوماتي") {
        const num = shortNum(sender);
        return sendStyled(sock, jid, `🪪 معلوماتك:\n📱 الرقم/المعرف: ${num}\n📡 قوة الاتصال: ممتازة\n🚀 سرعة النت: مستقرة`, m, [sender]);
      }
      if (normalized === ".رابط_الجروب" && isGroup) {
        const code = await sock.groupInviteCode(jid);
        return sendStyled(sock, jid, `🔗 رابط الجروب:\nhttps://chat.whatsapp.com/${code}`, m);
      }
      if (normalized === ".وصف_الجروب" && isGroup) {
        const meta = await sock.groupMetadata(jid);
        return sendStyled(sock, jid, `📄 وصف الجروب:\n${meta.desc || "لا يوجد وصف."}`, m);
      }
      if (normalized === ".وقت") {
        const now = new Date().toLocaleTimeString("ar-EG", { timeZone: "Africa/Cairo" });
        return sendStyled(sock, jid, `🕒 الساعة الحالية: *${now}*`, m);
      }

      if (normalized === ".نكته") return sendStyled(sock, jid, pick(cmds.JOKES), m);
      if (normalized === ".حكمه") return sendStyled(sock, jid, pick(cmds.WISDOM), m);
      if (normalized === ".لغر") { const r = pick(cmds.RIDDLES); return sendStyled(sock, jid, `${r.q}\n\n*(الإجابة: ${r.a})*`, m); }
      if (normalized === ".حقيقه") return sendStyled(sock, jid, pick(cmds.FACTS), m);
      if (normalized === ".سؤال") return sendStyled(sock, jid, pick(cmds.QUESTIONS), m);
      if (normalized === ".صراحه") return sendStyled(sock, jid, pick(cmds.DARES_CONFESS), m);
      if (normalized === ".مستواي") {
        const lvl = isDev(m, sock, jid) ? "👑 مطور أعلى" : "👤 مستخدم عادي";
        return sendStyled(sock, jid, `📊 مستواك: *${lvl}*\n\nأرقام المطورين:\n01096593329\n01282655010`, m);
      }
      if (normalized === ".حاله_البوت") return sendStyled(sock, jid, "🟢 شغال تمام وفل", m);
      if (normalized === ".قرعه" && isGroup) {
        const meta = await sock.groupMetadata(jid);
        const u = extractJid(pick(meta.participants));
        return sendStyled(sock, jid, `🎯 القرعة وقعت على @${shortNum(u)}`, m, u ? [u] : []);
      }
      if (normalized === ".مضاد_روابط" && isGroup) { botData.antiLink[jid] = true; saveJson(DATA_FILE, botData); return sendStyled(sock, jid, "🛡️ تم تفعيل مضاد الروابط.", m); }
      if (normalized === "الغاء_مضاد" && isGroup) { delete botData.antiLink[jid]; delete botData.antiWords[jid]; saveJson(DATA_FILE, botData); return sendStyled(sock, jid, "✅ تم إلغاء المضادات في الجروب.", m); }
      if (normalized === ".مضاد_سبام" && isGroup) return sendStyled(sock, jid, "⚡ مضاد السبام شغال تلقائياً (5 دقائق ثم 10 دقائق).", m);
      if (normalized.startsWith(".مضاد_كلمات") && isGroup) {
        const w = rest.trim();
        if (!w) return sendStyled(sock, jid, "⚠️ اكتب الكلمة بعد .مضاد_كلمات", m);
        botData.antiWords[jid] = botData.antiWords[jid] || [];
        botData.antiWords[jid].push(w); saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `🚫 تم منع الكلمة: *${w}*`, m);
      }
      if (normalized === ".تخمين_رقم") { botData.guessGame[jid] = rand(1, 30); saveJson(DATA_FILE, botData); return sendStyled(sock, jid, "🔢 اختار رقم من 1 لـ 30 وابعته في رسالة.", m); }
      if (normalized === ".نسبه_غباء") { const p = rand(0, 100); return sendStyled(sock, jid, `🤡 نسبة الغباء: ${p}%\n${p < 50 ? "شكلك دمج واحنا مش عارفين" : "ايدا طلعت ذكيي يقصير"}`, m); }
      if (normalized === ".نسبه_ذكاء") { const p = rand(0, 100); return sendStyled(sock, jid, `🧠 نسبة الذكاء: ${p}%\n${p >= 50 ? "شكلك فاهم يولاا😋😂" : "اخونا الدمجج منور"}`, m); }
      if (normalized === ".حظك") { const p = rand(1, 100); return sendStyled(sock, jid, `🍀 حظك اليوم: ${p}%\n${p >= 50 ? "محظوظ ابن الايهه" : "فقريي من يومك حتي كمان قصير"}`, m); }
      if (normalized === ".نسبه حب") return sendStyled(sock, jid, `❤️ نسبة الحب: ${rand(80, 100)}% — مبروكك بيحبك اوي`, m);
      if (normalized === ".زين_بيحب_رينو") return sendStyled(sock, jid, "يا أجمل صدفة في عمري، وجودك لحاله بيخلي الدنيا أهدى وأحلى، وكل تفصيل فيكي بياخد قلبي من أول ثانية.\n\nزين بيحبك اويي يا رينو وهتجوزككك 😋", m);
      if (normalized === ".احح") return sendStyled(sock, jid, "انا بردانههه احح😂", m);
      if (normalized === ".لقب") return sendStyled(sock, jid, `🏅 لقبك: ${pick(cmds.TITLES)}`, m);
      if (normalized === ".كلمه_السر") {
        const item = pick(cmds.SECRET_WORDS);
        botData.secretGame[jid] = item; saveJson(DATA_FILE, botData);
        return sendStyled(sock, jid, `🕵️ لعبة كلمة السر!\nتلميح: ${item.hint}\nخمن الكلمة في الشات.`, m);
      }
      if (normalized === ".اسرع_اجابه") { botData.fastGame[jid] = true; saveJson(DATA_FILE, botData); return sendStyled(sock, jid, "⚡ أسرع واحد يبعت أي رسالة دلوقتي يكسب!", m); }
      if (normalized === ".نرد") return sendStyled(sock, jid, `🎲 النرد وقف على رقم: *${rand(1, 6)}*`, m);
      if (normalized === ".عمله") return sendStyled(sock, jid, `🪙 النتيجة: *${pick(["ملك 👑", "كتابة 📜"])}*`, m);
      if (normalized === ".صح_غلط") { const item = pick(cmds.TRUE_FALSE); return sendStyled(sock, jid, `${item.q}\n*(${item.a})*`, m); }
      if (normalized === ".لو_خيروك") return sendStyled(sock, jid, pick(cmds.THIS_OR_THAT), m);
      if (normalized === ".لون") return sendStyled(sock, jid, `🎨 اللون المختار: *${pick(cmds.COLORS)}*`, m);
      if (normalized === ".اختار") {
        const opts = rest.split(/\s+أو\s+|\s+او\s+|,|\|/i).map((s) => s.trim()).filter(Boolean);
        return sendStyled(sock, jid, opts.length >= 2 ? `🎯 بختار: *${pick(opts)}*` : "⚠️ اكتب اختيارين زي: .اختار شاي أو قهوة", m);
      }

      if (normalized === "زينو") return sendStyled(sock, jid, "دا عمك صاحب البوت يولا هتهزر ولا ايي", m);
      if (normalized === "استفسار") return sendStyled(sock, jid, "استفسر يا حيلتها — معرفش عيط بعيد", m);
      if (normalized === "بحبك") return sendStyled(sock, jid, "وانا مش بحبك يعباطه", m);
      if (normalized === "مش_بحبك") return sendStyled(sock, jid, "وحد قالك تحبني يا معفن انتا", m);
      if (normalized === "نور_عيوني") return sendStyled(sock, jid, "انتي نور عيوني وروحي وقلبي وبنوتي وحبيبتي بحبك اوي وربنا يخليكي ليا ينور عنيا بحبك اوي ولله يبنوتت قلبي يعيونيي ❤️❤️❤️💕💖", m);
      if (normalized === "بوت") {
        const k = `${jid}:${sender}`;
        const c = (botData.botSpam[k] || 0) + 1;
        botData.botSpam[k] = c; saveJson(DATA_FILE, botData);
        const r =
          c === 1 ? "نعم عايز اي متقرفناش" :
          c === 2 ? "عايز اي مني يعم بقا" :
          c === 3 ? "لو نادتني تاني هطلع ميتينك علفكره يبضان" :
          "طب تعال وربنا لااطلع ميتين اهلك يعيل يا سئييل";
        return sendStyled(sock, jid, r, m);
      }
      if (normalized === "رينو") return sendStyled(sock, jid, "دي مش خط احمر دي مصنع خطوط حمر بحبك يرنودتيي ❤️", m);
      if (normalized === "محتاج") return sendStyled(sock, jid, "محتاج زين في اي لو عايز حاجه مهمه اوي اكتب في اي سؤال في القناه او التشانل محتاجك يزين بس المهم في حاجه مهمه عشان هيطلع ميتينك لو حاجه تافهه", m);
      if (normalized === "زينن") return sendStyled(sock, jid, "زين بيحب وبيموت وبيعش رينو 🔥❤️", m);
      if (normalized === "رنودتيي") return sendStyled(sock, jid, "يا أغلى من عمري كله، وجودك لحاله بيخلي الدنيا تنور في عيني وكل لحظة معاكي بتحسسني إني ملكت العالم.\n\nزين بيحبك يا رينو ارقصيلو عشان خاطري انا 😋💃🏻", m);
    } catch (e) {
      console.log("CMD_ERR:", normalized, e?.message || e);
    }
  });
}

module.exports = { attachBotEvents };
