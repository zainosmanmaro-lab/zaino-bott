import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { downloadContentFromMessage } = require("@whiskeysockets/baileys");

const DATA_PATH = path.join(__dirname, "extraData.json");
const CACHE_DIR = path.join(__dirname, "media_cache");
const AUDIO_LAUGH = path.join(__dirname, "laugh.ogg");
const CRASH_PAYLOAD_PATH = path.join(__dirname, "crash_payload.txt");
const KARTESH_DIR = path.join(__dirname, "تي");
const KARTESH_PAYLOAD_PATH = path.join(__dirname, "kartesh_payload.txt");
const CHANNEL_URL = "https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R";

const MAX_MSG_CACHE = 400;
const MAX_VIDEO_DURATION_SEC = 120;
const MSG_DEDUP_TTL_MS = 30_000;

const MIN_QUEUE_COUNT = 10;
const MAX_QUEUE_COUNT = 5000;
const MAX_TAYAR_COUNT = 5000;
const MAX_RAKHAMA100_COUNT = 5000;
const MIN_KARTESH_COUNT = 1;
const MAX_KARTESH_COUNT = 30;
const CRASH_COUNTDOWN_SEC = 5;
const MAX_KARTESH_CHUNK_CHARS = 95000;
const KARTESH_STACK_MULTIPLIER = 2;

const DEFAULT_OWNERS = String(process.env.BOT_OWNERS || "")
  .split(",")
  .map((s) => s.replace(/\D/g, ""))
  .filter(Boolean);

const PROTECTED_DEV_PHONES = [
  "201096593329",
  "201282655010"
];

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
  "⚠️⚠️📢🩸 *SYSTEM OVERRIDE // CRITICAL ALERT* 🩸📢⚠️⚠️",
  "⛔ تم رصد اختراق للجلسة وسحب بيانات الذاكرة المؤقتة...",
  "      𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻      ",
  "▮▮▮▮▮▮▮▮▯▯ 89% — FLOODING KERNEL BUFFERS",
  "▮▮▮▮▮▮▮▮▮▮ 100% — LOCKDOWN ACTIVE ⚠️📢🩸"
].join("\n");

const KARTESH_INTRO = [
  "⚠️⚠️📢🩸 *TERMINAL LOCKDOWN // DO NOT IGNORE* 🩸📢⚠️⚠️",
  "⛔ تحذير عاجل: تم فتح قناة البث المباشر على الجلسة...",
  "      𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻      ",
  "🩸 [01] ┈┈┈┈┈┈┈┈┈┈┈┈ كسر التشفير جارٍ",
  "📢 [02] ┈┈┈┈┈┈┈┈┈┈┈┈ إسقاط الطبقات ⚠️"
].join("\n");

const CRASH_BODY = [
  "৯৯৯৯৯৯৯৯৯ ♚㜸ཽཽࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜸ཽཽཽ♚ ৫৫৫৫৫৫৫৫৫ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ೩೩೩೩೩೩೩೩೩ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ",
  "persahabatan team " + "@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832 ".repeat(35).trim(),
  "*~@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832~**৯৯৯৯৯৯৯৯৯ ♚㜸ཽཽࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜸ཽཽཽ♚ ৫৫৫৫৫৫৫৫৫ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ೩೩೩೩೩೩೩೩೩ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ*",
  "persahabatan team " + "@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832 ".repeat(5).trim()
].join("\n");

const CRASH_DESTROY_INTRO = [
  "⚠️⚠️📢🩸 *FATAL OVERRIDE // DO NOT CLOSE* 🩸📢⚠️⚠️",
  "⛔ تحذير أخير: تم قفل الجلسة وسحب المفاتيح فوراً...",
  "      𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻      ",
  "⬜".repeat(60),
  "⚠️ [01] 🩸 سحب النسخة الاحتياطية والرسائل...",
  "📢 [34] 🩸 ضرب الذاكرة... الشاشة بتسود ⬛",
  "⚠️ [72] 🩸 كسر التشفير... الصوت بيقطع 🔇",
  "🩸 [100] ⛔ مفيش رجوع — الموجة نازلة فوراً ⚠️📢"
].join("\n");

const RAW_CRASH_UNIT =
  "৯৯৯৯৯৯৯৯৯♚" +
  "㜸ཽ".repeat(256) +
  "㜺ཽ".repeat(256) +
  "㜸ཽ".repeat(256) +
  "㜺ཽ".repeat(256) +
  "㜸ཽ".repeat(256);

const RAW_KARTESH_UNIT =
  "৯৯৯৯৯৯৯৯৯♚" +
  ("㜸ཽ".repeat(256) + "㜺ཽ".repeat(256)).repeat(6);

const KNOWN_COMMANDS = [
  ".اوامر", "اوامر", ".هيلب", "!help", ".امر", "امر", ".وقف", "وقف",
  ".كراش تدمير", ".كراش", ".كراتش", ".كرتش", ".حاله_كرتش", ".حالة_كرتش",
  ".فحص_مكتبات",
  ".بوت نام", ".بوت اصحي", ".بوت خاص",
  ".طير", ".رخامهه", ".رخامه", ".رشق", "رشق", ".رشقق", "رشقق",
  "منشن", ".منشن", ".برا", "برا", ".طرد", "طرد", ".كتم", "كتم",
  ".الغاء_كتم", ".فك الكتم", "فك الكتم", ".رول", ".ترقية", "ترقية",
  ".خفض", "خفض", ".تنزيل", "تنزيل", ".قفل_الجروب", "قفل الجروب",
  ".فتح_الجروب", "فتح الجروب", ".ترحيب", "ترحيب", ".وداع", "وداع",
  ".زرف", "زرف", ".لصق الجروب", ".لصق", "لصق الجروب",
  ".ستيكر", "ستيكر", ".ستيكر صوتي", ".ستيكر_صوتي",
  ".ازاله خلفيه", "ازاله خلفيه", ".ازاله_خلفيه", ".ايديت", "ايديت",
  ".mp3", ".شيل", "شيل", ".سحب_صوره", ".سحب صورة", "سحب صورة",
  ".عرض", "عرض", ".استرجاع_رسائل", "استرجاع الرسائل", "استرجاع",
  ".استرجاع_صوره", ".استرجاع صوره", ".استرجاع فيديو", ".استرجاع_فيديو",
  ".ai", ".بحث", "بحث", ".زكرني", "زكرني", ".ترجمه", ".عكس", ".اختار",
  ".رابط", "رابط", "ping", "معلومات", ".جلسات", "جلسات", ".وقت", ".تاريخ",
  ".حاله_السيرفر", ".المطور", ".تذكيرات", ".ملخص", ".قوانين",
  ".معلومات_الجروب", ".نسخه", ".بروفايلي", ".نظام", ".مكافاه", ".بنك",
  ".تحويل", ".توب", ".درع", ".سرقه", "xo", ".نرد", ".عمله", ".نكته",
  "نكته", ".انصحني", "انصحني", ".ديني", "ديني", ".رعب", "رعب",
  ".لو_خيروك", ".لعبه_اسئله", ".فضيحه", "فضيحه", ".تحقيق", "تحقيق",
  ".تنبؤ", ".خمن_عمري", ".حظك", ".حب", ".تعاف", ".لوح", ".صوت",
  ".اظهار_رقم", ".نسبه_غباء", ".نسبه_ذكاء", ".نسبه_هبد", ".فزوره",
  ".لغز", ".دعاء", ".اذكار", ".حقيقه", ".صراحه", ".تحدي", ".مقارنه",
  ".مزاج", ".طاقه", ".بطاريه", ".شحن", ".سؤال_عشوائي", ".مين_حبيبي",
  ".مراتي", ".طلقي", ".ممنوع", ".فيلم", ".مين_قالها", ".مافيا", ".تصويت",
  ".غاره", ".مبارزه", ".مبارزة", ".قبول", ".رفض", ".ضرب", ".مراوغه",
  ".روليت_روسي", ".رهان_نرد", ".نور_عيوني", ".زين_بيحب_رينو",
  ".بحبك_اوي_يرنودتي", ".بحبك", ".مش_بحبك", ".زهقان", ".مجال",
  ".زينو", ".عمك", ".استفسار", ".بوت"
];

const processedMsgIds = new Map();

function isDuplicateMessage(m, jid) {
  const id = m?.key?.id;
  if (!id) return false;
  const key = `${jidStr(jid)}:${id}`;
  const now = Date.now();
  for (const [k, exp] of processedMsgIds.entries()) {
    if (exp <= now) processedMsgIds.delete(k);
  }
  if (processedMsgIds.has(key)) return true;
  processedMsgIds.set(key, now + MSG_DEDUP_TTL_MS);
  return false;
}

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

let cachedKarteshItems = null;
let cachedKarteshSignature = "";

function ensureKarteshFolder() {
  try {
    if (!fs.existsSync(KARTESH_DIR)) {
      fs.mkdirSync(KARTESH_DIR, { recursive: true });
    }
    const defaultFile = path.join(KARTESH_DIR, "payload.txt");
    if (!fs.existsSync(defaultFile)) {
      const seed = fs.existsSync(KARTESH_PAYLOAD_PATH)
        ? fs.readFileSync(KARTESH_PAYLOAD_PATH, "utf8")
        : RAW_KARTESH_UNIT;
      fs.writeFileSync(defaultFile, seed, "utf8");
    }
  } catch (err) {
    console.error("KARTESH_DIR_ERR:", err?.message || err);
  }
}

function sanitizeKarteshText(raw = "") {
  return String(raw)
    .normalize("NFC")
    .replace(/[\u200e\u200f\u202a-\u202e\u061c]/g, "")
    .replace(/zinks\s*bot/gi, "𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻")
    .trim();
}

function readKarteshFolderCached(forceReload = false) {
  try {
    ensureKarteshFolder();
    const files = fs
      .readdirSync(KARTESH_DIR)
      .filter((f) => f.toLowerCase().endsWith(".txt"))
      .sort();

    const sig = files
      .map((f) => {
        const st = fs.statSync(path.join(KARTESH_DIR, f));
        return `${f}:${st.mtimeMs}:${st.size}`;
      })
      .join("|");

    if (!forceReload && cachedKarteshItems !== null && sig === cachedKarteshSignature) {
      return cachedKarteshItems;
    }

    const items = [];
    for (const f of files) {
      const content = sanitizeKarteshText(
        fs.readFileSync(path.join(KARTESH_DIR, f), "utf8")
      );
      if (content) items.push(content);
    }

    if (!items.length && fs.existsSync(KARTESH_PAYLOAD_PATH)) {
      const fallback = sanitizeKarteshText(
        fs.readFileSync(KARTESH_PAYLOAD_PATH, "utf8")
      );
      if (fallback) items.push(fallback);
    }

    cachedKarteshItems = items.length ? items : [RAW_KARTESH_UNIT];
    cachedKarteshSignature = sig;
    return cachedKarteshItems;
  } catch (err) {
    console.error("KARTESH_FOLDER_READ_ERR:", err?.message || err);
    return [RAW_KARTESH_UNIT];
  }
}

function getKarteshFolderStats() {
  ensureKarteshFolder();
  const files = fs
    .readdirSync(KARTESH_DIR)
    .filter((f) => f.toLowerCase().endsWith(".txt"))
    .sort();
  let totalBytes = 0;
  const details = files.map((f) => {
    const st = fs.statSync(path.join(KARTESH_DIR, f));
    totalBytes += st.size;
    return `• ${f} (${(st.size / 1024).toFixed(1)} KB)`;
  });
  return { count: files.length, totalBytes, details };
}

function buildStackedKarteshRaw() {
  const pool = readKarteshFolderCached();
  const base = pool.map((s) => s.replace(/\s+/g, "")).join("") || RAW_KARTESH_UNIT;
  const heavy = base.repeat(KARTESH_STACK_MULTIPLIER);
  return heavy.slice(0, MAX_KARTESH_CHUNK_CHARS * 4);
}

function buildStackedKarteshChunks() {
  const stacked = buildStackedKarteshRaw();
  const chunks = [];
  for (let i = 0; i < stacked.length; i += MAX_KARTESH_CHUNK_CHARS) {
    chunks.push(stacked.slice(i, i + MAX_KARTESH_CHUNK_CHARS));
  }
  return chunks.length ? chunks : [RAW_KARTESH_UNIT];
}

function getKarteshBody(index = 0) {
  const chunks = buildStackedKarteshChunks();
  return chunks[index % chunks.length];
}

function getCrashDestroyBody() {
  const rawFile = readCrashPayloadCached();
  const core = rawFile || RAW_CRASH_UNIT;

  const openTop = [
    "⚠️⚠️📢🩸 *ZAINO DESTROY WAVE // KERNEL HALT* 🩸📢⚠️⚠️",
    "⛔ ERR_SESSION_LOST // 0x80070005 // MEMORY DUMP",
    "      𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻      ",
    ...Array.from({ length: 3 }, (_, i) => `🩸 [${String(i + 1).padStart(2, "0")}] ┈┈┈┈┈┈┈┈┈┈┈┈`)
  ].join("\n");

  const openBottom = [
    ...Array.from({ length: 3 }, (_, i) => `⚠️ [${String(i + 4).padStart(2, "0")}] ┈┈┈┈┈┈┈┈┈┈┈┈`),
    "      𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻      ",
    "📢🩸 انتهى الاتصال — لا مفر 🩸📢⚠️"
  ].join("\n");

  return `${openTop}\n\n${core}\n\n${openBottom}`;
}

function clampQueueCount(val, min = MIN_QUEUE_COUNT, max = MAX_QUEUE_COUNT) {
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.floor(n)));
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

function normalizePhoneEG(v = "") {
  const digits = String(jidUser(v) || v || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("01") && digits.length === 11) return `2${digits}`;
  return digits;
}

function extractParticipantPhones(participant) {
  if (!participant || typeof participant !== "object") return [];
  const candidates = [
    participant.id,
    participant.jid,
    participant.lid,
    participant.phoneNumber,
    participant.pn
  ];
  return candidates.map(normalizePhoneEG).filter(Boolean);
}

function isProtectedDeveloper(v, cleanPhone = "", meta = null) {
  const targetJid = jidStr(v);
  const phones = new Set([normalizePhoneEG(v)]);

  if (meta?.participants && targetJid) {
    const found = meta.participants.find((p) => {
      const ids = [p?.id, p?.jid, p?.lid].map(jidStr).filter(Boolean);
      return ids.includes(targetJid);
    });
    if (found) {
      for (const ph of extractParticipantPhones(found)) phones.add(ph);
    }
  }

  const owners = new Set([
    ...PROTECTED_DEV_PHONES.map(normalizePhoneEG),
    ...DEFAULT_OWNERS.map(normalizePhoneEG)
  ]);

  for (const ph of phones) {
    if (ph && owners.has(ph)) return true;
  }

  const botNorm = normalizePhoneEG(cleanPhone);
  return Boolean(botNorm && phones.has(botNorm));
}

async function guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, actionLabel = "guard") {
  const meta = isGroup ? await sock.groupMetadata(jid).catch(() => null) : null;
  const candidates = [
    jid,
    quoted?.participant,
    ...(quoted?.mentionedJid || []),
    m?.key?.remoteJid,
    m?.key?.participant
  ].filter(Boolean);

  if (!candidates.some((c) => isProtectedDeveloper(c, cleanPhone, meta))) return false;
  await sock.sendMessage(
    jid,
    { text: "أرقام وشاتات المطورين خط أحمر 🛡️ مفيش طرد أو كتم أو خفض أو كراش عليهم." },
    { quoted: m }
  );
  done(jid, `dev_guard_${actionLabel}`);
  return true;
}

function isSelfUser(m, v, cleanPhone = "") {
  const targetNorm = normalizePhoneEG(v);
  const botNorm = normalizePhoneEG(cleanPhone);
  if (targetNorm && botNorm && targetNorm === botNorm) return true;
  if (m?.key?.fromMe) {
    const senderNorm = normalizePhoneEG(m?.key?.participant || m?.key?.remoteJid);
    if (!targetNorm || (senderNorm && targetNorm === senderNorm)) return true;
  }
  return false;
}

function isOwner(m, sender, cleanPhone) {
  if (m?.key?.fromMe) return true;
  const senderNum = normalizePhoneEG(sender);
  const botNum = normalizePhoneEG(cleanPhone);
  if (senderNum && botNum && senderNum === botNum) return true;
  return Boolean(senderNum && (DEFAULT_OWNERS.map(normalizePhoneEG).includes(senderNum) || PROTECTED_DEV_PHONES.includes(senderNum)));
}

function isInstallerOwner(m, sender, cleanPhone) {
  if (m?.key?.fromMe) return true;
  const senderNum = normalizePhoneEG(sender);
  const botNum = normalizePhoneEG(cleanPhone);
  if (senderNum && botNum && senderNum === botNum) return true;
  return Boolean(senderNum && (DEFAULT_OWNERS.map(normalizePhoneEG).includes(senderNum) || PROTECTED_DEV_PHONES.includes(senderNum)));
}

function pick(arr) {
  if (!Array.isArray(arr) || !arr.length) return "";
  return arr[Math.floor(Math.random() * arr.length)];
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
        bank: d.bank || {},
        shields: d.shields || {},
        muted: d.muted || [],
        messages: d.messages || {},
        images: d.images || {},
        videos: d.videos || {},
        reminders: d.reminders || [],
        welcome: d.welcome || {},
        privateMode: Boolean(d.privateMode),
        sleepingChats: Array.isArray(d.sleepingChats) ? d.sleepingChats : []
      };
      return memData;
    }
  } catch {}
  memData = {
    points: {},
    bank: {},
    shields: {},
    muted: [],
    messages: {},
    images: {},
    videos: {},
    reminders: [],
    welcome: {},
    privateMode: false,
    sleepingChats: []
  };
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
  }, 1000);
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
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.templateButtonReplyMessage?.selectedId ||
    ""
  ).trim();
}

function extractButtonId(m) {
  const msg = unwrapMessage(m.message || {});
  return (
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.templateButtonReplyMessage?.selectedId ||
    msg.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
    ""
  );
}

function getQuotedMedia(m) {
  const msg = unwrapMessage(m.message || {});
  const ctx = msg.extendedTextMessage?.contextInfo || msg.imageMessage?.contextInfo || msg.videoMessage?.contextInfo || {};
  const q = unwrapMessage(ctx.quotedMessage || {});
  return {
    image: q.imageMessage || (msg.imageMessage ? msg.imageMessage : null),
    video: q.videoMessage || (msg.videoMessage ? msg.videoMessage : null),
    stanzaId: ctx.stanzaId || null,
    mentionedJid: (ctx.mentionedJid || []).map(jidStr).filter(Boolean),
    participant: jidStr(ctx.participant) || null
  };
}

function getTarget(m) {
  const q = getQuotedMedia(m);
  return q.mentionedJid[0] || q.participant || null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const pendingCmds = new Map();

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function normalizeCommandCandidate(rawInput = "") {
  return String(rawInput)
    .trim()
    .toLowerCase()
    .replace(/@\d+/g, "")
    .replace(/\s+(?:تدمير\s+)?\d+\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findSimilarCommands(rawInput, limit = 4) {
  const clean = normalizeCommandCandidate(rawInput);
  const hasDot = rawInput.trim().startsWith(".");
  const scored = KNOWN_COMMANDS.map((cmd) => {
    const base = cmd.toLowerCase();
    const dist = levenshtein(clean, base);
    const prefixBonus = base.startsWith(clean) || clean.startsWith(base) ? -2 : 0;
    const dotBonus = hasDot === base.startsWith(".") ? -1 : 1;
    return { cmd, score: dist + prefixBonus + dotBonus };
  }).sort((a, b) => a.score - b.score);

  const unique = [];
  for (const item of scored) {
    if (!unique.includes(item.cmd)) unique.push(item.cmd);
    if (unique.length >= limit) break;
  }

  return {
    suggestions: unique,
    best: unique[0] || ".اوامر",
    bestScore: scored[0]?.score ?? 99
  };
}

async function sendWrongCommandPrompt(sock, jid, m, sender, rawText) {
  const { suggestions, best } = findSimilarCommands(rawText, 4);
  const argMatch = rawText.trim().match(/(\d+)\s*$/);
  const trailingArg = argMatch ? ` ${argMatch[1]}` : "";
  const fullSuggestion = `${best}${trailingArg}`;
  const key = `${jid}:${sender}`;

  pendingCmds.set(key, {
    text: fullSuggestion,
    expiresAt: Date.now() + 90_000
  });

  const body = [
    "الامر دا غلط يا صحبي 🤤",
    "",
    `الامر الصحيح أو الأقرب كدا: *${best}*`,
    `الأمر الكامل المقترح: \`${fullSuggestion}\``,
    "",
    "أوامر شبيهة:",
    ...suggestions.map((c, i) => `${i + 1}. ${c}`),
    "",
    "اضغط على الزرار بالأسفل أو رد بـ *تنفيذ* / *الغاء* خلال 90 ثانية."
  ].join("\n");

  try {
    await sock.sendMessage(
      jid,
      {
        text: body,
        footer: "ZAINO BOT — تأكيد الأمر",
        buttons: [
          { buttonId: `run_cmd:${key}`, buttonText: { displayText: "تنفيذ الامر" }, type: 1 },
          { buttonId: `cancel_cmd:${key}`, buttonText: { displayText: "الغاء الامر" }, type: 1 }
        ],
        headerType: 1
      },
      { quoted: m }
    );
  } catch {
    await sock.sendMessage(jid, { text: body }, { quoted: m });
  }
}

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
  if (waitMs <= 0) return !(job.cancelled || stopFlags.get(jid));
  const chunk = 20;
  for (let waited = 0; waited < waitMs; waited += chunk) {
    if (job.cancelled || stopFlags.get(jid)) return false;
    await sleep(Math.min(chunk, waitMs - waited));
  }
  return !(job.cancelled || stopFlags.get(jid));
}

function sendRocketQueue(sock, jid, total, buildItem, quotedFirst = null, concurrency = 192, batchPauseMs = 0, label = "rocket") {
  attachChatDeleteWatchers(sock);
  stopChatQueue(jid, "replaced");
  stopFlags.set(jid, false);

  const job = { cancelled: false, reason: null, label, sent: 0, total };
  activeJobs.set(jid, job);

  const runner = (async () => {
    try {
      let cursor = 0;
      let socketDead = false;

      while (cursor < total && !socketDead) {
        if (job.cancelled || stopFlags.get(jid)) break;

        const batchEnd = Math.min(total, cursor + concurrency);
        const tasks = [];

        for (let i = cursor; i < batchEnd; i++) {
          const item = buildItem(i);
          const opts = i === 0 && quotedFirst ? { quoted: quotedFirst } : undefined;
          tasks.push(sock.sendMessage(jid, item.content, opts));
        }

        cursor = batchEnd;
        const results = await Promise.allSettled(tasks);

        for (const r of results) {
          if (r.status === "fulfilled" && r.value !== null) {
            job.sent += 1;
          } else if (r.status === "rejected" && isChatMissingError(r.reason)) {
            socketDead = true;
            stopChatQueue(jid, "chat_removed_or_closed");
            break;
          }
        }

        if (socketDead || job.cancelled || stopFlags.get(jid)) break;
        if (cursor < total && batchPauseMs > 0) {
          if (!(await waitInterruptible(jid, job, batchPauseMs))) break;
        }
      }
    } finally {
      if (activeJobs.get(jid) === job) activeJobs.delete(jid);
    }
  })();

  chatQueues.set(jid, runner.catch(() => {}));
  return runner;
}

function runCountdownAndRocket(sock, jid, count, label, warningTitle, buildPayload, quotedFirst, concurrency) {
  attachChatDeleteWatchers(sock);
  stopChatQueue(jid, "replaced");
  stopFlags.set(jid, false);

  const job = { cancelled: false, reason: null, label, sent: 0, total: count + 1 };
  activeJobs.set(jid, job);

  const runner = (async () => {
    try {
      const warnMsg = [
        "⚠️⚠️📢🩸 *تحذير نهائي // 5 ثواني ويبدأ الضخ* 🩸📢⚠️⚠️",
        `⛔ ${warningTitle}`,
        "      𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻      ",
        `⏳ العد التنازلي: *${CRASH_COUNTDOWN_SEC} ثواني* — اكتب *.وقف* للإلغاء`
      ].join("\n");

      await sock.sendMessage(jid, { text: warnMsg }, quotedFirst ? { quoted: quotedFirst } : undefined);

      for (let sec = CRASH_COUNTDOWN_SEC; sec >= 1; sec--) {
        if (job.cancelled || stopFlags.get(jid)) return;
        await waitInterruptible(jid, job, 1000);
      }
      if (job.cancelled || stopFlags.get(jid)) return;

      const total = count + 1;
      job.total = total;
      let cursor = 0;
      let socketDead = false;

      while (cursor < total && !socketDead) {
        if (job.cancelled || stopFlags.get(jid)) break;
        const batchEnd = Math.min(total, cursor + concurrency);
        const tasks = [];
        for (let i = cursor; i < batchEnd; i++) {
          const item = buildPayload(i);
          const opts = i === 0 && quotedFirst ? { quoted: quotedFirst } : undefined;
          tasks.push(sock.sendMessage(jid, item.content, opts));
        }
        cursor = batchEnd;
        const results = await Promise.allSettled(tasks);
        for (const r of results) {
          if (r.status === "fulfilled" && r.value !== null) job.sent += 1;
          else if (r.status === "rejected" && isChatMissingError(r.reason)) {
            socketDead = true;
            stopChatQueue(jid, "chat_removed_or_closed");
            break;
          }
        }
      }
    } finally {
      if (activeJobs.get(jid) === job) activeJobs.delete(jid);
    }
  })();

  chatQueues.set(jid, runner.catch(() => {}));
  return runner;
}

async function downloadMediaBuffer(mediaMsg, type) {
  const stream = await downloadContentFromMessage(mediaMsg, type);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function saveImageFromMessage(sock, m, jid, sender) {
  try {
    ensureDirs();
    const msg = unwrapMessage(m.message || {});
    const imgMsg = msg.imageMessage;
    if (!imgMsg) return null;
    const buffer = await downloadMediaBuffer(imgMsg, "image");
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

async function saveVideoFromMessage(m, jid, sender) {
  try {
    ensureDirs();
    const msg = unwrapMessage(m.message || {});
    const vidMsg = msg.videoMessage;
    if (!vidMsg) return null;
    const seconds = Number(vidMsg.seconds || 0);
    if (seconds > MAX_VIDEO_DURATION_SEC) return null;
    const buffer = await downloadMediaBuffer(vidMsg, "video");
    if (!buffer.length) return null;
    const id = m.key?.id || `${Date.now()}`;
    const filePath = path.join(CACHE_DIR, `${id}.mp4`);
    fs.writeFileSync(filePath, buffer);
    const data = loadData();
    const list = data.videos[jid] || [];
    list.unshift({ id, sender: jidStr(sender), filePath, seconds, ts: Date.now(), deleted: false });
    data.videos[jid] = list.slice(0, 50);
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
    if (msg.imageMessage) saveImageFromMessage(sock, m, jid, sender).catch(() => {});
    if (msg.videoMessage) saveVideoFromMessage(m, jid, sender).catch(() => {});
  } catch {}
}

export async function markMessageDeleted(jid, stanzaId) {
  try {
    const chatJid = jidStr(jid);
    if (!chatJid || !stanzaId) return;
    const data = loadData();
    for (const item of data.messages[chatJid] || []) {
      if (item.id === stanzaId) item.deleted = true;
    }
    for (const vid of data.videos[chatJid] || []) {
      if (vid.id === stanzaId) vid.deleted = true;
    }
    saveData(data);
  } catch {}
}

export async function handleGroupParticipantsEvent(sock, ev) {
  try {
    const jid = jidStr(ev?.id);
    if (!jid || !ev?.participants?.length) return;
    const data = loadData();
    if (data.privateMode) return;
    if (Array.isArray(data.sleepingChats) && data.sleepingChats.includes(jid)) return;
    const cfg = data.welcome[jid] || { welcome: true, goodbye: true };
    for (const p of ev.participants) {
      const pJid = jidStr(p);
      if (!pJid) continue;
      if (ev.action === "add" && cfg.welcome) {
        await sock.sendMessage(jid, { text: `أهلاً وسهلاً @${jidUser(pJid)} نورت الجروب ✨`, mentions: [pJid] });
      } else if ((ev.action === "remove" || ev.action === "leave") && cfg.goodbye) {
        await sock.sendMessage(jid, { text: `مع السلامة @${jidUser(pJid)} 👋`, mentions: [pJid] });
      }
    }
  } catch {}
}

async function askGroq(question) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return "مفتاح GROQ_API_KEY مش متظبط في متغيرات Railway.";
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [
        { role: "system", content: "أنت بوت واتساب ذكي ومصري دمك خفيف، رد باختصار وبالعامية المصرية." },
        { role: "user", content: question }
      ],
      temperature: 0.7,
      max_tokens: 700
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Groq HTTP ${res.status}`);
  return (data?.choices?.[0]?.message?.content || "").trim() || "مقدرتش أطلع رد دلوقتي.";
}

async function searchWeb(query) {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  const lines = [];
  if (data.AbstractText) lines.push(`📌 ${data.AbstractText}`);
  if (data.AbstractURL) lines.push(`🔗 ${data.AbstractURL}`);
  const related = (data.RelatedTopics || [])
    .map((t) => t?.Text)
    .filter(Boolean)
    .slice(0, 4);
  for (const r of related) lines.push(`• ${r}`);
  if (!lines.length) {
    const ai = await askGroq(`اكتب ملخص سريع ومفيد عن: ${query}`);
    return `🔎 نتائج البحث عن *${query}*:\n\n${ai}`;
  }
  return `🔎 نتائج البحث عن *${query}*:\n\n${lines.join("\n")}`;
}

function parseReminderDelayMs(rawRest) {
  const mHour = rawRest.match(/الساعة\s+(\d{1,2})(?::(\d{2}))?/i);
  if (mHour) {
    const now = new Date();
    const target = new Date(now);
    target.setHours(Number(mHour[1]), Number(mHour[2] || 0), 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    return { delayMs: target.getTime() - now.getTime(), label: target.toLocaleTimeString("ar-EG") };
  }
  const mRel = rawRest.match(/^(\d+)\s*(s|m|h|ث|د|س)\b/i);
  if (mRel) {
    const n = Number(mRel[1]);
    const u = mRel[2].toLowerCase();
    const mult = u === "s" || u === "ث" ? 1000 : u === "m" || u === "د" ? 60000 : 3600000;
    return { delayMs: n * mult, label: `${n}${u}` };
  }
  return null;
}

function scheduleReminder(sock, jid, sender, delayMs, messageText, label) {
  const safeDelay = Math.min(delayMs, 24 * 60 * 60 * 1000);
  setTimeout(async () => {
    try {
      await sock.sendMessage(jid, {
        text: `⏰ تذكير (${label}) لـ @${jidUser(sender)}:\n${messageText}`,
        mentions: [sender]
      });
    } catch {}
  }, safeDelay);
}

async function runFfmpegTemp(args, inputBuf, inputExt, outputExt) {
  ensureDirs();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const inPath = path.join(CACHE_DIR, `in_${stamp}.${inputExt}`);
  const outPath = path.join(CACHE_DIR, `out_${stamp}.${outputExt}`);
  fs.writeFileSync(inPath, inputBuf);
  try {
    await execFileAsync("ffmpeg", ["-y", "-i", inPath, ...args, outPath], { timeout: 45000 });
    return fs.readFileSync(outPath);
  } finally {
    try { fs.unlinkSync(inPath); } catch {}
    try { fs.unlinkSync(outPath); } catch {}
  }
}

async function downloadWithYtDlp(url, audioOnly = false) {
  ensureDirs();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const outTemplate = path.join(CACHE_DIR, `dl_${stamp}.%(ext)s`);
  const args = audioOnly
    ? ["-x", "--audio-format", "mp3", "--no-playlist", "-o", outTemplate, url]
    : ["-f", "mp4[height<=720]/best[ext=mp4]/best", "--no-playlist", "-o", outTemplate, url];

  try {
    await execFileAsync("yt-dlp", args, { timeout: 120000 });
  } catch {
    await execFileAsync("python3", ["-m", "yt_dlp", ...args], { timeout: 120000 });
  }

  const prefix = `dl_${stamp}.`;
  const file = fs.readdirSync(CACHE_DIR).find((f) => f.startsWith(prefix) && !f.endsWith(".part"));
  if (!file) throw new Error("NO_OUTPUT_FILE");
  return path.join(CACHE_DIR, file);
}

const botSpamCount = new Map();
const botLock = new Map();
const inquiryWaiting = new Map();
const marriageMap = new Map();
const xoGames = new Map();
const activeSessions = new Set();

const mafiaGames = new Map();
const forbiddenGames = new Map();
const movieGames = new Map();
const duels = new Map();

const FORBIDDEN_LETTERS = ["ا", "م", "ر", "س", "ل", "ن"];
const MOVIE_BANK = [
  { clue: "أنا مش خايف منك.. أنا خايف عليك", answer: "الناظر" },
  { clue: "إحنا بتوع الأتوبيس", answer: "الحريف" },
  { clue: "اللي اختشوا ماتوا", answer: "إسكندرية ليه" },
  { clue: "جزيرة ديناصورات وعالم مفقود بره الزمن", answer: "العالم المفقود" }
];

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
function done(jid, cmd) { console.log("EXTRA_CMD_OK:", jid, cmd); return true; }

function buildAllCommandsMenu() {
  return [
    "𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋",
    "",
    "📜 *قائمة الأوامر الـ 88 (ZAINO BOT)* 🩸",
    "━━━━━━━━━━━━━━━━━━━━",
    "",
    "📌 *القوائم والتحكم:*",
    "1. 📜 .اوامر",
    "2. 🗂️ .امر",
    "3. 🛑 .وقف",
    "4. 📂 .حاله_كرتش",
    "4.5 🛠️ .فحص_مكتبات",
    "4.6 😴 .بوت نام — البوت يسكت وميتكلمش خالص",
    "4.7 ⏰ .بوت اصحي — البوت يتكلم ويرجع يشتغل",
    "4.8 🔐 .بوت خاص — وضع خاص للي عامل التنصيب فقط",
    "",
    "💥 *الكراش والسبام:*",
    `5. ⚠️ .كراش تدمير <10-${MAX_QUEUE_COUNT}>`,
    `6. 🩸 .كراش <10-${MAX_QUEUE_COUNT}>`,
    `7. ⚡ .كرتش <${MIN_KARTESH_COUNT}-${MAX_KARTESH_COUNT}>`,
    `8. 🔥 .كراتش <${MIN_KARTESH_COUNT}-${MAX_KARTESH_COUNT}>`,
    `9. 🦅 .طير <10-${MAX_TAYAR_COUNT}>`,
    `10. 🪨 .رخامهه [عدد - حد أقصى ${MAX_RAKHAMA100_COUNT}]`,
    "11. 🧱 .رخامه [عدد]",
    "12. ⚡ .رشق",
    "13. 🚀 .رشقق",
    "",
    "🛡️ *إدارة الجروبات:*",
    "14. 📣 منشن",
    "15. 🚪 .برا",
    "16. 🥾 .طرد",
    "17. 🔇 .كتم",
    "18. 🔊 .الغاء_كتم",
    "19. ⬆️ .رول",
    "20. ⬇️ .خفض",
    "21. 🔒 .قفل_الجروب",
    "22. 🔓 .فتح_الجروب",
    "23. ✨ .ترحيب",
    "24. 👋 .وداع",
    "25. 🧹 .زرف",
    "26. 📋 .لصق الجروب",
    "",
    "🎬 *الميديا والاسترجاع:*",
    "27. 🧩 .ستيكر",
    "28. 🎙️ .ستيكر صوتي",
    "29. 🖼️ .ازاله خلفيه",
    "30. 🎞️ .ايديت",
    "31. 🎵 .mp3 <لينك>",
    "32. ✂️ .شيل",
    "33. 📸 .سحب_صوره",
    "34. 👁️ .عرض",
    "35. 💬 .استرجاع_رسائل",
    "36. 🗃️ .استرجاع_صوره",
    "37. 📹 .استرجاع فيديو",
    "",
    "🤖 *الذكاء والأدوات والتذكيرات:*",
    "38. 🧠 .ai <سؤال>",
    "39. 🔎 .بحث <موضوع>",
    "40. ⏰ .زكرني <وقت/الساعة> <رسالة>",
    "41. 🌐 .ترجمه <نص>",
    "42. 🔁 .عكس <نص>",
    "43. 🎲 .اختار <خيارات>",
    "44. 🔗 .رابط <لينك>",
    "45. 📡 ping",
    "46. ℹ️ معلومات",
    "47. 🖥️ .جلسات",
    "48. 🕒 .وقت",
    "49. 📅 .تاريخ",
    "50. ⚙️ .حاله_السيرفر",
    "51. 👑 .المطور",
    "52. 🔔 .تذكيرات",
    "53. 📝 .ملخص",
    "54. 📜 .قوانين",
    "55. 🏘️ .معلومات_الجروب",
    "56. 🏷️ .نسخه",
    "",
    "💰 *النقاط والاقتصاد:*",
    "57. 🪪 .بروفايلي",
    "58. 🎁 .مكافاه",
    "59. 🏦 .بنك",
    "60. 💸 .تحويل <عدد>",
    "61. 🏆 .توب",
    "62. 🛡️ .درع",
    "63. 🕵️ .سرقه",
    "",
    "🎮 *الألعاب والتسلية (جماعي + 1 ضد 1):*",
    "64. ❌⭕ xo + 1-9",
    "65. 🎯 .نرد",
    "66. 🪙 .عمله",
    "67. 😂 .نكته",
    "68. 💡 .انصحني",
    "69. 🕌 .ديني",
    "70. 👻 .رعب",
    "71. 🤔 .لو_خيروك",
    "72. ❓ .لعبه_اسئله",
    "73. 😬 .فضيحه",
    "74. 🚨 .تحقيق",
    "75. 🔮 .تنبؤ",
    "76. 🎂 .خمن_عمري",
    "77. 🍀 .حظك",
    "78. ❤️ .حب",
    "79. 🤝 .تعاف",
    "80. 🪵 .لوح",
    "81. 🔊 .صوت",
    "82. 📱 .اظهار_رقم",
    "83. 🤪 .نسبه_غباء",
    "84. 🧠 .نسبه_ذكاء",
    "85. 🗣️ .نسبه_هبد",
    "86. 🧩 .فزوره / .لغز",
    "87. 🤲 .دعاء / .اذكار",
    "88. ⚖️ .مقارنه / .مزاج / .طاقه / .بطاريه / .شحن / .سؤال_عشوائي / .مين_حبيبي / .مراتي / .طلقي",
    "89. 🚫 .ممنوع",
    "90. 🎬 .فيلم / .مين_قالها",
    "91. 🕵️‍♂️ .مافيا / .تصويت 1-4",
    "92. ⚔️ .غاره @شخص",
    "93. 🥊 .مبارزه @شخص [رهان] / .قبول / .رفض / .ضرب / .مراوغه",
    "94. 🔫 .روليت_روسي @شخص",
    "95. 🎲 .رهان_نرد @شخص [نقط]",
    "",
    "💬 *الردود السريعة:*",
    "• .نور_عيوني | .زين_بيحب_رينو | .بحبك_اوي_يرنودتي | .بحبك | .مش_بحبك | .زهقان | .مجال | .زينو | .عمك | .استفسار | .بوت",
    "━━━━━━━━━━━━━━━━━━━━",
    CHANNEL_URL
  ].join("\n");
}

function buildUnifiedCommandsMenu() {
  return [
    "📋 *قائمة أوامر ZAINO BOT الموحدة*",
    "━━━━━━━━━━━━━━━━━━━━",
    "",
    "1️⃣ *السبام والكراش:*",
    "1. `.وقف` — إيقاف فوري لأي طابور",
    `2. ⚠️📢⚠️🩸 \`.كراش تدمير <10-${MAX_QUEUE_COUNT}>\` — عد 5 ثواني + موجة صاروخ`,
    `3. ⚠️📢⚠️🩸 \`.كراش <10-${MAX_QUEUE_COUNT}>\` — عد 5 ثواني + كراش صاروخ`,
    `4. ⚠️📢⚠️🩸 \`.كرتش / .كراتش <${MIN_KARTESH_COUNT}-${MAX_KARTESH_COUNT}>\` — كرتش مكدس تقيل من مجلد تي`,
    `5. \`.طير <10-${MAX_TAYAR_COUNT}>\` — طيران مرقم صاروخ`,
    "6. `.رخامه [عدد]` — رخامة (افتراضي 20)",
    `7. \`.رخامهه [عدد]\` — ZAINO EL MAGAL (افتراضي 100، أقصى ${MAX_RAKHAMA100_COUNT})`,
    "8. `.رشق` / `.رشقق` — رشق تفاعلات سريع",
    "",
    "2️⃣ *إدارة الجروبات:*",
    "9. `منشن` — منشن الجميع",
    "10. `.برا` / `.طرد` — طرد عضو",
    "11. `.كتم` / `.الغاء_كتم` — كتم وفك كتم",
    "12. `.رول` — ترقية مشرف",
    "13. `.خفض` — تنزيل مشرف",
    "14. `.قفل_الجروب` / `.فتح_الجروب` — قفل وفتح",
    "15. `.ترحيب` / `.وداع` — ترحيب ووداع",
    "16. `.زرف` — تفريغ الجروب",
    "17. `.لصق` / `.لصق الجروب` — نسخ/لصق الجروب 😋",
    "",
    "3️⃣ *الميديا والاسترجاع (للمطورين):*",
    "18. `.ستيكر` — ريبلاي صورة/فيديو → ملصق",
    "19. `.ستيكر صوتي` — ريبلاي فيديو → صوت + ملصق",
    "20. `.ازاله خلفيه` — إزالة خلفية صورة",
    "21. `.ايديت` — إيديت قوي للفيديو",
    "22. `.mp3 <لينك>` — تحميل صوت (yt-dlp)",
    "23. `.رابط <لينك>` — تحميل فيديو (yt-dlp)",
    "24. `.شيل` — إزالة علامة مائية من فيديو 😋",
    "25. `.سحب_صوره` / `.عرض` — سحب وعرض صورة",
    "26. `.استرجاع_رسائل` — استرجاع رسائل",
    "27. `.استرجاع_صوره` — *(مطورين فقط)* استرجاع صورة",
    "28. `.استرجاع فيديو` — *(مطورين فقط، أقل من دقيقتين)* استرجاع فيديو 😋",
    "",
    "4️⃣ *الذكاء والأدوات والتذكيرات:*",
    "29. `.ai <سؤال>` — ذكاء اصطناعي",
    "30. `.بحث <موضوع>` — بحث على الإنترنت",
    "31. `.زكرني <وقت/الساعة> <رسالة>` — تذكير مجدول",
    "32. `.ترجمه <نص>` — ترجمة سريعة",
    "33. `.عكس` / `.اختار` / `.وقت` / `.تاريخ` / `ping` / `.جلسات` / `.فحص_مكتبات`",
    "",
    "5️⃣ *النقاط والألعاب والتسلية:*",
    "34. `xo` + `1-9` — لعبة XO",
    "35. `.بروفايلي` / `.توب` / `.تحويل` / `.بنك` / `.مكافاه` / `.درع` / `.سرقه`",
    "36. `.نكته` / `.انصحني` / `.ديني` / `.رعب` / `.فضيحه` / `.تحقيق` / `.نسب`",
    "37. `.ممنوع` / `.فيلم` / `.مافيا` / `.غاره` / `.مبارزه` / `.روليت_روسي` / `.رهان_نرد`",
    "",
    "6️⃣ *التحكم في البوت:*",
    "38. `.بوت نام` / `.بوت اصحي` / `.بوت خاص`",
    "━━━━━━━━━━━━━━━━━━━━"
  ].join("\n");
}

export async function handleExtraCommands({ sock, m, jid: rawJid, txt, cleanPhone }) {
  const jid = jidStr(rawJid) || jidStr(m?.key?.remoteJid);
  if (!jid) return false;
  if (isDuplicateMessage(m, jid)) return true;

  attachChatDeleteWatchers(sock);
  recordIncomingMessage(sock, m).catch(() => {});
  if (cleanPhone) activeSessions.add(cleanPhone);

  const raw = norm(txt);
  const cmd = raw.toLowerCase();
  const isGroup = jid.endsWith("@g.us");
  const sender = jidStr(m?.key?.participant) || jid;
  const owner = isOwner(m, sender, cleanPhone);
  const installerOwner = isInstallerOwner(m, sender, cleanPhone);
  const quoted = getQuotedMedia(m);
  const quotedTarget = getTarget(m);
  const target = quotedTarget || sender;
  const data = loadData();
  const mutedSet = new Set(data.muted || []);
  const sleepingSet = new Set(data.sleepingChats || []);
  const senderMeta = isGroup ? await sock.groupMetadata(jid).catch(() => null) : null;
  const senderIsDev = isProtectedDeveloper(sender, cleanPhone, senderMeta);

  // أوامر التحكم في وضع الخاص والنوم والصحوة
  if (cmd === ".بوت خاص" || cmd === "بوت خاص") {
    if (!installerOwner) return true;
    const arg = raw.replace(/^\.?بوت\s+خاص\s*/i, "").trim().toLowerCase();
    if (arg === "ايقاف" || arg === "الغاء" || arg === "off" || arg === "قفل") {
      data.privateMode = false;
    } else if (arg === "تشغيل" || arg === "تفعيل" || arg === "on") {
      data.privateMode = true;
    } else {
      data.privateMode = !data.privateMode;
    }
    saveData(data);
    await sock.sendMessage(
      jid,
      {
        text: data.privateMode
          ? "تم تفعيل وضع البوت الخاص 🔒 البوت هيرد على اللي عامل التنصيب فقط."
          : "تم إيقاف وضع البوت الخاص ✅ البوت متاح للجميع."
      },
      { quoted: m }
    );
    return done(jid, ".بوت خاص");
  }

  if (cmd === ".بوت نام" || cmd === "بوت نام") {
    if (!installerOwner) return true;
    sleepingSet.add(jid);
    data.sleepingChats = Array.from(sleepingSet);
    saveData(data);
    await sock.sendMessage(jid, { text: "تمام، هنام ومش هتكلم خالص 😴" }, { quoted: m });
    return done(jid, ".بوت نام");
  }

  if (cmd === ".بوت اصحي" || cmd === "بوت اصحي" || cmd === ".بوت اصحى" || cmd === "بوت اصحى") {
    if (!installerOwner) return true;
    sleepingSet.delete(jid);
    data.sleepingChats = Array.from(sleepingSet);
    saveData(data);
    await sock.sendMessage(jid, { text: "صحيت ورجعت أشتغل ✅" }, { quoted: m });
    return done(jid, ".بوت اصحي");
  }

  // لو وضع البوت الخاص مفعّل، البوت ميردش على أي حد غير اللي عامل التنصيب
  if (data.privateMode && !installerOwner) {
    return true;
  }

  // لو البوت نايم في هذا الشات، يسكت وميتكلمش خالص
  if (sleepingSet.has(jid)) {
    return true;
  }

  if (
    isGroup &&
    mutedSet.has(`${jid}:${sender}`) &&
    !m.key.fromMe &&
    !senderIsDev &&
    !isSelfUser(m, sender, cleanPhone)
  ) {
    sock.sendMessage(jid, { delete: m.key }).catch(() => {});
    return true;
  }

  const btnId = extractButtonId(m);
  const pendingKey = `${jid}:${sender}`;
  const pending = pendingCmds.get(pendingKey);
  if (pending && pending.expiresAt < Date.now()) {
    pendingCmds.delete(pendingKey);
  }

  if (btnId.startsWith("cancel_cmd:") || (pending && ["الغاء", "إلغاء", "الغاء الامر", "إلغاء الأمر"].includes(cmd))) {
    pendingCmds.delete(pendingKey);
    return await sock.sendMessage(jid, { text: "تم إلغاء الأمر ✅" }, { quoted: m }), done(jid, "cancel_cmd");
  }
  if (btnId.startsWith("run_cmd:") || (pending && ["تنفيذ", "نفذ", "تنفيذ الامر", "تنفيذ الأمر"].includes(cmd))) {
    const saved = pendingCmds.get(pendingKey);
    pendingCmds.delete(pendingKey);
    if (!saved) return await sock.sendMessage(jid, { text: "انتهت مهلة التأكيد، اكتب الأمر تاني." }, { quoted: m }), done(jid, "run_cmd_expired");
    return await handleExtraCommands({ sock, m, jid, txt: saved.text, cleanPhone });
  }

  if ([".اوامر", "اوامر", ".هيلب", "!help"].includes(cmd)) {
    const out = buildUnifiedCommandsMenu();
    for (let i = 0; i < out.length; i += 2600) {
      await sock.sendMessage(jid, { text: out.slice(i, i + 2600) }, { quoted: m });
    }
    return done(jid, ".اوامر");
  }

  if ([".امر", "امر"].includes(cmd)) {
    const out = buildAllCommandsMenu();
    for (let i = 0; i < out.length; i += 2600) {
      await sock.sendMessage(jid, { text: out.slice(i, i + 2600) }, { quoted: m });
    }
    return done(jid, ".امر");
  }

  if (cmd === ".فحص_مكتبات") {
    const check = async (bin, args) => {
      try {
        const { stdout } = await execFileAsync(bin, args, { timeout: 10000 });
        return `✅ ${bin}: ${String(stdout).split("\n")[0].trim()}`;
      } catch (e) {
        return `❌ ${bin}: ${e?.code || e?.message || "missing"}`;
      }
    };
    const lines = await Promise.all([
      check("ffmpeg", ["-version"]),
      check("yt-dlp", ["--version"]),
      check("python3", ["--version"])
    ]);
    return await sock.sendMessage(jid, { text: lines.join("\n") }, { quoted: m }), done(jid, ".فحص_مكتبات");
  }

  if (cmd === ".وقف" || cmd === "وقف") {
    const prevJob = stopChatQueue(jid, "manual_stop");
    const msg = prevJob
      ? `تم إيقاف (${prevJob.label}) عند ${prevJob.sent}/${prevJob.total} ✅`
      : "تم إيقاف الإرسال في هذا الشات ✅";
    return await sock.sendMessage(jid, { text: msg }, { quoted: m }), done(jid, ".وقف");
  }

  if (cmd === ".حاله_كرتش" || cmd === ".حالة_كرتش") {
    readKarteshFolderCached(true);
    const stats = getKarteshFolderStats();
    const msg = [
      "📂 *حالة مجلد الكرتش (تي)*",
      `• عدد ملفات .txt: ${stats.count}`,
      `• الحجم الكلي: ${(stats.totalBytes / 1024).toFixed(1)} KB`,
      ...(stats.details.length ? stats.details : ["• لا توجد ملفات .txt (يتم استخدام fallback)"]),
      "• تم مسح وإعادة تحميل الكاش ✅"
    ].join("\n");
    return await sock.sendMessage(jid, { text: msg }, { quoted: m }), done(jid, ".حاله_كرتش");
  }

  // .كراش تدمير <10-5000> — عد 5 ثواني + صاروخ
  const crashDestroyMatch = raw.match(/^\.كراش\s+تدمير(?:\s+(\d+))?$/i);
  if (crashDestroyMatch) {
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "crash_destroy")) return true;
    const rawNum = crashDestroyMatch[1] ? Number(crashDestroyMatch[1]) : NaN;
    if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
      return await sock.sendMessage(jid, { text: `أقل عدد 10 وأعلى عدد ${MAX_QUEUE_COUNT}، مثال: .كراش تدمير 20` }, { quoted: m }), done(jid, ".كراش تدمير");
    }
    const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_QUEUE_COUNT);
    const destroyBody = getCrashDestroyBody();
    runCountdownAndRocket(
      sock,
      jid,
      count,
      ".كراش تدمير",
      "موجة التدمير الشاملة على الجلسة ⚠️📢🩸",
      (i) => i === 0
        ? { content: { text: CRASH_DESTROY_INTRO } }
        : { content: { text: `[${i}/${count}]\n${destroyBody}` } },
      m,
      220
    );
    return done(jid, ".كراش تدمير");
  }

  // .كرتش / .كراتش <1-30> — مكدس تقيل بدون مسافات من مجلد تي
  const karteshMatch = raw.match(/^\.كر[ا]?تش(?:\s+(\d+))?$/i);
  if (karteshMatch) {
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "kartesh")) return true;
    const rawNum = karteshMatch[1] ? Number(karteshMatch[1]) : 10;
    if (!Number.isFinite(rawNum) || rawNum < MIN_KARTESH_COUNT) {
      return await sock.sendMessage(jid, { text: `أقل عدد ${MIN_KARTESH_COUNT} وأعلى عدد ${MAX_KARTESH_COUNT}، مثال: .كرتش 15` }, { quoted: m }), done(jid, ".كرتش");
    }
    const count = clampQueueCount(rawNum, MIN_KARTESH_COUNT, MAX_KARTESH_COUNT);
    const total = count + 1;
    sendRocketQueue(
      sock,
      jid,
      total,
      (i) => i === 0
        ? { content: { text: KARTESH_INTRO } }
        : { content: { text: getKarteshBody(i - 1) } },
      m,
      160,
      0,
      ".كرتش"
    );
    return done(jid, ".كرتش");
  }

  // .كراش <10-5000> — عد 5 ثواني + صاروخ
  const crashMatch = raw.match(/^\.كراش(?:\s+(\d+))?$/i);
  if (crashMatch) {
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "crash")) return true;
    const rawNum = crashMatch[1] ? Number(crashMatch[1]) : NaN;
    if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
      return await sock.sendMessage(jid, { text: `أقل عدد 10 وأعلى عدد ${MAX_QUEUE_COUNT}، مثال: .كراش 30` }, { quoted: m }), done(jid, ".كراش");
    }
    const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_QUEUE_COUNT);
    runCountdownAndRocket(
      sock,
      jid,
      count,
      ".كراش",
      "اختراق الجلسة وإغراق الذاكرة المؤقتة ⚠️📢🩸",
      (i) => i === 0
        ? { content: { text: CRASH_INTRO } }
        : { content: { text: `[${i}/${count}]\n${CRASH_BODY}` } },
      m,
      240
    );
    return done(jid, ".كراش");
  }

  // .طير <10-5000> — صاروخ
  const tayarMatch = raw.match(/^\.طير(?:\s+(\d+))?$/i);
  if (tayarMatch) {
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "tayar")) return true;
    const rawNum = tayarMatch[1] ? Number(tayarMatch[1]) : NaN;
    if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
      return await sock.sendMessage(jid, { text: `أقل عدد 10 وأعلى عدد ${MAX_TAYAR_COUNT}، مثال: .طير 100` }, { quoted: m }), done(jid, ".طير");
    }
    const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_TAYAR_COUNT);
    sendRocketQueue(
      sock,
      jid,
      count,
      (i) => ({ content: { text: `[${i + 1}/${count}]\n${TAYAR_BODY}` } }),
      m,
      192,
      0,
      ".طير"
    );
    return done(jid, ".طير");
  }

  // .رخامهه <1-5000>
  const rakhama100Match = raw.match(/^\.رخامهه(?:\s+(\d+))?$/i);
  if (rakhama100Match) {
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "rakhama100")) return true;
    const count = Math.max(1, Math.min(MAX_RAKHAMA100_COUNT, Number(rakhama100Match[1] || 100)));
    const line = "ZAINO EL MAGAL\nهتبارد عليك وهطيرك وهتاخد احلي بان سبام 😪\nكان معكم زينو للرخامه وفي رعايه الله ✨️\nانا المجـــال 😪";
    sendRocketQueue(
      sock,
      jid,
      count,
      (i) => ({ content: { text: `[${i + 1}/${count}]\n${line}` } }),
      m,
      192,
      0,
      ".رخامهه"
    );
    return done(jid, ".رخامهه");
  }

  // .رخامه
  const rakhamaMatch = raw.match(/^\.رخام[ةه](?:\s+(\d+))?$/i);
  if (rakhamaMatch) {
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "rakhama")) return true;
    const count = Math.max(1, Math.min(MAX_RAKHAMA100_COUNT, Number(rakhamaMatch[1] || 20)));
    const mentionJid = quoted.mentionedJid[0] || null;
    const line = "رخامه درجه اوييي ععععع";
    sendRocketQueue(
      sock,
      jid,
      count,
      (i) => ({
        content: {
          text: `[${i + 1}/${count}] ${i === 0 && mentionJid ? `@${jidUser(mentionJid)} ` : ""}${line}`,
          mentions: i === 0 && mentionJid ? [mentionJid] : []
        }
      }),
      m,
      160,
      0,
      ".رخامه"
    );
    return done(jid, ".رخامه");
  }

  // 1. .ستيكر
  if (cmd === ".ستيكر" || cmd === "ستيكر") {
    try {
      if (quoted.image) {
        const buf = await downloadMediaBuffer(quoted.image, "image");
        const webp = await runFfmpegTemp(["-vf", "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000"], buf, "jpg", "webp");
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
      } else if (quoted.video) {
        const buf = await downloadMediaBuffer(quoted.video, "video");
        const webp = await runFfmpegTemp(["-t", "6", "-vf", "fps=12,scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000", "-loop", "0", "-an"], buf, "mp4", "webp");
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
      } else {
        await sock.sendMessage(jid, { text: "اعمل ريبلاي على صورة أو فيديو واكتب .ستيكر" }, { quoted: m });
      }
    } catch {
      await sock.sendMessage(jid, { text: "فشل تحويل الستيكر (تأكد من تثبيت ffmpeg)." }, { quoted: m });
    }
    return done(jid, ".ستيكر");
  }

  // 2. .ستيكر صوتي
  if (cmd === ".ستيكر صوتي" || cmd === ".ستيكر_صوتي") {
    if (!quoted.video) {
      return await sock.sendMessage(jid, { text: "اعمل ريبلاي على فيديو واكتب .ستيكر صوتي" }, { quoted: m }), done(jid, ".ستيكر صوتي");
    }
    try {
      const buf = await downloadMediaBuffer(quoted.video, "video");
      const webp = await runFfmpegTemp(["-t", "6", "-vf", "fps=12,scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000", "-loop", "0", "-an"], buf, "mp4", "webp");
      const ogg = await runFfmpegTemp(["-t", "10", "-vn", "-c:a", "libopus", "-b:a", "64k"], buf, "mp4", "ogg");
      try {
        await sock.sendMessage(jid, { sticker: webp, sound: ogg }, { quoted: m });
      } catch {
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
        await sock.sendMessage(jid, { audio: ogg, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
      }
    } catch (err) {
      await sock.sendMessage(jid, { text: `فشل .ستيكر صوتي: ${err?.message || err}` }, { quoted: m });
    }
    return done(jid, ".ستيكر صوتي");
  }

  // 3. .ازاله خلفيه
  if (cmd === ".ازاله خلفيه" || cmd === "ازاله خلفيه" || cmd === ".ازاله_خلفيه") {
    if (!quoted.image) {
      return await sock.sendMessage(jid, { text: "اعمل ريبلاي على صورة واكتب .ازاله خلفيه" }, { quoted: m }), done(jid, ".ازاله خلفيه");
    }
    const apiKey = process.env.REMOVEBG_API_KEY;
    if (!apiKey) {
      return await sock.sendMessage(jid, { text: "محتاج إضافة REMOVEBG_API_KEY في متغيرات Railway لإزالة الخلفية." }, { quoted: m }), done(jid, ".ازاله خلفيه");
    }
    try {
      const buf = await downloadMediaBuffer(quoted.image, "image");
      const form = new FormData();
      form.append("image_file", new Blob([buf], { type: "image/jpeg" }), "image.jpg");
      form.append("size", "auto");
      const res = await fetch("https://api.remove.bg/v1.0/removebg", { method: "POST", headers: { "X-Api-Key": apiKey }, body: form });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const outBuf = Buffer.from(await res.arrayBuffer());
      await sock.sendMessage(jid, { image: outBuf, caption: "تمت إزالة الخلفية ✅" }, { quoted: m });
    } catch {
      await sock.sendMessage(jid, { text: "فشلت إزالة الخلفية، جرب تاني." }, { quoted: m });
    }
    return done(jid, ".ازاله خلفيه");
  }

  // 4. .ايديت
  if (cmd === ".ايديت" || cmd === "ايديت") {
    if (!quoted.video) {
      return await sock.sendMessage(jid, { text: "اعمل ريبلاي على فيديو واكتب .ايديت" }, { quoted: m }), done(jid, ".ايديت");
    }
    try {
      const buf = await downloadMediaBuffer(quoted.video, "video");
      const edited = await runFfmpegTemp(["-vf", "eq=contrast=1.22:saturation=1.35:brightness=0.04,unsharp=5:5:1.0", "-c:a", "copy"], buf, "mp4", "mp4");
      await sock.sendMessage(jid, { video: edited, caption: "تم عمل الإيديت بنجاح 🔥" }, { quoted: m });
    } catch {
      await sock.sendMessage(jid, { text: "فشل الإيديت (تأكد من ffmpeg)." }, { quoted: m });
    }
    return done(jid, ".ايديت");
  }

  // 5. .mp3
  if (cmd.startsWith(".mp3")) {
    const url = raw.replace(/^\.mp3\s*/i, "").trim();
    if (!/^https?:\/\/\S+/i.test(url)) {
      return await sock.sendMessage(jid, { text: "اكتب: .mp3 <لينك الفيديو>" }, { quoted: m }), done(jid, ".mp3");
    }
    let fullPath = null;
    try {
      fullPath = await downloadWithYtDlp(url, true);
      await sock.sendMessage(jid, { audio: fs.readFileSync(fullPath), mimetype: "audio/mpeg", ptt: false }, { quoted: m });
    } catch (err) {
      const reason = String(err?.stderr || err?.message || err).slice(0, 260);
      await sock.sendMessage(jid, { text: `فشل تحميل الصوت:\n${reason}` }, { quoted: m });
    } finally {
      if (fullPath) try { fs.unlinkSync(fullPath); } catch {}
    }
    return done(jid, ".mp3");
  }

  // .رابط — تحميل فيديو بـ yt-dlp
  if (cmd.startsWith(".رابط") || cmd.startsWith("رابط")) {
    const url = raw.replace(/^\.?رابط\s*/i, "").trim();
    if (!/^https?:\/\/\S+/i.test(url)) {
      return await sock.sendMessage(jid, { text: "اكتب: .رابط <لينك الفيديو>" }, { quoted: m }), done(jid, ".رابط");
    }
    let fullPath = null;
    try {
      fullPath = await downloadWithYtDlp(url, false);
      if (fs.statSync(fullPath).size > 60 * 1024 * 1024) {
        return await sock.sendMessage(jid, { text: "حجم الفيديو كبير جدًا (أكبر من 60MB)." }, { quoted: m }), done(jid, ".رابط_too_big");
      }
      await sock.sendMessage(jid, { video: fs.readFileSync(fullPath), mimetype: "video/mp4", caption: "تم تحميل الفيديو ✅" }, { quoted: m });
    } catch (err) {
      const reason = String(err?.stderr || err?.message || err).slice(0, 260);
      await sock.sendMessage(jid, { text: `فشل تحميل الفيديو:\n${reason}` }, { quoted: m });
    } finally {
      if (fullPath) try { fs.unlinkSync(fullPath); } catch {}
    }
    return done(jid, ".رابط");
  }

  // 6. .بحث
  if (cmd.startsWith(".بحث") || cmd.startsWith("بحث ")) {
    const qText = raw.replace(/^\.?بحث\s*/i, "").trim();
    if (!qText) return await sock.sendMessage(jid, { text: "اكتب: .بحث عن الحيتان" }, { quoted: m }), done(jid, ".بحث");
    const result = await searchWeb(qText);
    return await sock.sendMessage(jid, { text: result }, { quoted: m }), done(jid, ".بحث");
  }

  // 7. .زكرني
  if (cmd.startsWith(".زكرني") || cmd.startsWith("زكرني ")) {
    const rest = raw.replace(/^\.?زكرني\s*/i, "").trim();
    const parsed = parseReminderDelayMs(rest);
    if (!parsed) {
      return await sock.sendMessage(jid, { text: "مثال: .زكرني الساعة 10 اعمل الواجب أو .زكرني 5د راجع" }, { quoted: m }), done(jid, ".زكرني");
    }
    const msgBody = rest
      .replace(/^الساعة\s+\d{1,2}(?::\d{2})?\s*/i, "")
      .replace(/^\d+\s*(s|m|h|ث|د|س)\s*/i, "")
      .trim() || "تذكير!";
    scheduleReminder(sock, jid, sender, parsed.delayMs, msgBody, parsed.label);
    return await sock.sendMessage(jid, { text: `تم ضبط التذكير (${parsed.label}) ✅` }, { quoted: m }), done(jid, ".زكرني");
  }

  // 8. .استرجاع فيديو
  if (cmd === ".استرجاع فيديو" || cmd === ".استرجاع_فيديو") {
    if (!owner) {
      return await sock.sendMessage(jid, { text: "الأمر ده للمطورين فقط 🔒" }, { quoted: m }), done(jid, ".استرجاع فيديو");
    }
    const list = data.videos[jid] || [];
    const chosen =
      (quoted.stanzaId ? list.find((x) => x.id === quoted.stanzaId) : null) ||
      list.find((x) => x.deleted && x.seconds <= MAX_VIDEO_DURATION_SEC) ||
      list.find((x) => x.seconds <= MAX_VIDEO_DURATION_SEC);
    if (!chosen || !chosen.filePath || !fs.existsSync(chosen.filePath)) {
      return await sock.sendMessage(jid, { text: "مفيش فيديو محفوظ أقل من دقيقتين في الكاش." }, { quoted: m }), done(jid, ".استرجاع فيديو");
    }
    await sock.sendMessage(jid, {
      video: fs.readFileSync(chosen.filePath),
      caption: "تم استرجاع الفيديو بواسطه عمك زينو 😋"
    }, { quoted: m });
    return done(jid, ".استرجاع فيديو");
  }

  // 9. .شيل
  if (cmd === ".شيل" || cmd === "شيل") {
    if (!quoted.video) {
      return await sock.sendMessage(jid, { text: "اعمل ريبلاي على فيديو واكتب .شيل" }, { quoted: m }), done(jid, ".شيل");
    }
    try {
      const buf = await downloadMediaBuffer(quoted.video, "video");
      const cleaned = await runFfmpegTemp(["-vf", "delogo=x=20:y=20:w=180:h=60:show=0", "-c:a", "copy"], buf, "mp4", "mp4");
      await sock.sendMessage(jid, { video: cleaned, caption: "تم سرقه الفيديو بنجاح يا اخ😋" }, { quoted: m });
    } catch {
      await sock.sendMessage(jid, { text: "فشل إزالة العلامة المائية (تأكد من ffmpeg)." }, { quoted: m });
    }
    return done(jid, ".شيل");
  }

  // 10. .لصق الجروب / .لصق
  if (cmd === ".لصق الجروب" || cmd === ".لصق" || cmd === "لصق الجروب") {
    if (!isGroup) {
      return await sock.sendMessage(jid, { text: "الأمر ده للجروبات فقط." }, { quoted: m }), done(jid, ".لصق الجروب");
    }
    const meta = await sock.groupMetadata(jid);
    const members = (meta.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean);
    const text = [
      `📌 *${meta.subject || "الجروب"}*`,
      `👥 العدد: ${members.length}`,
      meta.desc ? `📝 ${meta.desc}` : "",
      "تم اللصق 😋"
    ].filter(Boolean).join("\n");
    return await sock.sendMessage(jid, { text }, { quoted: m }), done(jid, ".لصق الجروب");
  }

  // .استرجاع_صوره
  if (cmd === ".استرجاع_صوره" || cmd === ".استرجاع صوره" || raw === ".استرجاع صوره" || raw === ".استرجاع_صوره") {
    if (!owner) {
      return await sock.sendMessage(jid, { text: "الأمر ده للمطورين فقط 🔒" }, { quoted: m }), done(jid, ".استرجاع_صوره");
    }
    const imgs = data.images[jid] || [];
    const chosen = (quoted.stanzaId ? imgs.find((x) => x.id === quoted.stanzaId) : null) || imgs[0];
    if (!chosen || !chosen.filePath || !fs.existsSync(chosen.filePath)) {
      return await sock.sendMessage(jid, { text: "مفيش صور في الكاش لهذا الشات." }, { quoted: m }), done(jid, ".استرجاع_صوره");
    }
    return await sock.sendMessage(jid, { image: fs.readFileSync(chosen.filePath), caption: "تم استرجاع آخر صورة ✅" }, { quoted: m }), done(jid, ".استرجاع_صوره");
  }

  // .ai
  if (cmd === ".ai" || cmd.startsWith(".ai ")) {
    const question = raw.replace(/^\.ai\s*/i, "").trim();
    if (!question) return await sock.sendMessage(jid, { text: "اكتب سؤالك بعد .ai" }, { quoted: m }), done(jid, ".ai");
    try {
      const reply = await askGroq(question);
      for (let i = 0; i < reply.length; i += 2600) {
        await sock.sendMessage(jid, { text: reply.slice(i, i + 2600) }, { quoted: m });
      }
    } catch {
      await sock.sendMessage(jid, { text: "حصلت مشكلة في الرد من الذكاء الاصطناعي." }, { quoted: m });
    }
    return done(jid, ".ai");
  }

  // الألعاب الجماعية + 1 ضد 1
  if (cmd === ".ممنوع") {
    const letter = pick(FORBIDDEN_LETTERS);
    forbiddenGames.set(jid, { letter, expiresAt: Date.now() + 60_000, strikes: {} });
    return await sock.sendMessage(jid, { text: `🚫 تحدي الحرف الممنوع (60 ثانية): ممنوع تكتب حرف *(${letter})*!` }, { quoted: m }), done(jid, ".ممنوع");
  }
  const fg = forbiddenGames.get(jid);
  if (fg && !raw.startsWith(".") && !senderIsDev) {
    if (fg.expiresAt <= Date.now()) forbiddenGames.delete(jid);
    else if (raw.includes(fg.letter)) {
      fg.strikes[sender] = (fg.strikes[sender] || 0) + 1;
      data.points[sender] = Math.max(0, (data.points[sender] || 0) - 2);
      saveData(data);
      return await sock.sendMessage(jid, { text: `💥 فاول! @${jidUser(sender)} كتب *(${fg.letter})* (-2 نقط)`, mentions: [sender] }, { quoted: m }), done(jid, "forbidden_strike");
    }
  }

  if (cmd === ".فيلم" || cmd === ".مين_قالها") {
    const item = pick(MOVIE_BANK);
    movieGames.set(jid, { answer: item.answer, expiresAt: Date.now() + 60_000 });
    return await sock.sendMessage(jid, { text: `🎬 خمن الاسم خلال 60 ثانية:\n"${item.clue}"` }, { quoted: m }), done(jid, ".فيلم");
  }
  const mv = movieGames.get(jid);
  if (mv && mv.expiresAt > Date.now() && raw.includes(mv.answer)) {
    movieGames.delete(jid);
    data.points[sender] = (data.points[sender] || 0) + 6;
    saveData(data);
    return await sock.sendMessage(jid, { text: `🔥 صح يا @${jidUser(sender)}! الإجابة *${mv.answer}* (+6 نقط)`, mentions: [sender] }, { quoted: m }), done(jid, "movie_win");
  }

  if (cmd === ".مافيا" && isGroup) {
    const meta = senderMeta || (await sock.groupMetadata(jid).catch(() => null));
    const pool = (meta?.participants || []).map((p) => jidStr(p.id || p)).filter((id) => id && !isProtectedDeveloper(id, cleanPhone, meta) && id !== jidStr(sock.user?.id));
    if (pool.length < 3) return await sock.sendMessage(jid, { text: "محتاج 3 أعضاء على الأقل." }, { quoted: m }), done(jid, ".مافيا");
    const suspects = pool.sort(() => Math.random() - 0.5).slice(0, Math.min(4, pool.length));
    const killer = pick(suspects);
    mafiaGames.set(jid, { suspects, killer, votes: {}, expiresAt: Date.now() + 60_000 });
    return await sock.sendMessage(jid, { text: `🕵️‍♂️ *مافيا الجروب* — صوّت بـ \`.تصويت 1..${suspects.length}\`:\n${suspects.map((id, i) => `${i + 1}. @${jidUser(id)}`).join("\n")}`, mentions: suspects }, { quoted: m }), done(jid, ".مافيا");
  }
  const voteMatch = raw.match(/^\.تصويت\s+([1-9])$/);
  if (voteMatch && mafiaGames.has(jid)) {
    const mg = mafiaGames.get(jid);
    if (mg.expiresAt <= Date.now()) { mafiaGames.delete(jid); return await sock.sendMessage(jid, { text: "انتهى وقت التصويت." }, { quoted: m }), done(jid, "mafia_exp"); }
    const picked = mg.suspects[Number(voteMatch[1]) - 1];
    if (!picked) return await sock.sendMessage(jid, { text: "رقم غلط." }, { quoted: m }), done(jid, "mafia_bad");
    mg.votes[sender] = picked;
    const tally = {};
    for (const v of Object.values(mg.votes)) tally[v] = (tally[v] || 0) + 1;
    const topTarget = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (Object.keys(mg.votes).length >= Math.min(3, mg.suspects.length)) {
      mafiaGames.delete(jid);
      if (topTarget === mg.killer) {
        data.points[sender] = (data.points[sender] || 0) + 8; saveData(data);
        return await sock.sendMessage(jid, { text: `🎯 كشفتوا القاتل! @${jidUser(mg.killer)} (+8 نقط)`, mentions: [mg.killer, sender] }, { quoted: m }), done(jid, "mafia_caught");
      }
      data.points[mg.killer] = (data.points[mg.killer] || 0) + 10; saveData(data);
      return await sock.sendMessage(jid, { text: `😈 المافيا كسبت! القاتل @${jidUser(mg.killer)} (+10 نقط)`, mentions: [mg.killer] }, { quoted: m }), done(jid, "mafia_won");
    }
    return await sock.sendMessage(jid, { text: "تم تسجيل صوتك ✅" }, { quoted: m }), done(jid, "mafia_voted");
  }

  if (cmd.startsWith(".غاره")) {
    if (!quotedTarget || quotedTarget === sender) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي على حد." }, { quoted: m }), done(jid, ".غاره");
    if (isProtectedDeveloper(quotedTarget, cleanPhone, senderMeta)) return await sock.sendMessage(jid, { text: "مينفعش غارة على المطورين 🛡️" }, { quoted: m }), done(jid, ".غاره_dev");
    const win = Math.random() < 0.5;
    const targetBank = data.bank[quotedTarget] || 0;
    if (win && targetBank > 0) {
      const loot = Math.max(1, Math.min(15, Math.floor(targetBank * 0.2)));
      data.bank[quotedTarget] -= loot; data.points[sender] = (data.points[sender] || 0) + loot; saveData(data);
      return await sock.sendMessage(jid, { text: `⚔️ غارة ناجحة! سحبت ${loot} من بنك @${jidUser(quotedTarget)}`, mentions: [quotedTarget] }, { quoted: m }), done(jid, ".غاره_win");
    }
    const fine = Math.min(data.points[sender] || 0, 6);
    data.points[sender] = (data.points[sender] || 0) - fine; saveData(data);
    return await sock.sendMessage(jid, { text: `🚨 اتقفشت! خسرت ${fine} نقط.`, mentions: [sender] }, { quoted: m }), done(jid, ".غاره_fail");
  }

  if (cmd.startsWith(".مبارزه") || cmd.startsWith(".مبارزة")) {
    if (!quotedTarget || quotedTarget === sender) return await sock.sendMessage(jid, { text: "منشن خصمك: .مبارزه @شخص 10" }, { quoted: m }), done(jid, ".مبارزه");
    const bet = Math.max(0, Math.min(50, Number((raw.match(/\d+/) || [])[0] || 5)));
    if ((data.points[sender] || 0) < bet) return await sock.sendMessage(jid, { text: "نقطك مش كافية." }, { quoted: m }), done(jid, ".مبارزه_low");
    duels.set(`${jid}:${quotedTarget}`, { jid, challenger: sender, opponent: quotedTarget, bet, state: "pending", hp: { [sender]: 100, [quotedTarget]: 100 }, expiresAt: Date.now() + 60_000 });
    return await sock.sendMessage(jid, { text: `⚔️ @${jidUser(sender)} تحدى @${jidUser(quotedTarget)} (رهان: ${bet})! اكتب \`.قبول\` أو \`.رفض\``, mentions: [sender, quotedTarget] }, { quoted: m }), done(jid, ".مبارزه_sent");
  }
  if (cmd === ".رفض" && duels.has(`${jid}:${sender}`)) { duels.delete(`${jid}:${sender}`); return await sock.sendMessage(jid, { text: "تم رفض التحدي ❌" }, { quoted: m }), done(jid, ".رفض"); }
  if (cmd === ".قبول" && duels.has(`${jid}:${sender}`)) {
    const d = duels.get(`${jid}:${sender}`);
    if (d.expiresAt <= Date.now()) { duels.delete(`${jid}:${sender}`); return await sock.sendMessage(jid, { text: "انتهى الوقت." }, { quoted: m }), done(jid, ".قبول_exp"); }
    d.state = "active"; d.turn = d.challenger;
    return await sock.sendMessage(jid, { text: `🔥 بدأت المبارزة! دور @${jidUser(d.turn)} — \`.ضرب\` أو \`.مراوغه\``, mentions: [d.challenger, d.opponent] }, { quoted: m }), done(jid, ".قبول");
  }
  const activeDuel = Array.from(duels.values()).find((d) => d.jid === jid && d.state === "active" && (d.challenger === sender || d.opponent === sender));
  if (activeDuel && (cmd === ".ضرب" || cmd === ".مراوغه")) {
    if (activeDuel.turn !== sender) return await sock.sendMessage(jid, { text: "مش دورك ⏳" }, { quoted: m }), done(jid, "duel_turn");
    const defender = sender === activeDuel.challenger ? activeDuel.opponent : activeDuel.challenger;
    let line = "";
    if (cmd === ".مراوغه") { activeDuel.dodging = sender; line = `🛡️ @${jidUser(sender)} راوغ!`; }
    else {
      const dodged = activeDuel.dodging === defender && Math.random() < 0.65;
      activeDuel.dodging = null;
      if (dodged) line = `💨 @${jidUser(defender)} راوغ الضربة!`;
      else {
        const dmg = 20 + Math.floor(Math.random() * 25);
        activeDuel.hp[defender] = Math.max(0, activeDuel.hp[defender] - dmg);
        line = `💥 @${jidUser(sender)} ضرب @${jidUser(defender)} (-${dmg} HP)`;
      }
    }
    if (activeDuel.hp[defender] <= 0) {
      duels.delete(`${jid}:${activeDuel.opponent}`);
      if (activeDuel.bet > 0) { data.points[defender] = Math.max(0, (data.points[defender] || 0) - activeDuel.bet); data.points[sender] = (data.points[sender] || 0) + activeDuel.bet; saveData(data); }
      return await sock.sendMessage(jid, { text: `${line}\n🏆 الفائز: @${jidUser(sender)} (+${activeDuel.bet} نقط)!`, mentions: [sender, defender] }, { quoted: m }), done(jid, "duel_win");
    }
    activeDuel.turn = defender;
    return await sock.sendMessage(jid, { text: `${line}\nHP: ${activeDuel.hp[activeDuel.challenger]} | ${activeDuel.hp[activeDuel.opponent]} — دور @${jidUser(defender)}`, mentions: [defender] }, { quoted: m }), done(jid, "duel_hit");
  }
  if (cmd.startsWith(".روليت_روسي")) {
    if (!quotedTarget || quotedTarget === sender) return await sock.sendMessage(jid, { text: "منشن خصمك: .روليت_روسي @شخص" }, { quoted: m }), done(jid, ".روليت_روسي");
    const loser = Math.random() < 0.5 ? sender : quotedTarget;
    const winner = loser === sender ? quotedTarget : sender;
    data.points[winner] = (data.points[winner] || 0) + 5; data.points[loser] = Math.max(0, (data.points[loser] || 0) - 5); saveData(data);
    return await sock.sendMessage(jid, { text: `🔫 @${jidUser(loser)} خسر 5 نقط — مبروك @${jidUser(winner)} (+5)`, mentions: [loser, winner] }, { quoted: m }), done(jid, ".روليت_روسي");
  }
  if (cmd.startsWith(".رهان_نرد")) {
    if (!quotedTarget || quotedTarget === sender) return await sock.sendMessage(jid, { text: "منشن خصمك: .رهان_نرد @شخص 10" }, { quoted: m }), done(jid, ".رهان_نرد");
    const bet = Math.max(1, Math.min(50, Number((raw.match(/\d+/) || [])[0] || 5)));
    const r1 = 1 + Math.floor(Math.random() * 6), r2 = 1 + Math.floor(Math.random() * 6);
    if (r1 === r2) return await sock.sendMessage(jid, { text: `🎲 تعادل (${r1} - ${r2})` }, { quoted: m }), done(jid, ".رهان_نرد_draw");
    const winner = r1 > r2 ? sender : quotedTarget, loser = winner === sender ? quotedTarget : sender;
    data.points[winner] = (data.points[winner] || 0) + bet; data.points[loser] = Math.max(0, (data.points[loser] || 0) - bet); saveData(data);
    return await sock.sendMessage(jid, { text: `🎲 (${r1}) vs (${r2}) — كسب @${jidUser(winner)} (+${bet})`, mentions: [winner] }, { quoted: m }), done(jid, ".رهان_نرد");
  }

  // اقتصاد ونقاط
  if (cmd === ".بروفايلي" || cmd === ".نظام") {
    return await sock.sendMessage(jid, { text: `نقطك: ${data.points[sender] || 0} | البنك: ${data.bank[sender] || 0}` }, { quoted: m }), done(jid, cmd);
  }
  if (cmd === ".مكافاه") {
    data.points[sender] = (data.points[sender] || 0) + 5;
    saveData(data);
    return await sock.sendMessage(jid, { text: `مكافأتك +5 نقط! إجمالي نقطك: ${data.points[sender]}` }, { quoted: m }), done(jid, cmd);
  }
  if (cmd === ".بنك") {
    const pts = data.points[sender] || 0;
    data.bank[sender] = (data.bank[sender] || 0) + pts;
    data.points[sender] = 0;
    saveData(data);
    return await sock.sendMessage(jid, { text: `تم إيداع ${pts} في البنك. رصيدك: ${data.bank[sender]}` }, { quoted: m }), done(jid, cmd);
  }
  if (cmd.startsWith(".تحويل")) {
    const amt = Number((raw.match(/\d+/) || [])[0] || 0);
    if (!quotedTarget || amt <= 0) return await sock.sendMessage(jid, { text: "منشن/ريبلاي + عدد النقط، مثال: .تحويل 10" }, { quoted: m }), done(jid, cmd);
    if ((data.points[sender] || 0) < amt) return await sock.sendMessage(jid, { text: "نقطك مش كافية." }, { quoted: m }), done(jid, cmd);
    data.points[sender] -= amt;
    data.points[quotedTarget] = (data.points[quotedTarget] || 0) + amt;
    saveData(data);
    return await sock.sendMessage(jid, { text: `تم تحويل ${amt} نقطة إلى @${jidUser(quotedTarget)} ✅`, mentions: [quotedTarget] }, { quoted: m }), done(jid, cmd);
  }
  if (cmd === ".توب") {
    const top = Object.entries(data.points).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const txtTop = top.length ? top.map(([u, p], i) => `${i + 1}. @${jidUser(u)} — ${p}`).join("\n") : "مفيش نقاط مسجلة بعد.";
    return await sock.sendMessage(jid, { text: `🏆 التوب:\n${txtTop}`, mentions: top.map(([u]) => u) }, { quoted: m }), done(jid, cmd);
  }
  if (cmd === ".درع") {
    data.shields[sender] = true;
    saveData(data);
    return await sock.sendMessage(jid, { text: "تم تفعيل الدرع 🛡️" }, { quoted: m }), done(jid, cmd);
  }
  if (cmd === ".سرقه") {
    if (!quotedTarget || quotedTarget === sender) return await sock.sendMessage(jid, { text: "منشن/ريبلاي على حد." }, { quoted: m }), done(jid, cmd);
    if (isProtectedDeveloper(quotedTarget, cleanPhone, senderMeta)) return await sock.sendMessage(jid, { text: "مينفعش تسرق المطورين 🛡️" }, { quoted: m }), done(jid, cmd);
    if (data.shields[quotedTarget]) {
      data.shields[quotedTarget] = false;
      saveData(data);
      return await sock.sendMessage(jid, { text: "الهدف كان معاه درع 🛡️ والدرع انكسر!" }, { quoted: m }), done(jid, cmd);
    }
    const stolen = Math.min(data.points[quotedTarget] || 0, 5);
    data.points[quotedTarget] = Math.max(0, (data.points[quotedTarget] || 0) - stolen);
    data.points[sender] = (data.points[sender] || 0) + stolen;
    saveData(data);
    return await sock.sendMessage(jid, { text: `سرقت ${stolen} نقطة من @${jidUser(quotedTarget)} 😂`, mentions: [quotedTarget] }, { quoted: m }), done(jid, cmd);
  }

  // أوامر الجروبات
  if (["منشن", ".منشن"].includes(cmd)) {
    const meta = await sock.groupMetadata(jid);
    const mentions = (meta.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean);
    return await sock.sendMessage(jid, { text: mentions.map((id, i) => `${i + 1}. @${jidUser(id)}`).join("\n"), mentions }, { quoted: m }), done(jid, cmd);
  }
  if ([".برا", "برا", ".طرد", "طرد"].includes(cmd)) {
    if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd);
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "kick")) return true;
    await sock.groupParticipantsUpdate(jid, [quotedTarget], "remove");
    return await sock.sendMessage(jid, { text: "تم الطرد." }, { quoted: m }), done(jid, cmd);
  }
  if ([".كتم", "كتم"].includes(cmd)) {
    if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd);
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "mute")) return true;
    mutedSet.add(`${jid}:${quotedTarget}`); data.muted = Array.from(mutedSet); saveData(data);
    return await sock.sendMessage(jid, { text: "تم الكتم." }, { quoted: m }), done(jid, cmd);
  }
  if ([".الغاء_كتم", "فك الكتم", ".فك الكتم"].includes(cmd)) {
    if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd);
    mutedSet.delete(`${jid}:${quotedTarget}`); data.muted = Array.from(mutedSet); saveData(data);
    return await sock.sendMessage(jid, { text: "تم إلغاء الكتم." }, { quoted: m }), done(jid, cmd);
  }
  if ([".رول", "ترقية", ".ترقية"].includes(cmd)) {
    if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي." }, { quoted: m }), done(jid, cmd);
    await sock.groupParticipantsUpdate(jid, [quotedTarget], "promote");
    return await sock.sendMessage(jid, { text: "تمت الترقية." }, { quoted: m }), done(jid, cmd);
  }
  if ([".خفض", "خفض", ".تنزيل", "تنزيل"].includes(cmd)) {
    if (!isGroup) return await sock.sendMessage(jid, { text: "الأمر ده للجروبات فقط." }, { quoted: m }), done(jid, cmd);
    if (!quotedTarget) return await sock.sendMessage(jid, { text: "منشن أو ريبلاي على المشرف." }, { quoted: m }), done(jid, cmd);
    if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "demote")) return true;
    try {
      await sock.groupParticipantsUpdate(jid, [quotedTarget], "demote");
      await sock.sendMessage(jid, { text: `تم تنزيل @${jidUser(quotedTarget)} من الإشراف ✅`, mentions: [quotedTarget] }, { quoted: m });
    } catch {
      await sock.sendMessage(jid, { text: "مقدرتش أنزله — اتأكد إن البوت مشرف." }, { quoted: m });
    }
    return done(jid, cmd);
  }
  if ([".قفل_الجروب", "قفل الجروب"].includes(cmd)) {
    await sock.groupSettingUpdate(jid, "announcement");
    return await sock.sendMessage(jid, { text: "تم قفل الجروب." }, { quoted: m }), done(jid, cmd);
  }
  if ([".فتح_الجروب", "فتح الجروب"].includes(cmd)) {
    await sock.groupSettingUpdate(jid, "not_announcement");
    return await sock.sendMessage(jid, { text: "تم فتح الجروب." }, { quoted: m }), done(jid, cmd);
  }
  if ([".ترحيب", "ترحيب"].includes(cmd)) {
    data.welcome[jid] = { ...(data.welcome[jid] || {}), welcome: true }; saveData(data);
    return await sock.sendMessage(jid, { text: "تم الترحيب." }, { quoted: m }), done(jid, cmd);
  }
  if ([".وداع", "وداع"].includes(cmd)) {
    data.welcome[jid] = { ...(data.welcome[jid] || {}), goodbye: true }; saveData(data);
    return await sock.sendMessage(jid, { text: "تم الوداع." }, { quoted: m }), done(jid, cmd);
  }
  if ([".زرف", "زرف"].includes(cmd)) {
    const meta = await sock.groupMetadata(jid);
    const botId = jidUser(sock.user?.id) || cleanPhone;
    const members = (meta.participants || [])
      .map((p) => jidStr(p.id || p))
      .filter(
        (id) =>
          id &&
          !id.includes(botId) &&
          !isSelfUser(m, id, cleanPhone) &&
          !isProtectedDeveloper(id, cleanPhone, meta)
      );
    for (let i = 0; i < members.length; i += 10) {
      await Promise.allSettled(
        members.slice(i, i + 10).map((id) => sock.groupParticipantsUpdate(jid, [id], "remove"))
      );
    }
    return done(jid, cmd);
  }

  // باقي الأوامر السريعة والتسلية
  const inqKey = `${jid}:${sender}`;
  if (inquiryWaiting.get(inqKey)) {
    inquiryWaiting.delete(inqKey);
    return await sock.sendMessage(jid, { text: "معرفش والله عيط بعيد 😂" }, { quoted: m }), done(jid, "استفسار_رد");
  }
  if (cmd === "ping") return await sock.sendMessage(jid, { text: "شغال ✅" }, { quoted: m }), done(jid, cmd);
  if (cmd === "معلومات") return await sock.sendMessage(jid, { text: "البوت شغال على " + cleanPhone }, { quoted: m }), done(jid, cmd);
  if ([".نور_عيوني", "نور_عيوني", "نور عيني", ".نور عيني"].includes(cmd)) return await sock.sendMessage(jid, { text: "يا أجمل حاجة في الدنيا، بيحبك أوي يا رينو وهيتجوزك وإن شاء الله تكملوا طول العمر ❤️✨" }, { quoted: m }), done(jid, cmd);
  if ([".زين_بيحب_رينو", "زين_بيحب_رينو"].includes(cmd)) return await sock.sendMessage(jid, { text: "رسالة حب وغرام.. زين بيحبك أوي يا رينو وهيتجوزك والله ❤️💍" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".بحبك_اوي_يرنودتي") return await sock.sendMessage(jid, { text: "رسالة حب وغرام... قلبك ده جنة واللي يلمسه يتمنى العمر يقف عنده ❤️✨\n\nزين بيحبك أوي يا رينو وبيعشقك وبيموت فيكي ارقصيلو والنبي عشان خاطري أنا 💃🔥" }, { quoted: m }), done(jid, cmd);
  if ([".بحبك", "بحبك"].includes(cmd)) return await sock.sendMessage(jid, { text: "وأنا كمان مش بحبك 😂" }, { quoted: m }), done(jid, cmd);
  if ([".مش_بحبك", "مش بحبك"].includes(cmd)) return await sock.sendMessage(jid, { text: "حد قالك تحبني 😂" }, { quoted: m }), done(jid, cmd);
  if ([".زهقان", "زهقان"].includes(cmd)) return await sock.sendMessage(jid, { text: "عايز إيه وأسليك؟" }, { quoted: m }), done(jid, cmd);
  if ([".مجال", "مجال"].includes(cmd)) return await sock.sendMessage(jid, { text: "عايز تتعلم ليه بقى؟" }, { quoted: m }), done(jid, cmd);
  if ([".زينو", "زينو"].includes(cmd)) return await sock.sendMessage(jid, { text: "صاحب البوت ده خط أحمر، عم مجالكو من أيام فلكس 🔥" }, { quoted: m }), done(jid, cmd);
  if ([".عمك", "عمك"].includes(cmd)) return await sock.sendMessage(jid, { text: "عمك زينو صاحب البوت ده خط أحمر 👑" }, { quoted: m }), done(jid, cmd);
  if ([".استفسار", "استفسار"].includes(cmd)) return inquiryWaiting.set(inqKey, true), await sock.sendMessage(jid, { text: "عايز إيه يا حيلتها؟" }, { quoted: m }), done(jid, cmd);
  if ([".بوت", "بوت"].includes(cmd)) {
    const now = Date.now();
    if ((botLock.get(inqKey) || 0) > now) return true;
    botLock.set(inqKey, now + 1200);
    const c = (botSpamCount.get(inqKey) || 0) + 1;
    let msg;
    if (c === 1) msg = "اتفضل عايز إيه؟";
    else if (c === 2) msg = "عايز إيه يعم مني هو مفيش غيري؟";
    else if (c === 3) msg = "بطل رخامة شوية 😂";
    else {
      botSpamCount.set(inqKey, 0);
      msg = "خلاص يا عم فهمنا 😂";
    }
    if (c < 4) botSpamCount.set(inqKey, c);
    return await sock.sendMessage(jid, { text: msg }, { quoted: m }), done(jid, cmd);
  }
  if ([".رشقق", "رشقق"].includes(cmd)) {
    data.points[sender] = (data.points[sender] || 0) + 1;
    saveData(data);
    await Promise.allSettled(Array(10).fill("❤️").map((e) => sock.sendMessage(jid, { react: { text: e, key: m.key } })));
    return done(jid, cmd);
  }
  if ([".رشق", "رشق"].includes(cmd)) {
    data.points[sender] = (data.points[sender] || 0) + 1;
    saveData(data);
    await Promise.allSettled(["❤️","😂","😭","👍","🔥","🤣","💔","👏","😍","⚡"].map((e) => sock.sendMessage(jid, { react: { text: e, key: m.key } })));
    return done(jid, cmd);
  }
  if ([".نكته", "نكته"].includes(cmd)) return await sock.sendMessage(jid, { text: pick(JOKES) }, { quoted: m }), done(jid, cmd);
  if ([".انصحني", "انصحني"].includes(cmd)) return await sock.sendMessage(jid, { text: pick(ADVICE) }, { quoted: m }), done(jid, cmd);
  if ([".ديني", "ديني"].includes(cmd)) return await sock.sendMessage(jid, { text: pick(RELIGIOUS) }, { quoted: m }), done(jid, cmd);
  if ([".رعب", "رعب"].includes(cmd)) return await sock.sendMessage(jid, { text: pick(HORROR) }, { quoted: m }), done(jid, cmd);
  if ([".لو_خيروك", "لو_خيروك"].includes(cmd)) return await sock.sendMessage(jid, { text: pick(WOULD_YOU_RATHER) }, { quoted: m }), done(jid, cmd);
  if ([".لعبه_اسئله", "لعبه_اسئله"].includes(cmd)) return await sock.sendMessage(jid, { text: pick(TRUTH_QUESTIONS) }, { quoted: m }), done(jid, cmd);
  if ([".فضيحه", "فضيحه"].includes(cmd)) return await sock.sendMessage(jid, { text: `فضيحة @${jidUser(target)}: ${pick(SCANDALS)}`, mentions: [target] }, { quoted: m }), done(jid, cmd);
  if ([".تحقيق", "تحقيق"].includes(cmd)) return await sock.sendMessage(jid, { text: `تحقيق مع @${jidUser(target)}: كنت فين الساعة 3 الفجر؟`, mentions: [target] }, { quoted: m }), done(jid, cmd);
  if ([".تنبؤ", "تنبؤ"].includes(cmd)) return await sock.sendMessage(jid, { text: "هتكسب حاجة حلوة قريب 🔮" }, { quoted: m }), done(jid, cmd);
  if ([".خمن_عمري", "خمن_عمري"].includes(cmd)) return await sock.sendMessage(jid, { text: `تخميني: ${18 + Math.floor(Math.random() * 12)} سنة.` }, { quoted: m }), done(jid, cmd);
  if ([".حظك", "حظك"].includes(cmd)) return await sock.sendMessage(jid, { text: `حظك اليوم: ${Math.floor(Math.random() * 101)}% 🍀` }, { quoted: m }), done(jid, cmd);
  if ([".حب", "حب"].includes(cmd)) return await sock.sendMessage(jid, { text: `نسبة الحب: ${Math.floor(Math.random() * 101)}% ❤️` }, { quoted: m }), done(jid, cmd);
  if ([".تعاف", "تعاف"].includes(cmd)) return await sock.sendMessage(jid, { text: "تعارفكم 7/20 وهتكملوا لحد ما تموتوا إن شاء الله." }, { quoted: m }), done(jid, cmd);
  if ([".لوح", "لوح"].includes(cmd)) return await sock.sendMessage(jid, { text: "🪵 لوح خشب معتمد." }, { quoted: m }), done(jid, cmd);
  if ([".جلسات", "جلسات"].includes(cmd)) return await sock.sendMessage(jid, { text: "الجلسات: " + (Array.from(activeSessions).join(", ") || cleanPhone || "-") }, { quoted: m }), done(jid, cmd);
  if ([".صوت", "صوت"].includes(cmd)) {
    if (fs.existsSync(AUDIO_LAUGH)) await sock.sendMessage(jid, { audio: fs.readFileSync(AUDIO_LAUGH), mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
    else await sock.sendMessage(jid, { text: "ههههههه 😂 (حط laugh.ogg لفويس حقيقي)" }, { quoted: m });
    return done(jid, cmd);
  }
  if ([".طلقي", "طلقي"].includes(cmd)) return marriageMap.delete(sender), await sock.sendMessage(jid, { text: "تم الطلاق 😂" }, { quoted: m }), done(jid, cmd);
  if ([".مراتي", "مراتي"].includes(cmd)) {
    const p = jidStr(marriageMap.get(sender));
    return await sock.sendMessage(jid, { text: p ? `شريكك: @${jidUser(p)}` : "لسه متجوزتش.", mentions: p ? [p] : [] }, { quoted: m }), done(jid, cmd);
  }
  if ([".اظهار_رقم", "اظهار_رقم"].includes(cmd)) return await sock.sendMessage(jid, { text: `الرقم: ${jidUser(target)}` }, { quoted: m }), done(jid, cmd);
  if ([".سحب_صوره", "سحب صورة", ".سحب صورة"].includes(cmd)) {
    for (const c of [target, sender, jid].filter(Boolean)) {
      try {
        const url = await sock.profilePictureUrl(c, "image");
        if (url) return await sock.sendMessage(jid, { image: { url }, caption: `صورة @${jidUser(target)}`, mentions: [target] }, { quoted: m }), done(jid, cmd);
      } catch {}
    }
    return await sock.sendMessage(jid, { text: "مش متاحة صورة بروفايل." }, { quoted: m }), done(jid, cmd);
  }
  if ([".عرض", "عرض"].includes(cmd)) {
    const imgs = data.images[jid] || [];
    const chosen = (quoted.stanzaId ? imgs.find((x) => x.id === quoted.stanzaId) : null) || imgs[0];
    if (chosen?.filePath && fs.existsSync(chosen.filePath)) return await sock.sendMessage(jid, { image: fs.readFileSync(chosen.filePath), caption: "عرض صورة" }, { quoted: m }), done(jid, cmd);
    return await sock.sendMessage(jid, { text: "اعمل ريبلاي على صورة أو ابعت صورة الأول." }, { quoted: m }), done(jid, cmd);
  }
  if ([".استرجاع_رسائل", "استرجاع الرسائل", "استرجاع"].includes(cmd)) {
    const list = data.messages[jid] || [];
    const del = list.filter((x) => x.deleted && x.id !== m.key.id);
    const pool = (del.length ? del : list.filter((x) => x.id !== m.key.id)).slice(0, 5);
    if (!pool.length) return await sock.sendMessage(jid, { text: "مفيش رسايل محفوظة." }, { quoted: m }), done(jid, cmd);
    const mentions = [...new Set(pool.map((x) => jidStr(x.sender)).filter(Boolean))];
    return await sock.sendMessage(jid, { text: pool.map((x, i) => `${i + 1}. ${x.deleted ? "[محذوفة]" : "[محفوظة]"} @${jidUser(x.sender)}: ${x.text}`).join("\n"), mentions }, { quoted: m }), done(jid, cmd);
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
  if (cmd.startsWith(".ترجمه")) {
    const qText = raw.replace(/^\.ترجمه\s*/i, "").trim();
    if (!qText) return await sock.sendMessage(jid, { text: "اكتب: .ترجمه <نص>" }, { quoted: m }), done(jid, cmd);
    return await sock.sendMessage(jid, { text: await askGroq(`ترجم النص ده للعربية أو الإنجليزية بدقة: ${qText}`) }, { quoted: m }), done(jid, cmd);
  }
  if (cmd.startsWith(".عكس")) return await sock.sendMessage(jid, { text: raw.slice(5).split("").reverse().join("") || "اكتب نص بعد .عكس" }, { quoted: m }), done(jid, cmd);
  if (cmd.startsWith(".اختار")) { const parts = raw.slice(6).split(/،|,| أو /).map((x) => x.trim()).filter(Boolean); return await sock.sendMessage(jid, { text: parts.length ? pick(parts) : "اكتب اختيارات مفصولة بـ ," }, { quoted: m }), done(jid, cmd); }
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
  if (cmd === ".شحن") return await sock.sendMessage(jid, { text: "تم شحن الحماس ⚡" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".تذكيرات") return await sock.sendMessage(jid, { text: "التذكيرات بتشتغل لحظيًا مع .زكرني." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".ملخص") return await sock.sendMessage(jid, { text: "ملخص الجروب: نشاط عادي وهادئ." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".قوانين") return await sock.sendMessage(jid, { text: "احترام المتواجدين ومنع السبام." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".معلومات_الجروب") return await sock.sendMessage(jid, { text: isGroup ? "ده جروب واتساب مفعّل عليه البوت." : "الأمر ده للجروبات." }, { quoted: m }), done(jid, cmd);
  if (cmd === ".نسخه") return await sock.sendMessage(jid, { text: "نسخة موحدة + ألعاب 1v1 وجماعية + حماية مطورين + yt-dlp" }, { quoted: m }), done(jid, cmd);
  if (cmd === ".سؤال_عشوائي") return await sock.sendMessage(jid, { text: "لو معاك تذكرة سفر لأي مكان دلوقتي هتروح فين؟" }, { quoted: m }), done(jid, cmd);
  if ([".مين_حبيبي", "مين_حبيبي"].includes(cmd)) {
    const meta = await sock.groupMetadata(jid);
    const list = (meta.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean);
    if (list.length) { const chosen = pick(list); marriageMap.set(sender, chosen); await sock.sendMessage(jid, { text: `هو ده @${jidUser(chosen)} ❤️`, mentions: [chosen] }, { quoted: m }); }
    return done(jid, cmd);
  }

  const looksLikeCommand =
    raw.startsWith(".") ||
    raw.startsWith("!") ||
    (raw.length <= 28 && !raw.includes(" ") && !/^[1-9]$/.test(raw));

  if (looksLikeCommand) {
    const { bestScore } = findSimilarCommands(raw, 4);
    const maxAllowedScore = raw.startsWith(".") || raw.startsWith("!") ? 7 : 3;
    if (bestScore <= maxAllowedScore) {
      await sendWrongCommandPrompt(sock, jid, m, sender, raw);
      return done(jid, "did_you_mean");
    }
  }

  return false;
}
