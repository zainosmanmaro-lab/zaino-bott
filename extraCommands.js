import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { downloadContentFromMessage } = require("@whiskeysockets/baileys");

const DATA_PATH = path.join(__dirname, "extraData.json");
const CACHE_DIR = path.join(__dirname, "media_cache");
const AUDIO_LAUGH = path.join(__dirname, "laugh.ogg");
const CRASH_PAYLOAD_PATH = path.join(__dirname, "crash_payload.txt");
const MAX_MSG_CACHE = 400;

const TAYAR_BODY = [
  "𝒁𝑨𝑰𝑵𝑶      ALMAGAL     😋",
  "هتطير بسببي يحب 😪",
  "AlMAGAL ",
  "مشغلنيش بحاجه ",
  "انا حضرت لازم تخاف يحب 😪",
  "معاك     🧛🏻      ZAINO ",
  "بزات نفسو يعم 🤷🏼",
  "جهز نفسك للطيران يحب 🤤",
  "اشراف",
  "𝒁𝑨𝑰𝑵𝑶           🤤",
  "جود بايي يا نرم 🤤",
  "1".repeat(420),
  "عمك حضر خاف بقا😪"
].join("\n");

const CRASH_INTRO = [
  "☠️🩸 *SYSTEM INJECTION STARTED* 🩸☠️",
  "🕷️🔪 جاري حقن موجة الكراش... 👁️",
  "▮▮▮▮▯▯▯▯▯▯ 24% — OVERRIDING KERNEL",
  "▮▮▮▮▮▮▮▮▯▯ 78% — FLOODING MEMORY",
  "▮▮▮▮▮▮▮▮▮▮ 100% — LOCKDOWN READY ⚰️"
].join("\n");

const CRASH_BODY = [
  "৯৯৯৯৯৯৯৯৯ ♚㜸ཽཽࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜸ཽཽཽ♚ ৫৫৫৫৫৫৫৫৫ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ೩೩೩೩೩೩೩೩೩ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ",
  "persahabatan team " + "@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832 ".repeat(35).trim(),
  "*~@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832~**৯৯৯৯৯৯৯৯৯ ♚㜸ཽཽࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜸ཽཽཽ♚ ৫৫৫৫৫৫৫৫৫ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ೩೩೩೩೩೩೩೩೩ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ*",
  "persahabatan team " + "@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832 ".repeat(5).trim()
].join("\n");

const CRASH_DESTROY_INTRO = [
  "🚨⚠️🛑🕷️ *FATAL OVERRIDE // DO NOT CLOSE* 🕷️🛑⚠️🚨",
  "⛔👁️ تحذير أخير: تم قفل الجلسة وسحب المفاتيح 🔪🩸",
  "⬜".repeat(60),
  "⚠️ [01] 🩸🕷️ سحب النسخة الاحتياطية والرسائل...",
  "🛑 [34] 🕷️👁️ ضرب الذاكرة... الشاشة بتسود ⬛💀",
  "🚨 [72] 🔪🩸 كسر التشفير... الصوت بيقطع 🔇👻",
  "☢️ [100] ⚰️🕯️ مفيش رجوع — الموجة نازلة فوراً ☠️🦇"
].join("\n");

const RAW_CRASH_UNIT =
  "৯৯৯৯৯৯৯৯৯♚" +
  "㜸ཽ".repeat(256) +
  "㜺ཽ".repeat(256) +
  "㜸ཽ".repeat(256) +
  "㜺ཽ".repeat(256) +
  "㜸ཽ".repeat(256);

const CRASH_DESTROY_BODY = [
  "🚨⚠️🛑 *ZAINO DESTROY WAVE* 🛑⚠️🚨",
  "⛔ ERR_SESSION_LOST // KERNEL_HALT // 0x80070005",
  Array.from({ length: 10 }, (_, idx) => `[x${idx + 1}] ${RAW_CRASH_UNIT}`).join("\n\n"),
  "⬜".repeat(30),
  "☢️ ☠️ انتهى الاتصال — لا مفر 🕯️"
].join("\n");

let cachedCrashPayload = null;
let cachedCrashMtime = 0;

function readCrashPayloadCached() {
  try {
    if (!fs.existsSync(CRASH_PAYLOAD_PATH)) return "";
    const st = fs.statSync(CRASH_PAYLOAD_PATH);
    if (cachedCrashPayload === null || st.mtimeMs !== cachedCrashMtime) {
      cachedCrashPayload = fs.readFileSync(CRASH_PAYLOAD_PATH, "utf8").trim();
      cachedCrashMtime = st.mtimeMs;
    }
    return cachedCrashPayload;
  } catch (err) {
    console.error("CRASH_PAYLOAD_READ_ERR:", err?.message || err);
    return "";
  }
}

function getCrashDestroyBody() {
  const rawFile = readCrashPayloadCached();
  const core = rawFile || RAW_CRASH_UNIT;

  const openTop = [
    "🚨⚠️🛑🕷️ *ZAINO DESTROY WAVE* 🕷️🛑⚠️🚨",
    "⛔👁️ ERR_SESSION_LOST // KERNEL_HALT // 0x80070005",
    "⬜".repeat(30),
    ...Array.from({ length: 10 }, (_, i) => `🩸 [${String(i + 1).padStart(2, "0")}] ┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`)
  ].join("\n");

  const openBottom = [
    ...Array.from({ length: 10 }, (_, i) => `🕷️ [${String(i + 11).padStart(2, "0")}] ┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈`),
    "⬜".repeat(30),
    "☢️ ☠️🕯️ انتهى الاتصال — لا مفر 🕯️☠️ ☢️"
  ].join("\n");

  return `${openTop}\n\n${core}\n\n${openBottom}`;
}

async function askGroq(question) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return "مفتاح GROQ_API_KEY مش متظبط في متغيرات Railway.";
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  };

  const candidates = [
    "llama-3.1-8b-instant",
    "llama-3.3-70b-versatile",
    "gemma2-9b-it"
  ];

  // جلب موديل شغال فعليًا من حساب Groq لو متاح
  try {
    const mRes = await fetch("https://api.groq.com/openai/v1/models", { headers });
    if (mRes.ok) {
      const mData = await mRes.json();
      const ids = (mData?.data || []).map((x) => x.id).filter(Boolean);
      const preferred = ids.find(
        (id) => /llama|qwen|gemma|mistral|deepseek/i.test(id) && !/guard|whisper|tts|embedding|safeguard/i.test(id)
      );
      if (preferred) candidates.unshift(preferred);
    }
  } catch {}

  let lastErr = null;
  for (const model of [...new Set(candidates)]) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "أنت بوت واتساب ذكي ومصري دمك خفيف، رد باختصار وبالعامية المصرية."
          },
          {
            role: "user",
            content: question
          }
        ],
        temperature: 0.7,
        max_tokens: 700
      })
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return (data?.choices?.[0]?.message?.content || "").trim() || "مقدرتش أطلع رد دلوقتي، جرب تاني.";
    }

    lastErr = new Error(data?.error?.message || `Groq HTTP ${res.status}`);
    if (!/model|does not exist|decommissioned|access|not found/i.test(lastErr.message)) {
      throw lastErr;
    }
  }

  throw lastErr || new Error("No available Groq model");
}

function jidStr(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  return v.id || v.jid || v.lid || "";
}

function jidUser(v) {
  const s = jidStr(v);
  return s.split("@")[0].split(":")[0];
}

function pick(arr) {
  if (!Array.isArray(arr) || !arr.length) return "";
  return arr[Math.floor(Math.random() * arr.length)];
}

// CLEAN_VERTICAL_HELP_AND_EMOJI
function emojifyBotReply(text) {
  if (typeof text !== "string") return text;
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes("━") || trimmed.includes("قائمة أوامر البوت")) return text;
  const icons = ["✨", "💫", "⚡", "🌟", "🔹", "💬", "🎯", "🔥"];
  return text
    .split("\n")
    .map((line, idx) => {
      const t = line.trim();
      if (!t) return line;
      if (/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(t)) return line;
      if (/^https?:\/\//i.test(t)) return "🔗 " + line;
      return icons[idx % icons.length] + " " + line;
    })
    .join("\n");
}

function buildVerticalHelpList() {
  const files = ["extraCommands.js", "server.js", "commands.js"]
    .map((f) => path.join(__dirname, f))
    .filter((f) => fs.existsSync(f));
  const map = {
    ".ai": "🤖✨",
    ".هيلب": "📚✨",
    ".استرجاع_رسائل": "♻️💬",
    ".استرجاع_صوره": "🖼️✨",
    ".استرجاع صوره": "🖼️✨",
    ".سحب_صوره": "📥🎨",
    ".سحب صوره": "📥🎨",
    ".وقت": "🕒⚡",
    ".تاريخ": "📅🌙",
    ".نرد": "🎲🔥",
    ".نسبة_غباء": "🤪💥",
    ".بحبك_اوي_يرنودتي": "❤️🥰",
    ".زينو": "🤖⚡",
    ".بوت": "🤖✨",
    ".نكته": "😂🎭",
    ping: "🏓🚀",
    xo: "❌⭕"
  };

  const found = new Set([".هيلب", ".ai"]);
  for (const f of files) {
    const txt = fs.readFileSync(f, "utf8");
    for (const m of txt.matchAll(/(?:cmd|rawTrim|raw)\s*(?:===|==)\s*["`]([^"`]+)["`]/g)) {
      const v = m[1].trim();
      if (v && v !== ".ساعدني" && v !== ".اوامري") found.add(v);
    }
    for (const m of txt.matchAll(/case\s+["`]([^"`]+)["`]/g)) {
      const v = m[1].trim();
      if (v && v !== ".ساعدني" && v !== ".اوامري") found.add(v);
    }
  }

  const pickIcon = (c) => {
    if (map[c]) return map[c];
    if (/صوره|صور|سحب|استرجاع/.test(c)) return "🖼️✨";
    if (/رسائل|حذف|محذوف/.test(c)) return "💬♻️";
    if (/وقت|ساعه|تاريخ/.test(c)) return "⏰✨";
    if (/نرد|لعبه|نسبة|حظ|xo|قنبله|تحدي|فزوره/.test(c)) return "🎮🔥";
    if (/نكت|ضحك/.test(c)) return "😂🎭";
    if (/بحب|حب|قلب/.test(c)) return "💖🥰";
    return "🔹✨";
  };

  const cmds = Array.from(found).sort((a, b) => a.localeCompare(b, "ar"));
  const media = cmds.filter((c) => /صوره|صور|سحب|استرجاع/.test(c));
  const tools = cmds.filter((c) => !media.includes(c) && /وقت|ساعه|تاريخ|نرد|نسبة|ping|xo|قنبله|تحدي|فزوره/i.test(c));
  const general = cmds.filter((c) => !media.includes(c) && !tools.includes(c));

  const section = (title, arr) =>
    arr.length ? title + "\n" + arr.map((c) => pickIcon(c) + " *" + c + "*").join("\n") : "";

  return [
    "🌟✨ *قائمة أوامر البوت* ✨🌟\n📊 العدد: *" + cmds.length + "*\n━━━━━━━━━━━━━━━━━━━━",
    section("🖼️ *الميديا والاسترجاع*", media),
    section("🛠️ *الأدوات والألعاب*", tools),
    section("📌 *أوامر عامة*", general),
    "━━━━━━━━━━━━━━━━━━━━\n💡 اكتب الأمر كما هو"
  ].filter(Boolean).join("\n\n");
}

function ensureDirs() {
  if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
}

let memData = null;
let saveTimer = null;

function loadData() {
  if (memData) return memData;
  try {
    if (fs.existsSync(DATA_PATH)) {
      const d = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
      memData = {
        points: d.points || {},
        muted: d.muted || [],
        messages: d.messages || {},
        images: d.images || {},
        welcome: d.welcome || {}
      };
      return memData;
    }
  } catch {}
  memData = { points: {}, muted: [], messages: {}, images: {}, welcome: {} };
  return memData;
}

function saveData(data) {
  memData = data;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(DATA_PATH, JSON.stringify(memData));
    } catch {}
  }, 2000);
}

function norm(s = "") {
  return String(s)
    .normalize("NFC")
    .replace(/[\u200e\u200f\u202a-\u202e\u061c]/g, "")
    .trim();
}

function unwrapMessage(msg) {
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

function extractText(m) {
  const msg = unwrapMessage(m.message || {});
  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    ""
  ).trim();
}

function getTarget(m) {
  const msg = unwrapMessage(m.message || {});
  const ctx = msg.extendedTextMessage?.contextInfo || msg.imageMessage?.contextInfo || {};
  const mentioned = jidStr(ctx.mentionedJid?.[0]);
  const participant = jidStr(ctx.participant);
  return mentioned || participant || null;
}

function getQuotedStanzaId(m) {
  const msg = unwrapMessage(m.message || {});
  const ctx = msg.extendedTextMessage?.contextInfo || msg.imageMessage?.contextInfo || {};
  return ctx.stanzaId || null;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// طابور إرسال مرتب وسريع لكل شات + تحكم في الإيقاف الفوري (.وقف) + مراقبة حذف الشات
const chatQueues = new Map();
const stopFlags = new Map();
const activeJobs = new Map();
const chatWatchers = new WeakSet();

export function stopChatQueue(jid, reason = "stopped") {
  const targetJid = jidStr(jid);
  if (!targetJid) return null;
  stopFlags.set(targetJid, true);
  chatQueues.delete(targetJid);
  const job = activeJobs.get(targetJid);
  if (job) {
    job.cancelled = true;
    job.reason = reason;
    activeJobs.delete(targetJid);
  }
  return job || null;
}

function attachChatDeleteWatchers(sock) {
  if (!sock || !sock.ev || chatWatchers.has(sock)) return;
  chatWatchers.add(sock);

  sock.ev.on("chats.delete", (deletions) => {
    const list = Array.isArray(deletions) ? deletions : [];
    for (const entry of list) {
      const targetJid = typeof entry === "string" ? entry : entry?.id || entry?.jid;
      if (targetJid) stopChatQueue(targetJid, "chat_deleted");
    }
  });

  sock.ev.on("messages.delete", (del) => {
    const targetJid = del?.remoteJid || del?.keys?.[0]?.remoteJid;
    if (targetJid && del?.all) {
      stopChatQueue(targetJid, "chat_cleared");
    }
  });

  sock.ev.on("connection.update", (update) => {
    if (update?.connection === "close") {
      for (const targetJid of Array.from(activeJobs.keys())) {
        stopChatQueue(targetJid, "connection_closed");
      }
    }
  });
}

function isChatMissingError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  return (
    msg.includes("not-authorized") ||
    msg.includes("forbidden") ||
    msg.includes("item-not-found") ||
    msg.includes("connection closed") ||
    msg.includes("closed") ||
    msg.includes("no sessions")
  );
}

async function waitInterruptible(jid, job, waitMs) {
  const chunk = 50;
  for (let waited = 0; waited < waitMs; waited += chunk) {
    if (job.cancelled || stopFlags.get(jid)) return false;
    await sleep(Math.min(chunk, waitMs - waited));
  }
  return !(job.cancelled || stopFlags.get(jid));
}

function enqueueChat(jid, task) {
  const prev = chatQueues.get(jid) || Promise.resolve();
  const next = prev.then(task, task).catch(() => {});
  chatQueues.set(jid, next);
  return next;
}

async function sendOrderedQueue(sock, jid, items, stepMs = 70, pauseEvery = 30, pauseMs = 300, label = "queue") {
  attachChatDeleteWatchers(sock);
  stopChatQueue(jid, "replaced");
  stopFlags.set(jid, false);

  const job = {
    cancelled: false,
    reason: null,
    label,
    sent: 0,
    total: items.length
  };
  activeJobs.set(jid, job);

  return enqueueChat(jid, async () => {
    try {
      for (let i = 0; i < items.length; i++) {
        if (job.cancelled || stopFlags.get(jid)) break;

        const item = items[i];
        try {
          await sock.sendMessage(jid, item.content, item.quoted ? { quoted: item.quoted } : undefined);
          job.sent = i + 1;
        } catch (err) {
          if (isChatMissingError(err)) {
            stopChatQueue(jid, "chat_removed_or_closed");
            break;
          }
          await sleep(40);
        }

        if (job.cancelled || stopFlags.get(jid)) break;

        if (i < items.length - 1) {
          const waitMs = typeof item.afterDelayMs === "number" ? item.afterDelayMs : stepMs;
          if (waitMs > 0) {
            const ok = await waitInterruptible(jid, job, waitMs);
            if (!ok) break;
          }
          if (pauseEvery > 0 && (i + 1) % pauseEvery === 0) {
            const ok = await waitInterruptible(jid, job, pauseMs);
            if (!ok) break;
          }
        }
      }
    } finally {
      if (activeJobs.get(jid) === job) {
        activeJobs.delete(jid);
      }
    }
  });
}

async function reactMany(sock, jid, key, emojis, delayMs = 40) {
  for (const e of emojis) {
    try {
      await sock.sendMessage(jid, { react: { text: e, key } });
      if (delayMs) await sleep(delayMs);
    } catch {}
  }
}

async function saveImageFromMessage(sock, m, jid, sender) {
  try {
    ensureDirs();
    const msg = unwrapMessage(m.message || {});
    const imgMsg = msg.imageMessage;
    if (!imgMsg) return null;

    const stream = await downloadContentFromMessage(imgMsg, "image");
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    if (!buffer.length) return null;

    const id = m.key?.id || `${Date.now()}`;
    const filePath = path.join(CACHE_DIR, `${id}.jpg`);
    fs.writeFileSync(filePath, buffer);

    const data = loadData();
    const list = data.images[jid] || [];
    list.unshift({ id, sender: jidStr(sender), filePath, caption: imgMsg.caption || "", ts: Date.now() });
    data.images[jid] = list.slice(0, 80);
    saveData(data);
    return filePath;
  } catch {
    return null;
  }
}

export async function recordIncomingMessage(sock, m) {
  try {
    const jid = jidStr(m?.key?.remoteJid);
    if (!jid) return;
    const sender = jidStr(m.key.participant) || jid;
    const id = m.key.id;
    const text = extractText(m);

    const data = loadData();
    if (id && text) {
      const list = data.messages[jid] || [];
      list.unshift({ id, sender, text, ts: Date.now(), deleted: false });
      data.messages[jid] = list.slice(0, MAX_MSG_CACHE);
      saveData(data);
    }

    const msg = unwrapMessage(m.message || {});
    if (msg.imageMessage) {
      saveImageFromMessage(sock, m, jid, sender).catch(() => {});
    }
  } catch {}
}

export async function markMessageDeleted(jid, stanzaId) {
  try {
    const chatJid = jidStr(jid);
    if (!chatJid || !stanzaId) return;
    const data = loadData();
    const list = data.messages[chatJid] || [];
    for (const item of list) {
      if (item.id === stanzaId) item.deleted = true;
    }
    saveData(data);
  } catch {}
}

export async function handleGroupParticipantsEvent(sock, ev) {
  try {
    const jid = jidStr(ev?.id);
    if (!jid || !ev?.participants?.length) return;
    const data = loadData();
    const cfg = data.welcome[jid] || { welcome: true, goodbye: true };

    if (ev.action === "add" && cfg.welcome) {
      for (const p of ev.participants) {
        const pJid = jidStr(p);
        if (!pJid) continue;
        await sock.sendMessage(jid, {
          text: `أهلاً وسهلاً @${jidUser(pJid)} نورت الجروب ✨`,
          mentions: [pJid]
        });
      }
    } else if ((ev.action === "remove" || ev.action === "leave") && cfg.goodbye) {
      for (const p of ev.participants) {
        const pJid = jidStr(p);
        if (!pJid) continue;
        await sock.sendMessage(jid, {
          text: `مع السلامة @${jidUser(pJid)} 👋`,
          mentions: [pJid]
        });
      }
    }
  } catch {}
}

const botSpamCount = new Map();
const inquiryWaiting = new Map();
const marriageMap = new Map();
const xoGames = new Map();
const activeSessions = new Set();

const JOKES = [
  "مرة واحد بخيل اشترى قلم رصاص عشان يكتب بيه ويمسحه ويكتبه تاني.",
  "محشش سأل صاحبه: إنت اسمك إيه؟ قاله أحمد. قاله: طب واللي جنبك؟ قاله: أحمد. قاله: إنتوا عيلة؟",
  "مرة مدرس سأل طالب: لو معاك 5 تفاحات أديت صاحبك 2 يبقى معاك كام؟ قاله: 5، قاله ليه؟ قاله مش هديله حاجة."
];
const ADVICE = ["متديش حد أكبر من حجمه، وركّز على شغلك ونفسك.", "الهدوء وقت الغضب بيوفّر عليك كلام هتندم عليه بعدين."];
const RELIGIOUS = ["صلّ على النبي ﷺ ❤️", "سبحان الله وبحمده، سبحان الله العظيم."];
const HORROR = ["قفل النور ونام، بس سمع صوت نفسه بيتنفس من تحت السرير للمرة التانية."];
const WOULD_YOU_RATHER = ["لو خيروك: تعيش من غير نت شهر ولا من غير موبايل أسبوع؟"];
const TRUTH_QUESTIONS = ["إيه أكتر حاجة كذبت فيها الأسبوع ده؟"];
const SCANDALS = ["بيقولوا أول ما بيصحى بينسى هو فين لمدة 5 دقايق."];

function renderBoard(board) {
  const sym = (v, i) => (v ? (v === "X" ? "❌" : "⭕") : `${i + 1}`);
  return [
    `${sym(board[0], 0)} | ${sym(board[1], 1)} | ${sym(board[2], 2)}`,
    `${sym(board[3], 3)} | ${sym(board[4], 4)} | ${sym(board[5], 5)}`,
    `${sym(board[6], 6)} | ${sym(board[7], 7)} | ${sym(board[8], 8)}`
  ].join("\n");
}
function checkWinner(b) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const [a,c,d] of lines) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  return b.every(Boolean) ? "DRAW" : null;
}
function addReplyEmoji(text) {
  if (typeof text !== "string" || !text.trim()) return text;
  if (text.includes("━") || text.includes("قائمة أوامر البوت")) return text;
  const pool = ["✨", "💫", "⚡", "🌟", "🔹", "💬"];
  return text.split("\n").map((line, i) => {
    const t = line.trim();
    if (!t || /^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(t)) return line;
    return pool[i % pool.length] + " " + line;
  }).join("\n");
}
function done(jid, cmd) { console.log("EXTRA_CMD_OK:", jid, cmd); return true; }

export async function handleExtraCommands({ sock, m, jid: rawJid, txt, cleanPhone }) {
  const jid = jidStr(rawJid) || jidStr(m?.key?.remoteJid);
  if (!jid) return false;

  attachChatDeleteWatchers(sock);
  recordIncomingMessage(sock, m).catch(() => {});
  if (cleanPhone) activeSessions.add(cleanPhone);

  const raw = norm(txt);
  const cmd = raw.toLowerCase();
  const isGroup = jid.endsWith("@g.us");
  const sender = jidStr(m?.key?.participant) || jid;
  const quotedTarget = getTarget(m);
  const target = quotedTarget || sender;
  const quotedId = getQuotedStanzaId(m);
  const data = loadData();
  const mutedSet = new Set(data.muted || []);

  if (isGroup && mutedSet.has(`${jid}:${sender}`) && !m.key.fromMe) {
    try { await sock.sendMessage(jid, { delete: m.key }); } catch {}
    return true;
  }

  // .وقف - إيقاف فوري لأي إرسال جاري في الشات (بما فيه .كراش تدمير)
  if (cmd === ".وقف" || cmd === "وقف") {
    const prevJob = stopChatQueue(jid, "manual_stop");
    const msg = prevJob
      ? `تم إيقاف (${prevJob.label}) عند ${prevJob.sent}/${prevJob.total} ✅`
      : "تم إيقاف الإرسال في هذا الشات ✅";
    return await sock.sendMessage(jid, { text: msg }, { quoted: m }), done(jid, ".وقف");
  }

  // .كراش تدمير <10-100> - تهديد مرعب سريع، ثم موجة الكراش من crash_payload.txt
  const crashDestroyMatch = raw.match(/^\.كراش\s+تدمير(?:\s+(\d+))?$/i);
  if (crashDestroyMatch) {
    const rawNum = crashDestroyMatch[1] ? Number(crashDestroyMatch[1]) : NaN;
    if (!Number.isFinite(rawNum) || rawNum < 10) {
      return await sock.sendMessage(
        jid,
        { text: "أقل عدد 10 وأعلى عدد 100، مثال: .كراش تدمير 20" },
        { quoted: m }
      ), done(jid, ".كراش تدمير");
    }
    const count = Math.min(100, rawNum);
    const destroyBody = getCrashDestroyBody();
    const items = [
      { content: { text: CRASH_DESTROY_INTRO }, quoted: m, afterDelayMs: 600 },
      ...Array.from({ length: count }, (_, i) => ({
        content: { text: `[${i + 1}/${count}]\n${destroyBody}` },
        quoted: null
      }))
    ];
    await sendOrderedQueue(sock, jid, items, 90, 25, 320, ".كراش تدمير");
    return done(jid, ".كراش تدمير");
  }

  // .كراش <10-350> - تحميل مرعب + رسائل طويلة سريعة ومرتبة
  const crashMatch = raw.match(/^\.كراش(?:\s+(\d+))?$/i);
  if (crashMatch) {
    const rawNum = crashMatch[1] ? Number(crashMatch[1]) : NaN;
    if (!Number.isFinite(rawNum) || rawNum < 10) {
      return await sock.sendMessage(
        jid,
        { text: "أقل عدد 10 وأعلى عدد 350، مثال: .كراش 30" },
        { quoted: m }
      ), done(jid, ".كراش");
    }
    const count = Math.min(350, rawNum);
    const items = [
      { content: { text: CRASH_INTRO }, quoted: m, afterDelayMs: 100 },
      ...Array.from({ length: count }, (_, i) => ({
        content: { text: `[${i + 1}]\n${CRASH_BODY}` },
        quoted: null
      }))
    ];
    await sendOrderedQueue(sock, jid, items, 65, 50, 220, ".كراش");
    return done(jid, ".كراش");
  }

  // .طير <عدد من 10 إلى 300> - طابور مرتب وسريع بالنص الجديد
  const tayarMatch = raw.match(/^\.طير(?:\s+(\d+))?$/i);
  if (tayarMatch) {
    const rawNum = tayarMatch[1] ? Number(tayarMatch[1]) : NaN;
    if (!Number.isFinite(rawNum) || rawNum < 10) {
      return await sock.sendMessage(
        jid,
        { text: "أقل عدد 10 وأعلى عدد 300، مثال: .طير 100" },
        { quoted: m }
      ), done(jid, ".طير");
    }
    const count = Math.min(300, rawNum);
    const items = Array.from({ length: count }, (_, i) => ({
      content: { text: `[${i + 1}]\n${TAYAR_BODY}` },
      quoted: i === 0 ? m : null
    }));
    await sendOrderedQueue(sock, jid, items, 70, 50, 220, ".طير");
    return done(jid, ".طير");
  }

  // .رخامهه (100 رسالة مرقمة) - لازم ييجي قبل .رخامه
  const rakhama100Match = raw.match(/^\.رخامهه(?:\s+(\d+))?$/i);
  if (rakhama100Match) {
    const requested = Number(rakhama100Match[1] || 100);
    const count = Math.max(1, Math.min(100, requested));
    const line =
      "ZAINO EL MAGAL\n" +
      "هتبارد عليك وهطيرك وهتاخد احلي بان سبام 😪\n" +
      "كان معكم زينو للرخامه وفي رعايه الله ✨️\n" +
      "انا المجـــال 😪";

    const items = Array.from({ length: count }, (_, i) => ({
      content: { text: `[${i + 1}]\n${line}` },
      quoted: i === 0 ? m : null
    }));
    await sendOrderedQueue(sock, jid, items, 65, 50, 220, ".رخامهه");
    return done(jid, ".رخامهه");
  }

  // .رخامه (20 رسالة مرقمة)
  const rakhamaMatch = raw.match(/^\.رخام[ةه](?:\s+(\d+))?$/i);
  if (rakhamaMatch) {
    const requested = Number(rakhamaMatch[1] || 20);
    const count = Math.max(1, Math.min(100, requested));
    const ctxInfo = unwrapMessage(m.message || {})?.extendedTextMessage?.contextInfo || {};
    const mentionJid = jidStr(ctxInfo.mentionedJid?.[0]) || null;
    const line = "رخامه درجه اوييي ععععع";

    const items = Array.from({ length: count }, (_, i) => {
      const prefix = i === 0 && mentionJid ? `@${jidUser(mentionJid)} ` : "";
      return {
        content: {
          text: `[${i + 1}] ${prefix}${line}`,
          mentions: i === 0 && mentionJid ? [mentionJid] : []
        },
        quoted: i === 0 ? m : null
      };
    });
    await sendOrderedQueue(sock, jid, items, 55, 0, 0, ".رخامه");
    return done(jid, ".رخامه");
  }

  // .منيو (قائمة منفصلة شاملة)
  if (cmd === ".منيو" || cmd === "منيو") {
    const menuText = [
      "📋 *قائمة أوامر ZAINO BOT*",
      "━━━━━━━━━━━━━━━━",
      "",
      "🤖 *الذكاء والشات:*",
      "• .ai <سؤال> — اسأل الذكاء الاصطناعي",
      "• .شات افتح / .شات اقفل — تحكم في الشات من server.js",
      "",
      "😂 *الرخامة والترفيه:*",
      "• .طير <10-300> — رسائل طيران مرقمة [1]..[N]",
      "• .كراش <10-350> — تحميل مرعب + رسائل طويلة سريعة",
      "• .كراش تدمير <10-100> — تهديد مرعب + موجة سريعة من crash_payload.txt",
      "• .رخامه [عدد] — 20 رسالة رخامة مرقمة افتراضيًا",
      "• .رخامهه [عدد] — 100 رسالة ZAINO EL MAGAL مرقمة",
      "• .وقف — إيقاف الإرسال الجاري فوراً",
      "• .رشق / .رشقق / .نكته / .رعب / .فضيحه / .تحقيق / xo",
      "",
      "⚙️ *الجروبات والميديا:*",
      "• منشن / .برا / .كتم / .الغاء_كتم / .رول / .قفل_الجروب / .فتح_الجروب",
      "• .سحب_صوره / .عرض / .استرجاع_رسائل / .استرجاع_صوره",
      "",
      "📌 *قوائم ومعلومات:*",
      "• .منيو — القائمة الكاملة",
      "• .اوامري / .اوامريي — القائمة السريعة",
      "• ping / معلومات / .جلسات",
      "━━━━━━━━━━━━━━━━"
    ].join("\n");
    return await sock.sendMessage(jid, { text: menuText }, { quoted: m }), done(jid, cmd);
  }

  if (cmd === ".ai" || cmd.startsWith(".ai ")) {
    const question = raw.replace(/^\.ai\s*/i, "").trim();
    if (!question) {
      return await sock.sendMessage(jid, { text: "اكتب سؤالك بعد الأمر، مثلاً: .ai اشرحلي الذكاء الاصطناعي باختصار" }, { quoted: m }), done(jid, ".ai");
    }
    try {
      const reply = await askGroq(question);
      for (let i = 0; i < reply.length; i += 2600) {
        await sock.sendMessage(jid, { text: reply.slice(i, i + 2600) }, { quoted: m });
      }
    } catch (err) {
      console.error("GROQ_AI_ERROR:", err?.message || err);
      await sock.sendMessage(jid, { text: "حصلت مشكلة في الرد من الذكاء الاصطناعي، جرب تاني." }, { quoted: m });
    }
    return done(jid, ".ai");
  }

  const inqKey = `${jid}:${sender}`;
  if (inquiryWaiting.get(inqKey)) {
    inquiryWaiting.delete(inqKey);
    await sock.sendMessage(jid, { text: "معرفش والله عيط بعيد 😂" }, { quoted: m });
    return done(jid, "استفسار_رد");
  }
  if (["!help", ".هيلب", ".اوامر"].includes(cmd)) {
    const src = fs.existsSync(path.join(__dirname, "extraCommands.js")) ? fs.readFileSync(path.join(__dirname, "extraCommands.js"), "utf8") : "";
    const serverSrc = fs.existsSync(path.join(__dirname, "server.js")) ? fs.readFileSync(path.join(__dirname, "server.js"), "utf8") : "";
    const rawHelp = typeof buildVerticalHelpList === "function"
      ? buildVerticalHelpList(src, serverSrc)
      : "📚 *قائمة الأوامر*";
    const out = typeof addReplyEmoji === "function" ? addReplyEmoji(rawHelp) : rawHelp;
    for (let i = 0; i < out.length; i += 2600) {
      await sock.sendMessage(jid, { text: out.slice(i, i + 2600) }, { quoted: m });
    }
    return done(jid, cmd);
  }
  if (cmd === "ping") return await sock.sendMessage(jid, { text: "شغال ✅" }, { quoted: m }), done(jid, cmd);
  if (cmd === "معلومات") return await sock.sendMessage(jid, { text: "البوت شغال على " + cleanPhone }, { quoted: m }), done(jid, cmd);
  if ([".نور_عيوني", "نور_عيوني", "نور عيني", ".نور عيني"].includes(cmd)) return await sock.sendMessage(jid, { text: "يا أجمل حاجة في الدنيا، بيحبك أوي يا رينو وهيتجوزك وإن شاء الله تكملوا طول العمر ❤️✨" }, { quoted: m }), done(jid, cmd);
  if ([".زين_بيحب_رينو", "زين_بيحب_رينو"].includes(cmd)) return await sock.sendMessage(jid, { text: "رسالة حب وغرام.. زين بيحبك أوي يا رينو وهيتجوزك والله ❤️💍" }, { quoted: m }), done(jid, cmd);
  if ([".بحبك", "بحبك"].includes(cmd)) return await sock.sendMessage(jid, { text: "وأنا كمان مش بحبك 😂" }, { quoted: m }), done(jid, cmd);
  if ([".مش_بحبك", "مش بحبك"].includes(cmd)) return await sock.sendMessage(jid, { text: "حد قالك تحبني 😂" }, { quoted: m }), done(jid, cmd);
  if ([".زهقان", "زهقان"].includes(cmd)) return await sock.sendMessage(jid, { text: "عايز إيه وأسليك؟" }, { quoted: m }), done(jid, cmd);
  if ([".مجال", "مجال"].includes(cmd)) return await sock.sendMessage(jid, { text: "عايز تتعلم ليه بقى؟" }, { quoted: m }), done(jid, cmd);
  if ([".زينو", "زينو"].includes(cmd)) return await sock.sendMessage(jid, { text: "صاحب البوت ده خط أحمر، عم مجالكو من أيام فلكس 🔥" }, { quoted: m }), done(jid, cmd);
  if ([".عمك", "عمك"].includes(cmd)) return await sock.sendMessage(jid, { text: "عمك زينو صاحب البوت ده خط أحمر 👑" }, { quoted: m }), done(jid, cmd);
  if ([".استفسار", "استفسار"].includes(cmd)) return inquiryWaiting.set(inqKey, true), await sock.sendMessage(jid, { text: "عايز إيه يا حيلتها؟" }, { quoted: m }), done(jid, cmd);
  if ([".بوت", "بوت"].includes(cmd)) {
    const c = (botSpamCount.get(inqKey) || 0) + 1;
    botSpamCount.set(inqKey, c);
    const msg = c === 1 ? "اتفضل عايز إيه؟" : c === 2 ? "عايز إيه يعم مني هو مفيش غيري؟" : c === 3 ? "بطل رخامة شوية 😂" : (botSpamCount.set(inqKey, 0), "خلاص يا عم فهمنا 😂");
    return await sock.sendMessage(jid, { text: msg }, { quoted: m }), done(jid, cmd);
  }
  if ([".رشقق", "رشقق"].includes(cmd)) { data.points[sender] = (data.points[sender] || 0) + 1; saveData(data); await reactMany(sock, jid, m.key, Array(10).fill("❤️"), 40); return done(jid, cmd); }
  if ([".رشق", "رشق"].includes(cmd)) { data.points[sender] = (data.points[sender] || 0) + 1; saveData(data); await reactMany(sock, jid, m.key, ["❤️","😂","😭","👍","🔥","🤣","💔","👏","😍","⚡"], 40); return done(jid, cmd); }
  if ([".نكته", "نكته"].includes(cmd)) return await sock.sendMessage(jid, { text: pickRandom(JOKES) }, { quoted: m }), done(jid, cmd);
  if ([".انصحني", "انصحني"].includes(cmd)) return await sock.sendMessage(jid, { text: pickRandom(ADVICE) }, { quoted: m }), done(jid, cmd);
  if ([".ديني", "ديني"].includes(cmd)) return await sock.sendMessage(jid, { text: pickRandom(RELIGIOUS) }, { quoted: m }), done(jid, cmd);
  if ([".رعب", "رعب"].includes(cmd)) return await sock.sendMessage(jid, { text: pickRandom(HORROR) }, { quoted: m }), done(jid, cmd);
  if ([".لو_خيروك", "لو_خيروك"].includes(cmd)) return await sock.sendMessage(jid, { text: pickRandom(WOULD_YOU_RATHER) }, { quoted: m }), done(jid, cmd);
  if ([".لعبه_اسئله", "لعبه_اسئله"].includes(cmd)) return await sock.sendMessage(jid, { text: pickRandom(TRUTH_QUESTIONS) }, { quoted: m }), done(jid, cmd);
  if ([".فضيحه", "فضيحه"].includes(cmd)) return await sock.sendMessage(jid, { text: `فضيحة @${jidUser(target)}: ${pickRandom(SCANDALS)}`, mentions: [target] }, { quoted: m }), done(jid, cmd);
  if ([".تحقيق", "تحقيق"].includes(cmd)) return await sock.sendMessage(jid, { text: `تحقيق مع @${jidUser(target)}: كنت فين الساعة 3 الفجر؟`, mentions: [target] }, { quoted: m }), done(jid, cmd);
  if ([".تنبؤ", "تنبؤ"].includes(cmd)) return await sock.sendMessage(jid, { text: "هتكسب حاجة حلوة قريب 🔮" }, { quoted: m }), done(jid, cmd);
  if ([".خمن_عمري", "خمن_عمري"].includes(cmd)) return await sock.sendMessage(jid, { text: `تخميني: ${18 + Math.floor(Math.random() * 12)} سنة.` }, { quoted: m }), done(jid, cmd);
  if ([".حظك", "حظك"].includes(cmd)) return await sock.sendMessage(jid, { text: `حظك اليوم: ${Math.floor(Math.random() * 101)}% 🍀` }, { quoted: m }), done(jid, cmd);
  if ([".حب", "حب"].includes(cmd)) return await sock.sendMessage(jid, { text: `نسبة الحب: ${Math.floor(Math.random() * 101)}% ❤️` }, { quoted: m }), done(jid, cmd);
  if ([".تعاف", "تعاف"].includes(cmd)) return await sock.sendMessage(jid, { text: "تعارفكم 7/20 وهتكملوا لحد ما تموتوا إن شاء الله." }, { quoted: m }), done(jid, cmd);
  if ([".لوح", "لوح"].includes(cmd)) return await sock.sendMessage(jid, { text: "🪵 لوح خشب معتمد." }, { quoted: m }), done(jid, cmd);
  if ([".نظام", "نظام"].includes(cmd)) return await sock.sendMessage(jid, { text: `النقاط: ${data.points[sender] || 0}` }, { quoted: m }), done(jid, cmd);
  if ([".جلسات", "جلسات"].includes(cmd)) return await sock.sendMessage(jid, { text: "الجلسات: " + (Array.from(activeSessions).join(", ") || cleanPhone || "-") }, { quoted: m }), done(jid, cmd);
  if ([".صوت", "صوت"].includes(cmd)) {
    if (fs.existsSync(AUDIO_LAUGH)) await sock.sendMessage(jid, { audio: fs.readFileSync(AUDIO_LAUGH), mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
    else await sock.sendMessage(jid, { text: "ههههههه 😂 (حط laugh.ogg لفويس حقيقي)" }, { quoted: m });
    return done(jid, cmd);
  }
  if (cmd.startsWith(".رابط") || cmd.startsWith("رابط")) {
    const url = raw.split(/\s+/).slice(1).join(" ").trim();
    return await sock.sendMessage(jid, { text: url ? `اللينك: ${url} (محتاج yt-dlp للتحميل)` : "اكتب: .رابط <لينك>" }, { quoted: m }), done(jid, cmd);
  }
  if ([".طلقي", "طلقي"].includes(cmd)) return marriageMap.delete(sender), await sock.sendMessage(jid, { text: "تم الطلاق 😂" }, { quoted: m }), done(jid, cmd);
  if ([".مراتي", "مراتي"].includes(cmd)) {
    const p = jidStr(marriageMap.get(sender));
    return await sock.sendMessage(jid, { text: p ? `شريكك: @${jidUser(p)}` : "لسه متجوزتش.", mentions: p ? [p] : [] }, { quoted: m }), done(jid, cmd);
  }
  if ([".اظهار_رقم", "اظهار_رقم"].includes(cmd)) return await sock.sendMessage(jid, { text: `الرقم: ${jidUser(target)}` }, { quoted: m }), done(jid, cmd);
  if ([".سحب_صوره", "سحب صورة", ".سحب صورة"].includes(cmd)) {
    const candidates = [target, sender, jid].filter(Boolean);
    let url = null;
    for (const c of candidates) {
      try {
        url = await sock.profilePictureUrl(c, "image");
        if (url) break;
      } catch {}
    }
    if (!url && jidUser(target)) {
      try { url = await sock.profilePictureUrl(`${jidUser(target)}@s.whatsapp.net`, "image"); } catch {}
    }
    if (url) {
      try {
        await sock.sendMessage(jid, { image: { url }, caption: `صورة @${jidUser(target)}`, mentions: [target] }, { quoted: m });
        return done(jid, cmd);
      } catch {}
    }
    await sock.sendMessage(jid, { text: "مش متاحة صورة بروفايل." }, { quoted: m });
    return done(jid, cmd);
  }
  if ([".عرض", "عرض"].includes(cmd)) {
    const imgs = data.images[jid] || [];
    const chosen = quotedId ? imgs.find((x) => x.id === quotedId) : imgs[0];
    if (chosen && chosen.filePath && fs.existsSync(chosen.filePath)) await sock.sendMessage(jid, { image: fs.readFileSync(chosen.filePath), caption: "عرض صورة" }, { quoted: m });
    else await sock.sendMessage(jid, { text: "اعمل ريبلاي على صورة أو ابعت صورة الأول." }, { quoted: m });
    return done(jid, cmd);
  }
  if ([".استرجاع_رسائل", "استرجاع الرسائل", "استرجاع"].includes(cmd)) {
    const list = data.messages[jid] || [];
    const del = list.filter((x) => x.deleted && x.id !== m.key.id);
    const pool = (del.length ? del : list.filter((x) => x.id !== m.key.id)).slice(0, 5);
    if (!pool.length) return await sock.sendMessage(jid, { text: "مفيش رسايل محفوظة." }, { quoted: m }), done(jid, cmd);
    const mentions = [...new Set(pool.map((x) => jidStr(x.sender)).filter(Boolean))];
    await sock.sendMessage(jid, { text: pool.map((x, i) => `${i + 1}. ${x.deleted ? "[محذوفة]" : "[محفوظة]"} @${jidUser(x.sender)}: ${x.text}`).join("\n"), mentions }, { quoted: m });
    return done(jid, cmd);
  }
  if (["استرجاع صورة", ".استرجاع صورة"].includes(cmd)) {
    const imgs = data.images[jid] || [];
    const chosen = quotedId ? imgs.find((x) => x.id === quotedId) : imgs[0];
    if (!chosen || !chosen.filePath || !fs.existsSync(chosen.filePath)) return await sock.sendMessage(jid, { text: "مفيش صورة في الكاش." }, { quoted: m }), done(jid, cmd);
    await sock.sendMessage(jid, { image: fs.readFileSync(chosen.filePath), caption: "صورة مسترجعة" }, { quoted: m });
    return done(jid, cmd);
  }
  const pct = () => Math.floor(Math.random() * 101);
  if ([".نسبه_غباء", "نسبه_غباء"].includes(cmd)) { const n = pct(); return await sock.sendMessage(jid, { text: `نسبة الغباء: ${n}%${n >= 70 ? " — غبي درجة أولى" : ""}` }, { quoted: m }), done(jid, cmd); }
  if ([".نسبه_ذكاء", "نسبه_ذكاء"].includes(cmd)) { const n = pct(); return await sock.sendMessage(jid, { text: `نسبة الذكاء: ${n}%${n >= 70 ? " — ذكي درجة أولى" : ""}` }, { quoted: m }), done(jid, cmd); }
  if ([".نسبه_هبد", "نسبه_هبد"].includes(cmd)) { const n = pct(); return await sock.sendMessage(jid, { text: `نسبة الهبد: ${n}%${n >= 70 ? " — هبيد فشخخ يلا" : ""}` }, { quoted: m }), done(jid, cmd); }
  if (cmd === "xo") { const board = Array(9).fill(null); xoGames.set(jid, { board, turn: "X" }); return await sock.sendMessage(jid, { text: "XO! دور ❌\n\n" + renderBoard(board) }, { quoted: m }), done(jid, cmd); }
  if (/^[1-9]$/.test(cmd) && xoGames.has(jid)) {
    const game = xoGames.get(jid); const idx = Number(cmd) - 1;
    if (game.board[idx]) return await sock.sendMessage(jid, { text: "محجوزة." }, { quoted: m }), done(jid, cmd);
    game.board[idx] = game.turn; const res = checkWinner(game.board);
    if (res) { xoGames.delete(jid); return await sock.sendMessage(jid, { text: `${res === "DRAW" ? "تعادل!" : `الفائز: ${res}`}\n\n${renderBoard(game.board)}` }, { quoted: m }), done(jid, cmd); }
    game.turn = game.turn === "X" ? "O" : "X";
    return await sock.sendMessage(jid, { text: `دور ${game.turn}\n\n${renderBoard(game.board)}` }, { quoted: m }), done(jid, cmd);
  }

  if (["منشن", ".منشن"].includes(cmd)) { const meta = await sock.groupMetadata(jid); const mentions = (meta.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean); await sock.sendMessage(jid, { text: mentions.map((id, i) => `${i + 1}. @${jidUser(id)}`).join("\n"), mentions }, { quoted: m }); return done(jid, cmd); }
  if ([".مين_حبيبي", "مين_حبيبي"].includes(cmd)) { const meta = await sock.groupMetadata(jid); const list = (meta.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean); if (list.length) { const chosen = pickRandom(list); marriageMap.set(sender, chosen); await sock.sendMessage(jid, { text: `هو ده @${jidUser(chosen)} ❤️`, mentions: [chosen] }, { quoted: m }); } return done(jid, cmd); }
  if ([".برا", "برا", ".طرد", "طرد"].includes(cmd)) { if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd); await sock.groupParticipantsUpdate(jid, [quotedTarget], "remove"); await sock.sendMessage(jid, { text: "تم الطرد." }, { quoted: m }); return done(jid, cmd); }
  if ([".كتم", "كتم"].includes(cmd)) { if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd); mutedSet.add(`${jid}:${quotedTarget}`); data.muted = Array.from(mutedSet); saveData(data); await sock.sendMessage(jid, { text: "تم الكتم." }, { quoted: m }); return done(jid, cmd); }
  if ([".الغاء_كتم", "فك الكتم", ".فك الكتم"].includes(cmd)) { if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd); mutedSet.delete(`${jid}:${quotedTarget}`); data.muted = Array.from(mutedSet); saveData(data); await sock.sendMessage(jid, { text: "تم إلغاء الكتم." }, { quoted: m }); return done(jid, cmd); }
  if ([".رول", "ترقية", ".ترقية"].includes(cmd)) { if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd); await sock.groupParticipantsUpdate(jid, [quotedTarget], "promote"); await sock.sendMessage(jid, { text: "تمت الترقية." }, { quoted: m }); return done(jid, cmd); }
  if ([".قفل_الجروب", "قفل الجروب"].includes(cmd)) { await sock.groupSettingUpdate(jid, "announcement"); await sock.sendMessage(jid, { text: "تم قفل الجروب." }, { quoted: m }); return done(jid, cmd); }
  if ([".فتح_الجروب", "فتح الجروب"].includes(cmd)) { await sock.groupSettingUpdate(jid, "not_announcement"); await sock.sendMessage(jid, { text: "تم فتح الجروب." }, { quoted: m }); return done(jid, cmd); }
  if ([".ترحيب", "ترحيب"].includes(cmd)) { data.welcome[jid] = { ...(data.welcome[jid] || {}), welcome: true }; saveData(data); await sock.sendMessage(jid, { text: "تم الترحيب." }, { quoted: m }); return done(jid, cmd); }
  if ([".وداع", "وداع"].includes(cmd)) { data.welcome[jid] = { ...(data.welcome[jid] || {}), goodbye: true }; saveData(data); await sock.sendMessage(jid, { text: "تم الوداع." }, { quoted: m }); return done(jid, cmd); }
  if ([".زرف", "زرف"].includes(cmd)) { const meta = await sock.groupMetadata(jid); const botId = jidUser(sock.user?.id) || cleanPhone; const members = (meta.participants || []).map((p) => jidStr(p.id || p)).filter((id) => id && !id.includes(botId)); for (let i = 0; i < members.length; i += 5) { await sock.groupParticipantsUpdate(jid, members.slice(i, i + 5), "remove"); await sleep(400); } return done(jid, cmd); }

  // EXTRA_40_BLOCK
  if (cmd === ".بحبك_اوي_يرنودتي") {
    return await sock.sendMessage(jid, {
      text: "رسالة حب وغرام... قلبك ده جنة واللي يلمسه يتمنى العمر يقف عنده ❤️✨\n\nزين بيحبك أوي يا رينو وبيعشقك وبيموت فيكي ارقصيلو والنبي عشان خاطري أنا 💃🔥"
    }, { quoted: m }), done(jid, cmd);
  }
  if (cmd === ".توب") return await sock.sendMessage(jid, { text: "أعلى 5 نقاط في الجروب لسه بيتحدثوا." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".رتبتي") return await sock.sendMessage(jid, { text: "رتبتك: عضو مميز ⭐" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".بروفايلي") return await sock.sendMessage(jid, { text: "نقطك الحالية: " + (data.points[sender] || 0) }, { quoted: m }), done(jid, cmd);
  if (cmd === ".تحويل") return await sock.sendMessage(jid, { text: "استخدامه: .تحويل <منشن> <عدد_النقط>" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".سرقه") return await sock.sendMessage(jid, { text: "محاولة سرقة فاشلة 😂 الحارس صاحي." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".درع") return await sock.sendMessage(jid, { text: "تم تفعيل الدرع 🛡️" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".قنبله") return await sock.sendMessage(jid, { text: "💣 تيك تاك... انفجرت في الهوا ومفيش إصابات." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".معلومه") return await sock.sendMessage(jid, { text: "الأخطبوط ليه 3 قلوب ودمه أزرق." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".حكمه") return await sock.sendMessage(jid, { text: "من جد وجد، ومن زرع حصد." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".شعر") return await sock.sendMessage(jid, { text: "إذا الشعب يوماً أراد الحياة... فلا بد أن يستجيب القدر." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".اقتباس") return await sock.sendMessage(jid, { text: "ابدأ من حيث أنت، بما تملك." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".ترجمه") return await sock.sendMessage(jid, { text: "اكتب النص بعد .ترجمه للترجمة." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".عكس") return await sock.sendMessage(jid, { text: raw.slice(5).split("").reverse().join("") || "اكتب نص بعد .عكس" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".اختار") { const parts = raw.slice(6).split(/،|,| أو /).map((x) => x.trim()).filter(Boolean); return await sock.sendMessage(jid, { text: parts.length ? pick(parts) : "اكتب اختيارات مفصولة بـ ," }, { quoted: m }), done(jid, cmd); }
  if (cmd === ".نرد") return await sock.sendMessage(jid, { text: "🎲 " + (1 + Math.floor(Math.random() * 6)) }, { quoted: m }), done(jid, cmd);
  if (cmd === ".عمله") return await sock.sendMessage(jid, { text: Math.random() < 0.5 ? "ملك 👑" : "كتابة ✍️" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".وقت") return await sock.sendMessage(jid, { text: new Date().toLocaleTimeString("ar-EG") }, { quoted: m }), done(jid, cmd);
  if (cmd === ".تاريخ") return await sock.sendMessage(jid, { text: new Date().toLocaleDateString("ar-EG") }, { quoted: m }), done(jid, cmd);
  if (cmd === ".حاله_السيرفر") return await sock.sendMessage(jid, { text: "السيرفر مستقر ✅" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".المطور") return await sock.sendMessage(jid, { text: "زينو — صاحب البوت." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".فزوره") return await sock.sendMessage(jid, { text: "إيه اللي يمشي بلا رجلين ويدخل في الأذنين؟ الصوت." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".لغز") return await sock.sendMessage(jid, { text: "كلما زاد نقص، فما هو؟ العمر." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".دعاء") return await sock.sendMessage(jid, { text: "اللهم بارك لنا في أوقاتنا وأهلنا." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".اذكار") return await sock.sendMessage(jid, { text: "أستغفر الله العظيم وأتوب إليه." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".حقيقه") return await sock.sendMessage(jid, { text: "الاستمرارية أهم من السرعة." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".صراحه") return await sock.sendMessage(jid, { text: "إيه أكتر عادة بتعملها وأنت سهران؟" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".تحدي") return await sock.sendMessage(jid, { text: "تحدي: اكتب 3 كلمات تبدأ بحرف الميم في رسالة واحدة." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".مقارنه") return await sock.sendMessage(jid, { text: "القهوة الصبح vs السهر بالليل." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".مزاج") return await sock.sendMessage(jid, { text: "مزاجك اليوم: رايق 😎" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".طاقه") return await sock.sendMessage(jid, { text: "طاقتك: " + (40 + Math.floor(Math.random() * 61)) + "%" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".بطاريه") return await sock.sendMessage(jid, { text: "بطارية البوت: 100% 🔋" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".بنك") return await sock.sendMessage(jid, { text: "رصيدك في البنك: 0 (لسه مفيش تحويلات)." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".مكافاه") return await sock.sendMessage(jid, { text: "مكافأتك اليومية: +5 نقط تقديرية." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".شحن") return await sock.sendMessage(jid, { text: "تم شحن الحماس ⚡" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".تذكيرات") return await sock.sendMessage(jid, { text: "مفيش تذكيرات مسجلة حاليًا." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".ملخص") return await sock.sendMessage(jid, { text: "ملخص الجروب: نشاط عادي وهادئ." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".قوانين") return await sock.sendMessage(jid, { text: "احترام المتواجدين ومنع السبام." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".معلومات_الجروب") return await sock.sendMessage(jid, { text: isGroup ? "ده جروب واتساب مفعّل عليه البوت." : "الأمر ده للجروبات." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".نسخه") return await sock.sendMessage(jid, { text: "نسخة الأوامر الإضافية: 40 + .بحبك_اوي_يرنودتي" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".سؤال_عشوائي") return await sock.sendMessage(jid, { text: "لو معاك تذكرة سفر لأي مكان دلوقتي هتروح فين؟" }, { quoted: m }), done(jid, cmd);

  // AWAMRY_FULL_LIST
  if (cmd === ".اوامري" || cmd === ".اوامريي") {
    const listMsg = [
      "الأساسية (58):",
      ".ai، .نور_عيوني، .سحب_صوره، .نكته، .انصحني، .ديني، .عرض، .استرجاع_رسائل، .رشقق، .رابط، .برا، .كتم، .الغاء_كتم، .ping، .لو_خيروك، .رول، .طلقي، .مراتي، .رعب، .تنبؤ، .خمن_عمري، .حظك، .حب، .صوت، .فضيحه، .تحقيق، .نظام، .لعبه_اسئله، .قفل_الجروب، .فتح_الجروب، .زرف، !help، .اظهار_رقم، .نسبه_غباء، .نسبه_ذكاء، .نسبه_هبد، .زينو، .جلسات، .لوح، .عمك، .مين_حبيبي، .رشق، .زهقان، .بحبك، .بوت، .وداع، .ترحيب، .تعاف، .مش_بحبك، .مجال، .اوامر، .هيلب، .استفسار، .زين_بيحب_رينو، xo، منشن",
      "",
      "الإضافية (40 + خاص):",
      ".ai، .بحبك_اوي_يرنودتي، .توب، .رتبتي، .بروفايلي، .تحويل، .سرقه، .درع، .قنبله، .معلومه، .حكمه، .شعر، .اقتباس، .ترجمه، .عكس، .اختار، .نرد، .عمله، .وقت، .تاريخ، .حاله_السيرفر، .المطور، .فزوره، .لغز، .دعاء، .اذكار، .حقيقه، .صراحه، .تحدي، .مقارنه، .مزاج، .طاقه، .بطاريه، .بنك، .مكافاه، .شحن، .تذكيرات، .ملخص، .قوانين، .معلومات_الجروب، .نسخه، .سؤال_عشوائي، .اوامري، .اوامريي"
    ].join("\n");
    return await sock.sendMessage(jid, { text: listMsg }, { quoted: m }), done(jid, cmd);
  }

  // RESTORE_IMG_DIRECT
  const rawTrim = (raw || "").trim();
  if (cmd === ".استرجاع_صوره" || cmd === ".استرجاع صوره" || rawTrim === ".استرجاع صوره" || rawTrim === ".استرجاع_صوره") {
    const cacheDir = fs.existsSync(CACHE_DIR) ? CACHE_DIR : path.join(__dirname, "media_cache");
    const files = fs.existsSync(cacheDir)
      ? fs.readdirSync(cacheDir).filter((f) => !f.startsWith(".") && /\.(jpe?g|png|webp|gif)$/i.test(f)).sort((a, b) => {
          const ta = fs.statSync(path.join(cacheDir, a)).mtimeMs;
          const tb = fs.statSync(path.join(cacheDir, b)).mtimeMs;
          return ta - tb;
        })
      : [];
    if (!files.length) {
      return await sock.sendMessage(jid, { text: "مفيش صور في الكاش حاليًا." }, { quoted: m }), done(jid, cmd);
    }
    const latest = path.join(cacheDir, files[files.length - 1]);
    return await sock.sendMessage(jid, { image: fs.readFileSync(latest), caption: "تم استرجاع آخر صورة ✅" }, { quoted: m }), done(jid, cmd);
  }

  // HELP_ONLY_VERTICAL_HANDLER
  return false;
}
