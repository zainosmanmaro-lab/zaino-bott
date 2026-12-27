import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { execFile } from "child_process";
import { promisify } from "util";
import zainoCrashHandler from "./zaino-crash.js";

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

const DEV_ONLY_DENY_MSG = "بس يحبيبي بطل لعب الاوامر دي للمطورين بس 😪";
const BRAND_CROWN_LINE = "𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻    👑";
const EXEC_SUB_LINE = "امرك      هيتنفـــذ    ⏳️";

const MAX_MSG_CACHE = 400;
const MAX_VIDEO_DURATION_SEC = 180;
const MSG_DEDUP_TTL_MS = 20_000;

const MIN_QUEUE_COUNT = 10;
const MAX_QUEUE_COUNT = 8000;
const MAX_TAYAR_COUNT = 8000;
const MAX_RAKHAMA100_COUNT = 8000;
const MIN_KARTESH_COUNT = 10;
const MAX_KARTESH_COUNT = 8000;
const CRASH_COUNTDOWN_SEC = 1;
const MAX_KARTESH_CHUNK_CHARS = 95000;
const KARTESH_STACK_MULTIPLIER = 2;

const DEFAULT_OWNERS = String(process.env.BOT_OWNERS || "")
  .split(",")
  .map((s) => s.replace(/\D/g, ""))
  .filter(Boolean);

const PROTECTED_DEV_PHONES = [
  "201096593329",
  "201282655010",
  "201037882276"
];

const BOT_SINGLE_REPLY = "عايز اي يعم متصدعنيش بقا";

const EXEC_EMOJIS = [
  "⏳️",
  "⌛️",
  "👑",
  "⚡"
];

const LUX_EMOJIS = [
  "👑",
  "⏳️",
  "⚡",
  "⌛️"
];

const LUX_HEADER = `${BRAND_CROWN_LINE}\n${EXEC_SUB_LINE}`;
const LUX_FOOTER = [
  "━━━━━━━━━━━━━━━━━━━━",
  `🔗 ${CHANNEL_URL}`,
  "📢 View Channel: اضغط على الرابط بالأعلى"
].join("\n");

const callSimulationAuditLog = [];

function recordCallSimulation(entry) {
  const rec = { ts: new Date().toISOString(), ...entry };
  callSimulationAuditLog.unshift(rec);
  if (callSimulationAuditLog.length > 200) callSimulationAuditLog.pop();
  return rec;
}

function buildStatusHeader(mode = "success") {
  if (mode === "fail") {
    return [
      LUX_HEADER,
      "━━━━━━━━━━━━━━━━━━━━",
      centerLuxLine("⚠️ تعذر تنفيذ الأمر"),
      "━━━━━━━━━━━━━━━━━━━━"
    ].join("\n");
  }
  return [
    LUX_HEADER,
    "━━━━━━━━━━━━━━━━━━━━"
  ].join("\n");
}

function buildSingleRecoveryMessage(labelArabic, bodyLines = []) {
  const body = Array.isArray(bodyLines) && bodyLines.length ? bodyLines.join("\n") : "• لا توجد عناصر إضافية";
  return [
    LUX_HEADER,
    "━━━━━━━━━━━━━━━━━━━━",
    centerLuxLine(`♻️ استرجاع ${labelArabic} ⚡`),
    "━━━━━━━━━━━━━━━━━━━━",
    body,
    LUX_FOOTER
  ].join("\n");
}

function centerLuxLine(line = "", width = 34) {
  const s = String(line || "").trim();
  if (!s) {
    return "";
  }
  if (/^[═━─]+$/.test(s)) {
    return s;
  }
  const pad = Math.max(0, Math.floor((width - s.length) / 2));
  return `${" ".repeat(Math.min(pad, 10))}${s}`;
}

function decorateLuxuryText(raw = "", mode = "success") {
  const text = String(raw || "").trim();
  if (!text) {
    return text;
  }
  if (
    text.includes(BRAND_CROWN_LINE) &&
    text.includes(EXEC_SUB_LINE) &&
    text.includes(CHANNEL_URL)
  ) {
    return text;
  }

  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

  const formatted = lines.map((line, i) => {
    if (/^[═━─]+$/.test(line)) {
      return line;
    }
    const em = LUX_EMOJIS[i % LUX_EMOJIS.length];
    if (/^\d+-\s*/.test(line)) {
      return centerLuxLine(line);
    }
    if (/^(•|-|\*)\s*/.test(line)) {
      return centerLuxLine(`${em} ${line.replace(/^(•|-|\*)\s*/, "")}`);
    }
    return centerLuxLine(line);
  });

  return [
    buildStatusHeader(mode),
    formatted.join("\n"),
    LUX_FOOTER
  ].join("\n");
}

async function sendLuxMessage(sock, jid, content, options = undefined, mode = "success") {
  if (content && typeof content === "object" && typeof content.text === "string") {
    content = {
      ...content,
      text: decorateLuxuryText(content.text, mode)
    };
  }
  return sock.sendMessage(jid, content, options);
}

async function sendFailMessage(sock, jid, m, reason = "سبب غير محدد") {
  const text = [
    `⚠️ السبب: ${reason}`,
    "💡 الحل المقترح: راجع المدخلات أو الصلاحيات ثم أعد المحاولة."
  ].join("\n");
  return sendLuxMessage(
    sock,
    jid,
    { text },
    m ? { quoted: m } : undefined,
    "fail"
  );
}

async function denyNonDeveloper(sock, jid, m, cmdTag) {
  await sendLuxMessage(
    sock,
    jid,
    { text: DEV_ONLY_DENY_MSG },
    m ? { quoted: m } : undefined,
    "fail"
  );
  return done(jid, `${cmdTag}_denied`);
}

const CRASH_INJECT_HEADER = LUX_HEADER;

const TAYAR_BODY = [
  "𝒁𝑨𝑰𝑵𝑶      ALMAGAL",
  "هتطير بسببي",
  "AlMAGAL",
  "1".repeat(420),
  "عمك حضر"
].join("\n");

const CRASH_INTRO = [
  CRASH_INJECT_HEADER,
  "━━━━━━━━━━━━━━━━━━━━",
  "⚡ SYSTEM OVERRIDE // CRITICAL ALERT",
  "🛡️ 100% — LOCKDOWN ACTIVE"
].join("\n");

const KARTESH_INTRO = [
  CRASH_INJECT_HEADER,
  "━━━━━━━━━━━━━━━━━━━━",
  "⚡ TERMINAL LOCKDOWN",
  "🔓 [01] كسر التشفير جارٍ"
].join("\n");

const CRASH_DESTROY_INTRO = [
  CRASH_INJECT_HEADER,
  "━━━━━━━━━━━━━━━━━━━━",
  "🚨 FATAL OVERRIDE",
  "⚡ [100] الموجة نازلة فوراً"
].join("\n");

const CRASH_BODY = [
  "৯৯৯৯৯৯৯৯৯ ♚㜸ཽཽࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜸ཽཽཽ♚ ৫৫৫৫৫৫৫৫৫ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ೩೩೩೩೩೩೩೩೩ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ",
  "persahabatan team " + "@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832 ".repeat(35).trim(),
  "*~@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832~**৯৯৯৯৯৯৯৯৯ ♚㜸ཽཽࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ㜸ཽཽཽ♚ ৫৫৫৫৫৫৫৫৫ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ೩೩೩೩೩೩೩೩೩ 㜺ࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣩࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧࣧ*",
  "persahabatan team " + "@6281391641164@6281393618924@6282139836984@6285748092433@6289612664582@6285770714832 ".repeat(5).trim()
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

const MENU_SECTIONS = [
  {
    title: "النظام والتحكم",
    commands: [
      ".اوامر",
      ".امر",
      ".شرح",
      ".وقف",
      ".بوت نام",
      ".بوت اصحي",
      ".بوت خاص",
  ".مود خاص",
  ".مود عام",
  ".خاصص",
  ".عامم",
  ".تحذير",
  ".تحذيرات",
  ".فك تحذير",
  ".منع كلمه",
  ".منع كلمة",
  ".السماح بكلمه",
  ".السماح بكلمة",
      ".مود خاص",
      ".مود عام",
      ".خاصص",
      ".عامم",
      ".ايقاف تصحيح",
      ".تشغيل تصحيح",
      ".فحص_مكتبات",
      ".نسخه",
      ".حاله_السيرفر",
      ".المطور",
      ".جلسات",
      "ping",
      "معلومات",
      ".وقت",
      ".تاريخ"
    ]
  },
  {
    title: "الكراش والهجوم والمحاكاة",
    commands: [
      ".كراش تدمير",
      ".كراش",
      ".كراتش",
      ".كرتش",
      ".كراشش",
      ".كراش-الجروب",
      ".حاله_كرتش",
      ".طير",
      ".رخامهه",
      ".رخامه",
      ".رشق",
      ".رشقق",
      ".سبام مكالمات"
    ]
  },
  {
    title: "إدارة الجروب",
    commands: [
      "منشن",
      ".برا",
      ".طرد",
      ".كتم",
      ".فك كتم",
      ".تحذير",
      ".تحذيرات",
      ".فك تحذير",
      ".منع كلمه",
      ".السماح بكلمه",
      ".الكلمات الممنوعه",
      ".الغاء_كتم",
      ".سماح_سبام",
      ".مضاد_سبام",
      ".رول",
      ".خفض",
      ".قفل_الجروب",
      ".فتح_الجروب",
      ".ترحيب",
      ".وداع",
      ".زرف",
      ".نسخ الجروب",
      ".لصق الجروب",
      ".معلومات_الجروب",
      ".قوانين"
    ]
  },
  {
    title: "الوسائط والاسترجاع",
    commands: [
      ".قول",
      ".فك",
      ".عرض",
      ".عرضض",
      ".عرضض_قوي",
      ".استرجاع_رسائل",
      ".استرجاع_صوره",
      ".استرجاع فيديو",
      ".سحب_صوره",
      ".ستيكر",
      ".ستيكر صوتي",
      ".ازاله خلفيه",
      ".ايديت",
      ".شيل",
      ".mp3",
      ".رابط"
    ]
  },
  {
    title: "الذكاء والبحث والتذكير",
    commands: [
      ".ai",
      ".بحث",
      ".سكربت",
      ".ترجمه",
      ".عكس",
      ".اختار",
      ".زكرني",
      ".تذكيرات",
      ".ملخص"
    ]
  },
  {
    title: "الاقتصاد والتحديات",
    commands: [
      ".بروفايلي",
      ".نظام",
      ".مكافاه",
      ".بنك",
      ".تحويل",
      ".توب",
      ".درع",
      ".سرقه",
      ".غاره",
      ".مبارزه",
      ".قبول",
      ".رفض",
      ".ضرب",
      ".مراوغه",
      ".روليت_روسي",
      ".رهان_نرد",
      ".تصويت",
      ".مافيا",
      ".ممنوع",
      ".فيلم",
      ".مين_قالها",
      "xo",
      ".نرد",
      ".عمله"
    ]
  },
  {
    title: "الترفيه والردود",
    commands: [
      ".نكته",
      ".انصحني",
      ".ديني",
      ".رعب",
      ".لو_خيروك",
      ".لعبه_اسئله",
      ".فضيحه",
      ".تحقيق",
      ".تنبؤ",
      ".خمن_عمري",
      ".حظك",
      ".حب",
      ".تعاف",
      ".لوح",
      ".صوت",
      ".اظهار_رقم",
      ".نسبه_غباء",
      ".نسبه_ذكاء",
      ".نسبه_هبد",
      ".فزوره",
      ".لغز",
      ".دعاء",
      ".اذكار",
      ".حقيقه",
      ".صراحه",
      ".تحدي",
      ".مقارنه",
      ".مزاج",
      ".طاقه",
      ".بطاريه",
      ".شحن",
      ".سؤال_عشوائي",
      ".مين_حبيبي",
      ".مراتي",
      ".طلقي",
      ".نور_عيوني",
      ".زين_بيحب_رينو",
      ".بحبك_اوي_يرنودتي",
      ".بحبك",
      ".مش_بحبك",
      ".زهقان",
      ".مجال",
      ".زينو",
      ".عمك",
      ".استفسار",
      ".بوت"
    ]
  }
];

const COMMAND_GUIDES = [
  { cmd: ".قول [وضع/سرعة/نبرة] <نص>", desc: "Pro Max: فويس أو ملف صوتي + فلاتر (سريع، بطيء، عميق، حاد، صدى، راديو، روبوت، مضحك، مؤثر، ملف)." },
  { cmd: ".فك كتم", desc: "فك الكتم عن عضو (منشن/ريبلاي/رقم) أو عن الكل." },
  { cmd: ".سماح_سبام / .مضاد_سبام", desc: "التحكم في السبام وإيقاف الكتم العشوائي في الجروب." },
  { cmd: ".ايديت [كابشن]", desc: "تحسين الفيديو + مؤثرات قوية + كابشن." },
  { cmd: ".امر / .اوامر", desc: "عرض قائمة الأوامر مقسمة بالأقسام بالطول." },
  { cmd: ".شرح", desc: "عرض شرح مفصل وسريع لأهم أوامر البوت." },
  { cmd: ".جلسات", desc: "للمطورين فقط: عرض الجلسات النشطة بأمان." },
  { cmd: ".فك", desc: "للمطورين فقط: فك صورة View Once برسالة واحدة." },
  { cmd: ".عرض", desc: "للمطورين فقط: عرض آخر صورة محفوظة برسالة واحدة." },
  { cmd: ".عرضض / .عرضض_قوي", desc: "للمطورين فقط: عرض مجمع سريع (صورة + فيديو + رسائل) برسالة واحدة." },
  { cmd: ".استرجاع_رسائل", desc: "للمطورين فقط: استرجاع آخر الرسائل المحذوفة برسالة واحدة." },
  { cmd: ".استرجاع_صوره", desc: "للمطورين فقط: استرجاع صورة من الكاش برسالة واحدة." },
  { cmd: ".استرجاع فيديو", desc: "للمطورين فقط: استرجاع فيديو من الكاش برسالة واحدة." },
  { cmd: ".سبام مكالمات", desc: "محاكاة Dry-Run لـ رنة واحدة افتراضية (منشن/ريبلاي/رقم بكود الدولة) بدون اتصال حقيقي." },
  { cmd: ".وقف", desc: "إيقاف أي طابور إرسال نشط فوراً في الشات." },
  { cmd: ".ai / .بحث / .سكربت", desc: "أدوات ذكاء اصطناعي وبحث وتوليد أكواد سريعة." },
  { cmd: ".ستيكر / .ازاله خلفيه / .ايديت / .شيل", desc: "أدوات معالجة الصور والفيديو عبر FFmpeg." }
];

const COMMAND_EMOJI_MAP = {
  ".اوامر": "📜",
  ".امر": "📋",
  ".شرح": "📖",
  ".وقف": "🛑",
  ".ايقاف تصحيح": "🔕",
  ".تشغيل تصحيح": "🔔",
  ".كراش تدمير": "💥",
  ".كراش": "⚡",
  ".كراتش": "🧨",
  ".كرتش": "🧨",
  ".كراشش": "🚀",
  ".كراش-الجروب": "🚀",
  ".حاله_كرتش": "📊",
  ".حالة_كرتش": "📊",
  ".سبام مكالمات": "🧪",
  ".فحص_مكتبات": "🧰",
  ".بوت نام": "😴",
  ".بوت اصحي": "⏰",
  ".بوت خاص": "🔒",
  ".مود خاص": "👤",
  ".مود عام": "🌐",
  ".خاصص": "🔐",
  ".عامم": "🔓",
  ".تحذير": "⚠️",
  ".تحذيرات": "⚠️",
  ".فك تحذير": "✅",
  ".منع كلمه": "🚫",
  ".السماح بكلمه": "✅",
  ".الكلمات الممنوعه": "📋",
  ".طير": "🚀",
  ".رخامهه": "🔥",
  ".رخامه": "😈",
  ".رشق": "✨",
  ".رشقق": "🔋",
  "منشن": "📣",
  ".برا": "👢",
  ".طرد": "👢",
  ".كتم": "🔇",
  ".فك كتم": "🔊",
  ".الغاء_كتم": "🔊",
  ".سماح_سبام": "🔓",
  ".مضاد_سبام": "🛡️",
  ".رول": "👑",
  ".خفض": "📉",
  ".قفل_الجروب": "🔐",
  ".فتح_الجروب": "🔓",
  ".ترحيب": "👋",
  ".وداع": "🚪",
  ".زرف": "🧹",
  ".نسخ الجروب": "📥",
  ".لصق الجروب": "📤",
  ".قول": "🎙️",
  ".ستيكر": "🖼️",
  ".ستيكر صوتي": "🎵",
  ".ازاله خلفيه": "✂️",
  ".ايديت": "🎬",
  ".mp3": "🎧",
  ".رابط": "🔗",
  ".شيل": "🧽",
  ".سحب_صوره": "🪪",
  ".عرض": "👁️",
  ".عرضض": "🚀",
  ".عرضض_قوي": "🚀",
  ".فك": "🔓",
  ".استرجاع_رسائل": "💬",
  ".استرجاع_صوره": "🖼️",
  ".استرجاع فيديو": "🎥",
  ".ai": "🤖",
  ".بحث": "🔎",
  ".سكربت": "💻",
  ".زكرني": "⏰",
  ".ترجمه": "🌐",
  ".عكس": "🔁",
  ".اختار": "🎯",
  "ping": "🏓",
  "معلومات": "ℹ️",
  ".جلسات": "📱",
  ".وقت": "🕒",
  ".تاريخ": "📅",
  ".حاله_السيرفر": "🖥️",
  ".المطور": "👑",
  ".تذكيرات": "🔔",
  ".ملخص": "📝",
  ".قوانين": "⚖️",
  ".معلومات_الجروب": "👥",
  ".نسخه": "🏷️",
  ".بروفايلي": "👤",
  ".نظام": "⚙️",
  ".مكافاه": "🎁",
  ".بنك": "🏦",
  ".تحويل": "💸",
  ".توب": "🏆",
  ".درع": "🛡️",
  ".سرقه": "🕵️",
  "xo": "❌",
  ".نرد": "🎲",
  ".عمله": "🪙",
  ".نكته": "😂",
  ".انصحني": "💡",
  ".ديني": "🕌",
  ".رعب": "👻",
  ".لو_خيروك": "🤔",
  ".لعبه_اسئله": "❓",
  ".فضيحه": "🫣",
  ".تحقيق": "🕵️‍♂️",
  ".تنبؤ": "🔮",
  ".خمن_عمري": "🎂",
  ".حظك": "🍀",
  ".حب": "❤️",
  ".تعاف": "💪",
  ".لوح": "🪵",
  ".صوت": "🎙️",
  ".اظهار_رقم": "📞",
  ".نسبه_غباء": "🤪",
  ".نسبه_ذكاء": "🧠",
  ".نسبه_هبد": "🗣️",
  ".فزوره": "🧩",
  ".لغز": "🗝️",
  ".دعاء": "🤲",
  ".اذكار": "📿",
  ".حقيقه": "✅",
  ".صراحه": "🪞",
  ".تحدي": "⚔️",
  ".مقارنه": "⚖️",
  ".مزاج": "😌",
  ".طاقه": "🔋",
  ".بطاريه": "🔌",
  ".شحن": "⚡",
  ".سؤال_عشوائي": "🎲",
  ".مين_حبيبي": "💘",
  ".مراتي": "💍",
  ".طلقي": "💔",
  ".ممنوع": "🚫",
  ".فيلم": "🎞️",
  ".مين_قالها": "🎭",
  ".مافيا": "🕶️",
  ".تصويت": "🗳️",
  ".غاره": "🏴‍☠️",
  ".مبارزه": "🤺",
  ".قبول": "🤝",
  ".رفض": "🙅",
  ".ضرب": "🥊",
  ".مراوغه": "🌀",
  ".روليت_روسي": "🎯",
  ".رهان_نرد": "🎲",
  ".نور_عيوني": "✨",
  ".زين_بيحب_رينو": "👑",
  ".بحبك_اوي_يرنودتي": "💖",
  ".بحبك": "❤️",
  ".مش_بحبك": "🙃",
  ".زهقان": "🥱",
  ".مجال": "🔥",
  ".زينو": "👑",
  ".عمك": "🛡️",
  ".استفسار": "💬",
  ".بوت": "🤖"
};

const KNOWN_COMMANDS = Object.keys(COMMAND_EMOJI_MAP);

const PREFIX_COMMANDS = [
  ".قول",
  ".فك كتم",
  ".سماح_سبام",
  ".مضاد_سبام",
  ".كراش تدمير",
  ".كراش",
  ".كراتش",
  ".كرتش",
  ".كراشش",
  ".كراش-الجروب",
  ".سبام مكالمات",
  ".سبام_مكالمات",
  ".طير",
  ".رخامهه",
  ".رخامه",
  ".شيل",
  ".mp3",
  ".رابط",
  ".بحث",
  ".سكربت",
  ".زكرني",
  ".ai",
  ".ترجمه",
  ".عكس",
  ".اختار",
  ".تحويل",
  ".غاره",
  ".مبارزه",
  ".مبارزة",
  ".روليت_روسي",
  ".رهان_نرد",
  ".تصويت",
  ".بوت خاص"
];

const processedMsgIds = new Map();
const groupLeaderLocks = new Map();
const pendingCmds = new Map();
const chatQueues = new Map();
const stopFlags = new Map();
const activeJobs = new Map();
const chatWatchers = new WeakSet();
const inquiryWaiting = new Map();
const marriageMap = new Map();
const xoGames = new Map();
const activeSessions = new Set();
const mafiaGames = new Map();
const forbiddenGames = new Map();
const movieGames = new Map();
const duels = new Map();
const mediaBufferCache = new Map();
const mediaIdCache = new Map();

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

const ADVICE = [
  "متديش حد أكبر من حجمه، وركّز على شغلك ونفسك وقوّي نفسك.",
  "الهدوء وقت الغضب بيوفّر عليك كلام هتندم عليه بعدين، خليك دايماً تقيل."
];

const RELIGIOUS = [
  "صلّ على النبي ﷺ",
  "سبحان الله وبحمده، سبحان الله العظيم."
];

const HORROR = [
  "قفل النور ونام، بس سمع صوت نفسه بيتنفس من تحت السرير للمرة التانية."
];

const WOULD_YOU_RATHER = [
  "لو خيروك: تعيش من غير نت شهر ولا من غير موبايل أسبوع؟"
];

const TRUTH_QUESTIONS = [
  "إيه أكتر حاجة كذبت فيها الأسبوع ده؟"
];

const SCANDALS = [
  "بيقولوا أول ما بيصحى بينسى هو فين لمدة 5 دقايق."
];

function execBanner(cmdName, desc) {
  const em = pick(EXEC_EMOJIS);
  return [
    buildStatusHeader("success"),
    centerLuxLine(`${em} الأمر: *${cmdName}*`),
    centerLuxLine(`الشرح: ${desc}`),
    LUX_FOOTER
  ].join("\n");
}

const GROUP_LOCK_DIR = path.join(__dirname, ".group_locks");

function ensureLockDir() {
  try {
    if (!fs.existsSync(GROUP_LOCK_DIR)) {
      fs.mkdirSync(GROUP_LOCK_DIR, { recursive: true });
    }
  } catch {}
}

function acquireGroupLeaderLock(jid, msgId, cleanPhone = "") {
  if (!jid || !jid.endsWith("@g.us")) {
    return true;
  }
  const now = Date.now();
  const safeId = String(msgId || `anon_${now}`).replace(/[^a-zA-Z0-9_-]/g, "_");
  const key = `${jid}:${safeId}`;
  if (groupLeaderLocks.size > 400) {
    for (const [k, exp] of groupLeaderLocks.entries()) {
      if (exp <= now) {
        groupLeaderLocks.delete(k);
      }
    }
  }
  if (groupLeaderLocks.has(key)) {
    return false;
  }
  groupLeaderLocks.set(key, now + 15000);
  // Shared filesystem lock so multiple sessions/accounts on the same server only reply ONCE
  try {
    ensureLockDir();
    const safeJid = String(jid).replace(/[^a-zA-Z0-9_-]/g, "_");
    const lockFile = path.join(GROUP_LOCK_DIR, `${safeJid}__${safeId}.lock`);
    const fd = fs.openSync(lockFile, "wx");
    fs.writeSync(fd, `${cleanPhone || "bot"}:${now}`);
    fs.closeSync(fd);
    setTimeout(() => {
      try { fs.unlinkSync(lockFile); } catch {}
    }, 20000);
  } catch (err) {
    if (err?.code === "EEXIST") {
      return false;
    }
  }
  return true;
}

function isDuplicateMessage(m, jid) {
  const id = m?.key?.id;
  if (!id) {
    return false;
  }
  const key = `${jidStr(jid)}:${id}`;
  const now = Date.now();
  if (processedMsgIds.size > 800) {
    for (const [k, exp] of processedMsgIds.entries()) {
      if (exp <= now) {
        processedMsgIds.delete(k);
      }
    }
  }
  if (processedMsgIds.has(key)) {
    return true;
  }
  processedMsgIds.set(key, now + MSG_DEDUP_TTL_MS);
  return false;
}

function cacheMediaBuffer(filePath, buf, msgId = "") {
  if (!buf?.length) {
    return;
  }
  if (filePath) {
    if (mediaBufferCache.size > 240) {
      const oldest = mediaBufferCache.keys().next().value;
      mediaBufferCache.delete(oldest);
    }
    mediaBufferCache.set(filePath, buf);
    const baseName = path.basename(filePath);
    if (baseName) {
      mediaBufferCache.set(path.join(CACHE_DIR, baseName), buf);
    }
  }
  if (msgId) {
    if (mediaIdCache.size > 240) {
      const oldestId = mediaIdCache.keys().next().value;
      mediaIdCache.delete(oldestId);
    }
    mediaIdCache.set(msgId, buf);
  }
}

function readCachedMediaBuffer(itemOrPath) {
  const filePath = typeof itemOrPath === "string" ? itemOrPath : itemOrPath?.filePath;
  const msgId = typeof itemOrPath === "object" ? itemOrPath?.id : "";
  if (msgId && mediaIdCache.has(msgId)) {
    return mediaIdCache.get(msgId);
  }
  if (filePath && mediaBufferCache.has(filePath)) {
    return mediaBufferCache.get(filePath);
  }
  const candidates = [];
  if (filePath) {
    candidates.push(filePath);
    const baseName = path.basename(filePath);
    if (baseName) {
      candidates.push(path.join(CACHE_DIR, baseName));
    }
  }
  if (msgId) {
    candidates.push(path.join(CACHE_DIR, `${msgId}.mp4`));
    candidates.push(path.join(CACHE_DIR, `${msgId}.jpg`));
    candidates.push(path.join(CACHE_DIR, `${msgId}.jpeg`));
    candidates.push(path.join(CACHE_DIR, `${msgId}.webp`));
  }
  for (const cand of candidates) {
    try {
      if (cand && fs.existsSync(cand)) {
        const buf = fs.readFileSync(cand);
        if (buf?.length) {
          cacheMediaBuffer(cand, buf, msgId);
          return buf;
        }
      }
    } catch {}
  }
  return null;
}

function findDiskMediaByExt(exts = [".mp4", ".jpg", ".jpeg"]) {
  try {
    ensureDirs();
    const files = fs
      .readdirSync(CACHE_DIR)
      .filter((f) => exts.some((ext) => f.toLowerCase().endsWith(ext)))
      .map((f) => {
        const fp = path.join(CACHE_DIR, f);
        const st = fs.statSync(fp);
        return { fp, mtimeMs: st.mtimeMs, size: st.size };
      })
      .filter((x) => x.size > 0)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    return files[0] || null;
  } catch {
    return null;
  }
}

function deepFindMedia(obj, kind = "image", depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 8) {
    return null;
  }
  if (kind === "image" && obj.imageMessage && typeof obj.imageMessage === "object") {
    return obj.imageMessage;
  }
  if (kind === "video" && obj.videoMessage && typeof obj.videoMessage === "object") {
    return obj.videoMessage;
  }
  const wrapperKeys = [
    "message",
    "ephemeralMessage",
    "viewOnceMessage",
    "viewOnceMessageV2",
    "viewOnceMessageV2Extension",
    "documentWithCaptionMessage",
    "editedMessage"
  ];
  for (const k of wrapperKeys) {
    if (obj[k] && typeof obj[k] === "object") {
      const hit = deepFindMedia(obj[k], kind, depth + 1);
      if (hit) {
        return hit;
      }
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object") {
      const hit = deepFindMedia(val, kind, depth + 1);
      if (hit) {
        return hit;
      }
    }
  }
  return null;
}

function collectContextInfos(msgObj, out = [], depth = 0) {
  if (!msgObj || typeof msgObj !== "object" || depth > 8) {
    return out;
  }
  if (msgObj.contextInfo && typeof msgObj.contextInfo === "object") {
    out.push(msgObj.contextInfo);
  }
  for (const val of Object.values(msgObj)) {
    if (val && typeof val === "object") {
      collectContextInfos(val, out, depth + 1);
    }
  }
  return out;
}

function hasDownloadableMedia(msg) {
  if (!msg || typeof msg !== "object") return false;
  return Boolean(msg.mediaKey && (msg.directPath || msg.url || msg.staticUrl));
}

function normalizeImageMessage(imgMsg) {
  if (!imgMsg || typeof imgMsg !== "object") return null;
  const cleaned = { ...imgMsg };
  if (cleaned.viewOnce) cleaned.viewOnce = false;
  if (!cleaned.mimetype) cleaned.mimetype = "image/jpeg";
  return cleaned;
}

function extractViewOnceImageTargets(m) {
  const rawMsg = m?.message || {};
  const unwrapped = unwrapMessage(rawMsg);
  const ctxList = [
    ...collectContextInfos(rawMsg),
    ...collectContextInfos(unwrapped)
  ];

  const targets = [];
  const seen = new Set();

  for (const ctx of ctxList) {
    const qRaw = ctx?.quotedMessage;
    const stanzaId = ctx?.stanzaId || null;
    if (!qRaw && !stanzaId) continue;

    const qUnwrapped = qRaw ? unwrapMessage(qRaw) : {};
    const qImg = qUnwrapped?.imageMessage || deepFindMedia(qRaw, "image") || null;
    const key = `${stanzaId || ""}:${qImg?.directPath || qImg?.url || ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({
        imageMessage: qImg,
        stanzaId,
        sender: jidStr(ctx?.participant) || null,
        isQuoted: true
      });
    }
  }

  const directImg = unwrapped?.imageMessage || deepFindMedia(rawMsg, "image");
  const isDirectViewOnce = Boolean(
    directImg &&
      (
        directImg.viewOnce ||
        rawMsg.viewOnceMessage ||
        rawMsg.viewOnceMessageV2 ||
        rawMsg.viewOnceMessageV2Extension ||
        unwrapped?.viewOnceMessage ||
        unwrapped?.viewOnceMessageV2
      )
  );

  if (isDirectViewOnce) {
    const stanzaId = m?.key?.id || null;
    const key = `${stanzaId || ""}:${directImg.directPath || directImg.url || ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({
        imageMessage: directImg,
        stanzaId,
        sender: jidStr(m?.key?.participant) || jidStr(m?.key?.remoteJid) || null,
        isQuoted: false
      });
    }
  }

  return targets;
}

async function tryLoadQuotedFromStore(sock, jid, stanzaId, participant) {
  if (!stanzaId) return null;
  try {
    if (typeof sock?.loadMessage === "function") {
      const loaded = await sock.loadMessage(jid, stanzaId).catch(() => null);
      const unwrapped = loaded?.message ? unwrapMessage(loaded.message) : null;
      const img = unwrapped?.imageMessage || deepFindMedia(loaded?.message, "image");
      if (img) return img;
    }
  } catch {}
  try {
    const storeMsgs = sock?.store?.messages?.[jid];
    if (storeMsgs) {
      const found =
        (typeof storeMsgs.get === "function" ? storeMsgs.get(stanzaId) : storeMsgs[stanzaId]) ||
        (Array.isArray(storeMsgs?.array) ? storeMsgs.array.find((x) => x?.key?.id === stanzaId) : null);
      const unwrapped = found?.message ? unwrapMessage(found.message) : null;
      const img = unwrapped?.imageMessage || deepFindMedia(found?.message, "image");
      if (img) return img;
    }
  } catch {}
  return null;
}

async function unlockViewOnceImageUltra(sock, jid, m, data, quoted) {
  const targets = extractViewOnceImageTargets(m);
  const stanzaId = targets[0]?.stanzaId || quoted?.stanzaId || null;
  const participant = targets[0]?.sender || quoted?.participant || null;
  const chatImgs = (data.images && data.images[jid]) || [];
  let lastErr = "";

  // 1) فك مباشر للهدف المحدد (مع محاولة استكمالها من store/loadMessage)
  const candidateImages = [];
  for (const t of targets) {
    if (t.imageMessage) candidateImages.push({ img: t.imageMessage, t });
  }
  if (quoted?.image && !candidateImages.some((x) => x.img === quoted.image)) {
    candidateImages.push({ img: quoted.image, t: { stanzaId, sender: participant, isQuoted: true } });
  }
  const storeImg = await tryLoadQuotedFromStore(sock, jid, stanzaId, participant);
  if (storeImg) {
    candidateImages.unshift({ img: storeImg, t: { stanzaId, sender: participant, isQuoted: true } });
  }

  for (const entry of candidateImages) {
    const normalizedImg = normalizeImageMessage(entry.img);
    if (!normalizedImg) continue;
    if (!hasDownloadableMedia(normalizedImg)) {
      lastErr = "الرسالة المردود عليها لا تحتوي على بيانات تحميل كاملة";
      continue;
    }
    try {
      const buf = await downloadMediaBuffer(normalizedImg, "image");
      if (buf?.length) {
        ensureDirs();
        const id = entry.t?.stanzaId || stanzaId || `vo_${Date.now()}`;
        const fp = path.join(CACHE_DIR, `${id}.jpg`);
        cacheMediaBuffer(fp, buf, id);
        await fs.promises.writeFile(fp, buf).catch(() => {});

        data.images = data.images || {};
        const list = data.images[jid] || [];
        if (!list.some((x) => x.id === id)) {
          list.unshift({ id, sender: entry.t?.sender || participant || jid, filePath: fp, isViewOnce: true, ts: Date.now() });
          data.images[jid] = list.slice(0, 120);
          saveData(data);
        }

        await sock.sendMessage(
          jid,
          {
            image: buf,
            mimetype: normalizedImg.mimetype,
            caption: buildSingleRecoveryMessage("الصورة (فك لحظي)", [
              "• المصدر: فك مباشر View Once",
              ...(normalizedImg?.caption ? [`• الوصف: ${normalizedImg.caption}`] : [])
            ])
          },
          { quoted: m }
        );
        return { ok: true };
      }
    } catch (err) {
      lastErr = err?.message || "فشل تحميل الوسائط";
    }
  }

  // 2) استرجاع من كاش نفس الشات (بنفس stanzaId أولاً، ثم أحدث صورة View Once أو من نفس المرسل في نفس الشات)
  const globalVo = (data.images && data.images["_global_vo"]) || [];
  const exactCached =
    (stanzaId ? chatImgs.find((x) => x?.id === stanzaId) : null) ||
    (stanzaId ? globalVo.find((x) => x?.id === stanzaId) : null);
  const senderVoCached = participant
    ? (chatImgs.find((x) => x?.sender === participant && x?.isViewOnce && readCachedMediaBuffer(x)) ||
       globalVo.find((x) => x?.sender === participant && x?.isViewOnce && readCachedMediaBuffer(x)))
    : null;
  const latestVoCached =
    chatImgs.find((x) => x?.isViewOnce && readCachedMediaBuffer(x)) ||
    chatImgs.find((x) => readCachedMediaBuffer(x)) ||
    globalVo.find((x) => x?.isViewOnce && readCachedMediaBuffer(x));
  const chosenCached = exactCached || senderVoCached || latestVoCached;
  const cachedBuf = chosenCached ? readCachedMediaBuffer(chosenCached) : null;

  if (cachedBuf?.length) {
    await sock.sendMessage(
      jid,
      {
        image: cachedBuf,
        mimetype: "image/jpeg",
        caption: buildSingleRecoveryMessage("الصورة (كاش لحظي)", [
          "• المصدر: محفوظة لحظة وصولها في نفس الشات"
        ])
      },
      { quoted: m }
    );
    return { ok: true };
  }

  return {
    ok: false,
    reason: lastErr || "اعمل ريبلاي على صورة View Once وصلت أثناء تشغيل البوت"
  };
}
let cachedCrashPayload = null;
let cachedCrashMtime = 0;

function readCrashPayloadCached() {
  try {
    if (!fs.existsSync(CRASH_PAYLOAD_PATH)) {
      return "";
    }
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
    .replace(/zinks\s*bot/gi, BRAND_CROWN_LINE)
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
      if (content) {
        items.push(content);
      }
    }

    if (!items.length && fs.existsSync(KARTESH_PAYLOAD_PATH)) {
      const fallback = sanitizeKarteshText(
        fs.readFileSync(KARTESH_PAYLOAD_PATH, "utf8")
      );
      if (fallback) {
        items.push(fallback);
      }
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

  return [
    CRASH_INJECT_HEADER,
    "━━━━━━━━━━━━━━━━━━━━",
    "⏳ ERR_SESSION_LOST // 0x80070005 // MEMORY DUMP",
    "",
    core,
    "",
    "انتهى الاتصال"
  ].join("\n");
}

function clampQueueCount(val, min = MIN_QUEUE_COUNT, max = MAX_QUEUE_COUNT) {
  const n = Number(val);
  if (!Number.isFinite(n)) {
    return null;
  }
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function jidStr(v) {
  if (!v) {
    return "";
  }
  if (typeof v === "string") {
    return v;
  }
  return v.id || v.jid || v.lid || "";
}

function jidUser(v) {
  const s = jidStr(v);
  return s.split("@")[0].split(":")[0];
}

function normalizePhoneEG(v = "") {
  const digits = String(jidUser(v) || v || "").replace(/\D/g, "");
  if (!digits) {
    return "";
  }
  if (digits.startsWith("01") && digits.length === 11) {
    return `2${digits}`;
  }
  return digits;
}

function extractParticipantPhones(participant) {
  if (!participant || typeof participant !== "object") {
    return [];
  }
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
      for (const ph of extractParticipantPhones(found)) {
        phones.add(ph);
      }
    }
  }

  const owners = new Set([
    ...PROTECTED_DEV_PHONES.map(normalizePhoneEG),
    ...DEFAULT_OWNERS.map(normalizePhoneEG)
  ]);

  for (const ph of phones) {
    if (ph && owners.has(ph)) {
      return true;
    }
  }

  const botNorm = normalizePhoneEG(cleanPhone);
  return Boolean(botNorm && phones.has(botNorm));
}

async function guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, actionLabel = "guard", cachedMeta = null) {
  const meta = cachedMeta || (isGroup ? await sock.groupMetadata(jid).catch(() => null) : null);
  const candidates = [
    jid,
    quoted?.participant,
    ...(quoted?.mentionedJid || []),
    m?.key?.remoteJid,
    m?.key?.participant
  ].filter(Boolean);

  if (!candidates.some((c) => isProtectedDeveloper(c, cleanPhone, meta))) {
    return false;
  }

  await sendFailMessage(sock, jid, m, "أرقام وشاتات المطورين خط أحمر");
  done(jid, `dev_guard_${actionLabel}`);
  return true;
}

function isSelfUser(m, v, cleanPhone = "") {
  const targetNorm = normalizePhoneEG(v);
  const botNorm = normalizePhoneEG(cleanPhone);
  if (targetNorm && botNorm && targetNorm === botNorm) {
    return true;
  }
  if (m?.key?.fromMe) {
    const senderNorm = normalizePhoneEG(m?.key?.participant || m?.key?.remoteJid);
    if (!targetNorm || (senderNorm && targetNorm === senderNorm)) {
      return true;
    }
  }
  return false;
}

function isInstallerOwner(m, sender, cleanPhone) {
  if (m?.key?.fromMe) {
    return true;
  }
  const senderNum = normalizePhoneEG(sender);
  const botNum = normalizePhoneEG(cleanPhone);
  if (senderNum && botNum && senderNum === botNum) {
    return true;
  }
  const allowed = [
    ...DEFAULT_OWNERS.map(normalizePhoneEG),
    ...PROTECTED_DEV_PHONES.map(normalizePhoneEG)
  ];
  return Boolean(senderNum && allowed.includes(senderNum));
}

function pick(arr) {
  if (!Array.isArray(arr) || !arr.length) {
    return "";
  }
  return arr[Math.floor(Math.random() * arr.length)];
}

function ensureDirs() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

let memData = null;
let saveTimer = null;

function loadData() {
  if (memData) {
    return memData;
  }
  try {
    if (fs.existsSync(DATA_PATH)) {
      const d = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
      memData = {
        points: d.points || {},
        bank: d.bank || {},
        shields: d.shields || {},
        muted: d.muted || [],
        warnings: d.warnings || {},
        tempMuted: d.tempMuted || {},
        bannedWords: d.bannedWords || {},
        singleReplyChats: Array.isArray(d.singleReplyChats) ? d.singleReplyChats : [],
        groupPrivateMode: d.groupPrivateMode || {},
        allowSpamChats: Array.isArray(d.allowSpamChats) ? d.allowSpamChats : [],
        messages: d.messages || {},
        images: d.images || {},
        videos: d.videos || {},
        reminders: d.reminders || [],
        welcome: d.welcome || {},
        copiedGroups: d.copiedGroups || {},
        botCycleIdx: d.botCycleIdx || {},
        privateMode: Boolean(d.privateMode),
        autoCorrectEnabled: d.autoCorrectEnabled !== false,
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
    warnings: {},
    tempMuted: {},
    bannedWords: {},
    singleReplyChats: [],
    groupPrivateMode: {},
    allowSpamChats: [],
    messages: {},
    images: {},
    videos: {},
    reminders: [],
    welcome: {},
    copiedGroups: {},
    botCycleIdx: {},
    privateMode: false,
    autoCorrectEnabled: true,
    sleepingChats: []
  };
  return memData;
}

function saveData(data) {
  memData = data;
  if (saveTimer) {
    return;
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const tmp = `${DATA_PATH}.${process.pid}.tmp`;
      fs.writeFile(tmp, JSON.stringify(memData), () => {
        fs.rename(tmp, DATA_PATH, () => {});
      });
    } catch {}
  }, 25);
}

function norm(s = "") {
  return String(s)
    .normalize("NFC")
    .replace(/[\u200e\u200f\u202a-\u202e\u061c]/g, "")
    .trim();
}

function unwrapMessage(msg) {
  let curr = msg;
  for (let i = 0; i < 8 && curr; i++) {
    if (curr.ephemeralMessage?.message) curr = curr.ephemeralMessage.message;
    else if (curr.viewOnceMessage?.message) curr = curr.viewOnceMessage.message;
    else if (curr.viewOnceMessageV2?.message) curr = curr.viewOnceMessageV2.message;
    else if (curr.viewOnceMessageV2Extension?.message) curr = curr.viewOnceMessageV2Extension.message;
    else if (curr.documentWithCaptionMessage?.message) curr = curr.documentWithCaptionMessage.message;
    else if (curr.editedMessage?.message) curr = curr.editedMessage.message;
    else if (curr.associatedChildMessage?.message) curr = curr.associatedChildMessage.message;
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
  const ctx =
    msg.extendedTextMessage?.contextInfo ||
    msg.imageMessage?.contextInfo ||
    msg.videoMessage?.contextInfo ||
    {};
  const q = unwrapMessage(ctx.quotedMessage || {});
  return {
    image: q.imageMessage || deepFindMedia(ctx.quotedMessage, "image") || (msg.imageMessage ? msg.imageMessage : null),
    video: q.videoMessage || deepFindMedia(ctx.quotedMessage, "video") || (msg.videoMessage ? msg.videoMessage : null),
    stanzaId: ctx.stanzaId || null,
    mentionedJid: (ctx.mentionedJid || []).map(jidStr).filter(Boolean),
    participant: jidStr(ctx.participant) || null
  };
}

function getTarget(m, rawText = "") {
  const q = getQuotedMedia(m);
  if (q.mentionedJid[0]) return q.mentionedJid[0];
  if (q.participant) return q.participant;
  const phoneMatch = String(rawText || "").match(/\+?\d{10,15}/);
  if (phoneMatch) {
    const digits = normalizePhoneEG(phoneMatch[0]);
    if (digits) return `${digits}@s.whatsapp.net`;
  }
  return null;
}

function extractCallSimulationTarget(m, rawText) {
  return getTarget(m, rawText);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) {
    dp[0][j] = j;
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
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

function isValidKnownCommand(rawInput = "") {
  const clean = normalizeCommandCandidate(rawInput);
  if (KNOWN_COMMANDS.some((c) => c.toLowerCase() === clean)) {
    return true;
  }
  return PREFIX_COMMANDS.some(
    (p) => clean === p.toLowerCase() || clean.startsWith(`${p.toLowerCase()} `)
  );
}

function findSimilarCommands(rawInput, limit = 3) {
  const clean = normalizeCommandCandidate(rawInput);
  const scored = KNOWN_COMMANDS.map((cmd) => {
    const base = cmd.toLowerCase();
    const dist = levenshtein(clean, base);
    const prefixBonus = base.startsWith(clean) || clean.startsWith(base) ? -2 : 0;
    return { cmd, score: dist + prefixBonus };
  }).sort((a, b) => a.score - b.score);

  const unique = [];
  for (const item of scored) {
    if (!unique.includes(item.cmd)) {
      unique.push(item.cmd);
    }
    if (unique.length >= limit) {
      break;
    }
  }

  return {
    suggestions: unique,
    best: unique[0] || ".امر",
    bestScore: scored[0]?.score ?? 99
  };
}

async function sendWrongCommandPrompt(sock, jid, m, sender, rawText) {
  const { suggestions, best } = findSimilarCommands(rawText, 3);
  const argMatch = rawText.trim().match(/(\d+)\s*$/);
  const trailingArg = argMatch ? ` ${argMatch[1]}` : "";
  const fullSuggestion = `${best}${trailingArg}`;
  const key = `${jid}:${sender}`;

  pendingCmds.set(key, {
    text: fullSuggestion,
    expiresAt: Date.now() + 90_000
  });

  const body = [
    `❌ أمر غلط — المقصود: *${best}*`,
    `1- ${suggestions[0] || best}`,
    ...(suggestions[1] ? [`2- ${suggestions[1]}`] : []),
    "رد بـ *تنفيذ* أو *الغاء*"
  ].join("\n");

  try {
    await sock.sendMessage(
      jid,
      {
        text: decorateLuxuryText(body, "fail"),
        footer: BRAND_CROWN_LINE,
        buttons: [
          { buttonId: `run_cmd:${key}`, buttonText: { displayText: "تنفيذ" }, type: 1 },
          { buttonId: `cancel_cmd:${key}`, buttonText: { displayText: "الغاء" }, type: 1 }
        ],
        headerType: 1
      },
      { quoted: m }
    );
  } catch {
    await sendLuxMessage(sock, jid, { text: body }, { quoted: m }, "fail");
  }
}

export function stopChatQueue(jid, reason = "stopped") {
  const targetJid = jidStr(jid);
  if (!targetJid) {
    return null;
  }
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
  if (!sock || !sock.ev || chatWatchers.has(sock)) {
    return;
  }
  chatWatchers.add(sock);

  sock.ev.on("chats.delete", (deletions) => {
    const list = Array.isArray(deletions) ? deletions : [];
    for (const entry of list) {
      const targetJid = typeof entry === "string" ? entry : entry?.id || entry?.jid;
      if (targetJid) {
        stopChatQueue(targetJid, "chat_deleted");
      }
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
  if (waitMs <= 0) {
    return !(job.cancelled || stopFlags.get(jid));
  }
  const chunk = 10;
  for (let waited = 0; waited < waitMs; waited += chunk) {
    if (job.cancelled || stopFlags.get(jid)) {
      return false;
    }
    await sleep(Math.min(chunk, waitMs - waited));
  }
  return !(job.cancelled || stopFlags.get(jid));
}

function sendRocketQueue(sock, jid, total, buildItem, quotedFirst = null, concurrency = 512, label = "rocket") {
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
        if (job.cancelled || stopFlags.get(jid)) {
          break;
        }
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
      }
    } finally {
      if (activeJobs.get(jid) === job) {
        activeJobs.delete(jid);
      }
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
        CRASH_INJECT_HEADER,
        `⏳ ${warningTitle}`,
        `العد: *${CRASH_COUNTDOWN_SEC}ث* — اكتب *.وقف*`
      ].join("\n");

      sock.sendMessage(jid, { text: warnMsg }, quotedFirst ? { quoted: quotedFirst } : undefined).catch(() => {});

      for (let sec = CRASH_COUNTDOWN_SEC; sec >= 1; sec--) {
        if (job.cancelled || stopFlags.get(jid)) {
          return;
        }
        await waitInterruptible(jid, job, 250);
      }
      if (job.cancelled || stopFlags.get(jid)) {
        return;
      }
      await sendRocketQueue(sock, jid, count + 1, buildPayload, quotedFirst, concurrency, label);
    } finally {
      if (activeJobs.get(jid) === job) {
        activeJobs.delete(jid);
      }
    }
  })();

  chatQueues.set(jid, runner.catch(() => {}));
  return runner;
}

async function downloadMediaBuffer(mediaMsg, type = "image") {
  if (!mediaMsg || typeof mediaMsg !== "object") {
    throw new Error("EMPTY_MEDIA_MSG");
  }
  const candidates = [];
  const mime = String(mediaMsg.mimetype || "").toLowerCase();
  if (type === "image" || mime.startsWith("image/")) candidates.push("image");
  if (type === "video" || mime.startsWith("video/")) candidates.push("video");
  for (const t of ["image", "video", "document"]) {
    if (!candidates.includes(t)) candidates.push(t);
  }
  let lastErr = null;
  for (const t of candidates) {
    try {
      const stream = await downloadContentFromMessage(mediaMsg, t);
      const chunks = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      const buf = Buffer.concat(chunks);
      if (buf.length > 0) return buf;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("DOWNLOAD_FAILED");
}

async function runFfmpegTemp(args, inputBuf, inputExt, outputExt) {
  ensureDirs();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const inPath = path.join(CACHE_DIR, `in_${stamp}.${inputExt}`);
  const outPath = path.join(CACHE_DIR, `out_${stamp}.${outputExt}`);
  await fs.promises.writeFile(inPath, inputBuf);
  try {
    await execFileAsync("ffmpeg", ["-y", "-i", inPath, ...args, outPath], { timeout: 90000 });
    return await fs.promises.readFile(outPath);
  } finally {
    fs.promises.unlink(inPath).catch(() => {});
    fs.promises.unlink(outPath).catch(() => {});
  }
}

function parseSayProMaxInput(rawInput = "") {
  const tokens = String(rawInput || "").trim().split(/\s+/).filter(Boolean);
  let speed = 155;
  let pitch = 50;
  let style = "normal";
  let asDocument = false;
  let asVoice = true;
  let textParts = [];

  const styleMap = {
    سريع: "fast",
    fast: "fast",
    بطيء: "slow",
    slow: "slow",
    عميق: "deep",
    deep: "deep",
    حاد: "high",
    high: "high",
    صدى: "echo",
    echo: "echo",
    راديو: "radio",
    radio: "radio",
    روبوت: "robot",
    robot: "robot",
    مضحك: "funny",
    funny: "funny",
    مؤثر: "pro",
    pro: "pro",
    ملف: "file",
    file: "file",
    فويس: "ptt",
    ptt: "ptt"
  };

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const low = tk.toLowerCase();
    const speedMatch = low.match(/^(?:سرعة|speed|x)=?(\d+(?:\.\d+)?)$/);
    if (speedMatch) {
      const v = Number(speedMatch[1]);
      speed = v <= 3 ? Math.round(v * 155) : Math.max(80, Math.min(350, Math.round(v)));
      continue;
    }
    const pitchMatch = low.match(/^(?:نبرة|pitch)=?(\d{1,3})$/);
    if (pitchMatch) {
      pitch = Math.max(0, Math.min(99, Number(pitchMatch[1])));
      continue;
    }
    if (styleMap[low]) {
      const mapped = styleMap[low];
      if (mapped === "file") {
        asDocument = true;
        asVoice = false;
      } else if (mapped === "ptt") {
        asDocument = false;
        asVoice = true;
      } else {
        style = mapped;
      }
      continue;
    }
    textParts.push(tk);
  }

  return {
    text: textParts.join(" ").trim(),
    speed,
    pitch,
    style,
    asDocument,
    asVoice
  };
}

function buildVoiceFilterChain(style = "normal", speed = 155) {
  const tempo = Math.max(0.65, Math.min(1.65, speed / 155));
  const chain = [];
  if (style === "fast") chain.push("atempo=1.25", "asetrate=48000*1.08", "aresample=48000");
  else if (style === "slow") chain.push("atempo=0.82", "asetrate=48000*0.95", "aresample=48000");
  else if (style === "deep") chain.push("asetrate=48000*0.76", "aresample=48000", "bass=g=8:f=120");
  else if (style === "high") chain.push("asetrate=48000*1.24", "aresample=48000", "treble=g=6");
  else if (style === "echo") chain.push("aecho=0.8:0.7:120:0.4");
  else if (style === "radio") chain.push("highpass=f=350", "lowpass=f=3200", "acompressor=threshold=-18dB:ratio=4");
  else if (style === "robot") chain.push("afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75");
  else if (style === "funny") chain.push("asetrate=48000*1.38", "aresample=48000", "atempo=1.08");
  else if (style === "pro") chain.push("highpass=f=90", "lowpass=f=14000", "acompressor=threshold=-16dB:ratio=3:attack=5:release=60", "loudnorm");
  else if (Math.abs(tempo - 1) > 0.05) {
    chain.push(`atempo=${tempo.toFixed(2)}`);
  }
  return chain;
}

async function textToVoiceOgg(text, opts = {}) {
  ensureDirs();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const wavPath = path.join(CACHE_DIR, `tts_${stamp}.wav`);
  const oggPath = path.join(CACHE_DIR, `tts_${stamp}.ogg`);
  const speed = Number(opts.speed || 155);
  const pitch = Number(opts.pitch || 50);
  const style = opts.style || "normal";
  let synthesized = false;
  let lastErr = "";

  const engines = [
    () => execFileAsync("espeak", ["-v", "ar", "-s", String(speed), "-p", String(pitch), "-w", wavPath, text], { timeout: 20000 }),
    () => execFileAsync("espeak-ng", ["-v", "ar", "-s", String(speed), "-p", String(pitch), "-w", wavPath, text], { timeout: 20000 }),
    () => execFileAsync("spd-say", ["-w", "-o", wavPath, text], { timeout: 20000 }),
    () => execFileAsync("pico2wave", ["-w", wavPath, text], { timeout: 20000 }),
    () => execFileAsync("flite", ["-t", text, "-o", wavPath], { timeout: 20000 })
  ];

  for (const runEngine of engines) {
    try {
      await runEngine();
      if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 100) {
        synthesized = true;
        break;
      }
    } catch (e) {
      lastErr = e?.message || lastErr;
    }
  }

  try {
    const filters = buildVoiceFilterChain(style, speed);
    if (synthesized && fs.existsSync(wavPath)) {
      const args = ["-y", "-i", wavPath];
      if (filters.length) {
        args.push("-af", filters.join(","));
      }
      args.push("-c:a", "libopus", "-b:a", "96k", "-ac", "1", "-ar", "48000", oggPath);
      await execFileAsync("ffmpeg", args, { timeout: 30000 });
      const buf = await fs.promises.readFile(oggPath);
      if (buf?.length > 200) {
        return { ok: true, buffer: buf, engine: "TTS+FFMPEG" };
      }
    }

    // Real online Arabic TTS (Google Translate TTS) — no static/beep fallback
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text.slice(0, 200))}&tl=ar&client=tw-ob`;
    const ttsRes = await fetch(ttsUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      },
      signal: AbortSignal.timeout(20000)
    });
    if (ttsRes.ok) {
      const mp3Buf = Buffer.from(await ttsRes.arrayBuffer());
      if (mp3Buf.length > 500) {
        const mp3Path = path.join(CACHE_DIR, `tts_${stamp}.mp3`);
        await fs.promises.writeFile(mp3Path, mp3Buf);
        try {
          const args = ["-y", "-i", mp3Path];
          if (filters.length) {
            args.push("-af", filters.join(","));
          }
          args.push("-c:a", "libopus", "-b:a", "64k", "-ac", "1", "-ar", "48000", oggPath);
          await execFileAsync("ffmpeg", args, { timeout: 30000 });
          const oggBuf = await fs.promises.readFile(oggPath);
          if (oggBuf?.length > 200) {
            return { ok: true, buffer: oggBuf, engine: "GTTS+FFMPEG" };
          }
        } finally {
          fs.promises.unlink(mp3Path).catch(() => {});
        }
      }
    }
    return { ok: false, reason: `محرك النطق الصوتي غير متاح حالياً (${lastErr || "TTS fetch failed"})` };
  } finally {
    fs.promises.unlink(wavPath).catch(() => {});
    fs.promises.unlink(oggPath).catch(() => {});
  }
}

async function removeBackgroundHybrid(buf) {
  const apiUrl = (process.env.BG_API_URL || "https://api.remove.bg/v1.0/removebg").trim();
  const apiKey = (process.env.BG_API_KEY || process.env.REMOVEBG_API_KEY || "").trim();

  if (apiKey) {
    try {
      const form = new FormData();
      form.append("image_file", new Blob([buf], { type: "image/jpeg" }), "image.jpg");
      form.append("size", "auto");
      const res = await fetch(apiUrl, {
        method: "POST",
        headers: { "X-Api-Key": apiKey },
        body: form,
        signal: AbortSignal.timeout(25000)
      });
      if (res.ok) {
        return {
          buffer: Buffer.from(await res.arrayBuffer()),
          engine: "BG_API"
        };
      }
    } catch {}
  }

  const png = await runFfmpegTemp(
    ["-vf", "format=rgba,colorkey=0xFFFFFF:0.18:0.12,colorkey=0x000000:0.16:0.10", "-frames:v", "1"],
    buf,
    "jpg",
    "png"
  );
  return { buffer: png, engine: "FFMPEG_LOCAL" };
}

async function downloadWithYtDlp(url, audioOnly = false) {
  ensureDirs();
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const outTemplate = path.join(CACHE_DIR, `dl_${stamp}.%(ext)s`);
  const runtimeArgs = [
    "--js-runtimes", "node",
    "--remote-components", "ejs:github",
    "--no-playlist"
  ];
  const args = audioOnly
    ? [...runtimeArgs, "-x", "--audio-format", "mp3", "-o", outTemplate, url]
    : [...runtimeArgs, "-f", "mp4[height<=720]/best[ext=mp4]/best", "-o", outTemplate, url];

  try {
    await execFileAsync("yt-dlp", args, { timeout: 120000 });
  } catch {
    try {
      await execFileAsync("python3", ["-m", "yt_dlp", ...args], { timeout: 120000 });
    } catch {
      const denoArgs = args.map((a) => (a === "node" ? "deno" : a));
      await execFileAsync("yt-dlp", denoArgs, { timeout: 120000 });
    }
  }

  const prefix = `dl_${stamp}.`;
  const file = fs.readdirSync(CACHE_DIR).find((f) => f.startsWith(prefix) && !f.endsWith(".part"));
  if (!file) {
    throw new Error("NO_OUTPUT_FILE");
  }
  return path.join(CACHE_DIR, file);
}

async function askGroq(question, sys = "أنت بوت واتساب ذكي ومصري، رد باختصار ووضوح.") {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return "GROQ_API_KEY غير مضبوط.";
  }
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [
        { role: "system", content: sys },
        { role: "user", content: question }
      ],
      temperature: 0.7,
      max_tokens: 900
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Groq HTTP ${res.status}`);
  }
  return (data?.choices?.[0]?.message?.content || "").trim() || "مفيش رد دلوقتي.";
}

async function searchWeb(query) {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  const lines = [];
  if (data.AbstractText) {
    lines.push(`• ${data.AbstractText}`);
  }
  if (data.AbstractURL) {
    lines.push(`🔗 ${data.AbstractURL}`);
  }
  const related = (data.RelatedTopics || [])
    .map((t) => t?.Text)
    .filter(Boolean)
    .slice(0, 4);
  for (const r of related) {
    lines.push(`• ${r}`);
  }
  if (!lines.length) {
    const ai = await askGroq(`ملخص سريع عن: ${query}`);
    return `🔎 *${query}*\n\n${ai}`;
  }
  return `🔎 *${query}*\n\n${lines.join("\n")}`;
}

function parseReminderDelayMs(rawRest) {
  const mHour = rawRest.match(/الساعة\s+(\d{1,2})(?::(\d{2}))?/i);
  if (mHour) {
    const now = new Date();
    const target = new Date(now);
    target.setHours(Number(mHour[1]), Number(mHour[2] || 0), 0, 0);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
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

export async function recordIncomingMessage(sock, m) {
  try {
    const jid = jidStr(m?.key?.remoteJid);
    if (!jid) {
      return;
    }
    const sender = jidStr(m.key.participant) || jid;
    const text = extractText(m);
    const data = loadData();
    let changed = false;
    const msgId = m.key.id || `${Date.now()}`;

    if (m.key.id && text) {
      const list = data.messages[jid] || [];
      list.unshift({ id: m.key.id, sender, text, ts: Date.now(), deleted: false });
      data.messages[jid] = list.slice(0, MAX_MSG_CACHE);
      changed = true;
    }

    const rawMsg = m.message || {};
    const msg = unwrapMessage(rawMsg);
    const imgMsg = msg.imageMessage || deepFindMedia(rawMsg, "image");
    if (imgMsg) {
      const cleanImg = imgMsg.viewOnce ? { ...imgMsg, viewOnce: false } : imgMsg;
      const isVO = Boolean(
        imgMsg.viewOnce ||
        rawMsg.viewOnceMessage ||
        rawMsg.viewOnceMessageV2 ||
        rawMsg.viewOnceMessageV2Extension ||
        rawMsg.ephemeralMessage?.message?.viewOnceMessage ||
        rawMsg.ephemeralMessage?.message?.viewOnceMessageV2 ||
        rawMsg.ephemeralMessage?.message?.viewOnceMessageV2Extension
      );
      let buf = await downloadMediaBuffer(cleanImg, "image").catch(() => null);
      if (!buf && isVO) {
        buf = await downloadMediaBuffer(imgMsg, "image").catch(() => null);
      }
      if (buf && buf.length) {
        ensureDirs();
        const fp = path.join(CACHE_DIR, `${msgId}.jpg`);
        cacheMediaBuffer(fp, buf, msgId);
        await fs.promises.writeFile(fp, buf).catch(() => {});
        data.images = data.images || {};
        const list = data.images[jid] || [];
        if (!list.some((x) => x.id === msgId)) {
          list.unshift({
            id: msgId,
            sender,
            filePath: fp,
            isViewOnce: isVO,
            ts: Date.now()
          });
          data.images[jid] = list.slice(0, 120);
          changed = true;
        }
        if (isVO) {
          const gList = data.images["_global_vo"] || [];
          if (!gList.some((x) => x.id === msgId)) {
            gList.unshift({ id: msgId, sender, chatJid: jid, filePath: fp, isViewOnce: true, ts: Date.now() });
            data.images["_global_vo"] = gList.slice(0, 60);
            changed = true;
          }
          console.log("VO_CAPTURED_OK:", jid, msgId, buf.length);
        }
      } else if (isVO) {
        console.log("VO_CAPTURE_MISS:", jid, msgId, "hasKey=", Boolean(imgMsg.mediaKey), "hasPath=", Boolean(imgMsg.directPath || imgMsg.url));
      }
    }

    const vidMsg = msg.videoMessage || deepFindMedia(rawMsg, "video");
    if (vidMsg && Number(vidMsg.seconds || 0) <= MAX_VIDEO_DURATION_SEC) {
      const buf = await downloadMediaBuffer(vidMsg, "video");
      if (buf.length) {
        ensureDirs();
        const fp = path.join(CACHE_DIR, `${msgId}.mp4`);
        cacheMediaBuffer(fp, buf, msgId);
        await fs.promises.writeFile(fp, buf).catch(() => {});
        const list = data.videos[jid] || [];
        list.unshift({
          id: msgId,
          sender,
          filePath: fp,
          mimetype: vidMsg.mimetype || "video/mp4",
          seconds: Number(vidMsg.seconds || 0),
          ts: Date.now(),
          deleted: false
        });
        data.videos[jid] = list.slice(0, 80);
        changed = true;
      }
    }

    if (changed) {
      saveData(data);
    }
  } catch {}
}

export async function markMessageDeleted(jid, stanzaId) {
  try {
    const chatJid = jidStr(jid);
    if (!chatJid || !stanzaId) {
      return;
    }
    const data = loadData();
    for (const item of data.messages[chatJid] || []) {
      if (item.id === stanzaId) {
        item.deleted = true;
      }
    }
    for (const vid of data.videos[chatJid] || []) {
      if (vid.id === stanzaId) {
        vid.deleted = true;
      }
    }
    saveData(data);
  } catch {}
}

export async function handleGroupParticipantsEvent(sock, ev) {
  try {
    const jid = jidStr(ev?.id);
    if (!jid || !ev?.participants?.length) {
      return;
    }
    const data = loadData();
    if (data.privateMode || (data.sleepingChats || []).includes(jid)) {
      return;
    }
    const evKey = `${ev.action}_${(ev.participants || []).map(jidUser).sort().join("_")}_${Math.floor(Date.now() / 5000)}`;
    if (!acquireGroupLeaderLock(jid, evKey)) {
      return;
    }
    const subject = (await sock.groupMetadata(jid).catch(() => null))?.subject || "الجروب";
    const cfg = data.welcome[jid] || { welcome: true, goodbye: true };
    for (const p of ev.participants) {
      const pJid = jidStr(p);
      if (!pJid) {
        continue;
      }
      if (ev.action === "add" && cfg.welcome) {
        await sendLuxMessage(sock, jid, {
          text: `أهلاً بك في *${subject}* يا @${jidUser(pJid)}`,
          mentions: [pJid]
        });
      } else if ((ev.action === "remove" || ev.action === "leave") && cfg.goodbye) {
        await sendLuxMessage(sock, jid, {
          text: `مع السلامة من *${subject}* يا @${jidUser(pJid)}`,
          mentions: [pJid]
        });
      }
    }
  } catch {}
}

function renderBoard(board) {
  const sym = (v, i) => (v ? (v === "X" ? "X" : "O") : ` ${i + 1} `);
  return [
    `${sym(board[0], 0)} | ${sym(board[1], 1)} | ${sym(board[2], 2)}`,
    `${sym(board[3], 3)} | ${sym(board[4], 4)} | ${sym(board[5], 5)}`,
    `${sym(board[6], 6)} | ${sym(board[7], 7)} | ${sym(board[8], 8)}`
  ].join("\n");
}

function checkWinner(b) {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];
  for (const [a, c, d] of lines) {
    if (b[a] && b[a] === b[c] && b[a] === b[d]) {
      return b[a];
    }
  }
  return b.every(Boolean) ? "DRAW" : null;
}

function done(jid, cmd) {
  console.log("EXTRA_CMD_OK:", jid, cmd);
  return true;
}

function buildCommandsMenu() {
  let num = 1;
  const lines = [
    buildStatusHeader("success"),
    centerLuxLine("قائمة الأوامر"),
    "━━━━━━━━━━━━━━━━━━━━"
  ];

  for (const sec of MENU_SECTIONS) {
    lines.push("", centerLuxLine(`• ${sec.title} •`));
    for (const c of sec.commands) {
      const em = COMMAND_EMOJI_MAP[c] || "⚡";
      lines.push(`${num}- ${em} ${c}`);
      num += 1;
    }
  }

  lines.push("", LUX_FOOTER);
  return lines.join("\n");
}

function buildCommandsGuide() {
  const lines = [
    buildStatusHeader("success"),
    centerLuxLine("📖 شرح أوامر البوت"),
    "━━━━━━━━━━━━━━━━━━━━",
    ...COMMAND_GUIDES.map((g, i) => `${i + 1}- *${g.cmd}*\n   ${g.desc}`),
    "",
    LUX_FOOTER
  ];
  return lines.join("\n");
}

export async function handleExtraCommands({ sock, m, jid: rawJid, txt, cleanPhone }) {
  const jid = jidStr(rawJid) || jidStr(m?.key?.remoteJid);
  if (!jid) {
    return false;
  }
  if (isDuplicateMessage(m, jid)) {
    return true;
  }
  // Ignore bot's own generated replies so it never talks to itself
  const rawTxtCheck = norm(txt);
  if (rawTxtCheck.includes(BRAND_CROWN_LINE) || rawTxtCheck.includes(EXEC_SUB_LINE)) {
    return true;
  }

  attachChatDeleteWatchers(sock);
  const raw = norm(txt);
  const cmd = raw.toLowerCase();
  const isRecoverCmd =
    cmd.startsWith(".استرجاع") ||
    cmd === "استرجاع" ||
    cmd === "استرجاع الرسائل" ||
    cmd === ".عرض" ||
    cmd === "عرض" ||
    cmd === ".عرضض" ||
    cmd === ".عرضض_قوي" ||
    cmd === "عرضض" ||
    cmd === ".فك" ||
    cmd === "فك";
  if (!isRecoverCmd) {
    recordIncomingMessage(sock, m).catch(() => {});
  } else {
    const rawM = m?.message || {};
    if (rawM.viewOnceMessage || rawM.viewOnceMessageV2 || rawM.viewOnceMessageV2Extension) {
      recordIncomingMessage(sock, m).catch(() => {});
    }
  }
  if (cleanPhone) {
    activeSessions.add(cleanPhone);
  }

  const isGroup = jid.endsWith("@g.us");
  const sender = jidStr(m?.key?.participant) || jid;
  const installerOwner = isInstallerOwner(m, sender, cleanPhone);
  const quoted = getQuotedMedia(m);
  const quotedTarget = getTarget(m, raw);
  const target = quotedTarget || sender;
  const data = loadData();
  const mutedSet = new Set(data.muted || []);
  const allowSpamSet = new Set(data.allowSpamChats || []);
  const sleepingSet = new Set(data.sleepingChats || []);

  let senderMeta = null;
  const getGroupMeta = async () => {
    if (!isGroup) {
      return null;
    }
    if (!senderMeta) {
      senderMeta = await sock.groupMetadata(jid).catch(() => null);
    }
    return senderMeta;
  };

  const senderIsDev = isProtectedDeveloper(sender, cleanPhone, null);

  try {
    if (cmd === ".سماح_سبام" || cmd === "سماح سبام" || cmd === ".مضاد_سبام ايقاف") {
      allowSpamSet.add(jid);
      data.allowSpamChats = Array.from(allowSpamSet);
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "🔓 تم السماح بالسبام وإيقاف الكتم العشوائي في هذا الجروب." }, { quoted: m });
      return done(jid, ".سماح_سبام");
    }

    if (cmd === ".مضاد_سبام" || cmd === "مضاد سبام") {
      if (allowSpamSet.has(jid)) {
        allowSpamSet.delete(jid);
        data.allowSpamChats = Array.from(allowSpamSet);
        saveData(data);
        await sendLuxMessage(sock, jid, { text: "🛡️ تم تفعيل مضاد السبام (بدون كتم عشوائي)." }, { quoted: m });
      } else {
        allowSpamSet.add(jid);
        data.allowSpamChats = Array.from(allowSpamSet);
        saveData(data);
        await sendLuxMessage(sock, jid, { text: "🔓 تم إيقاف مضاد السبام." }, { quoted: m });
      }
      return done(jid, ".مضاد_سبام");
    }

    if (cmd === ".ايقاف تصحيح" || cmd === "ايقاف تصحيح" || cmd === ".ايقاف_تصحيح") {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".ايقاف_تصحيح");
      }
      data.autoCorrectEnabled = false;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "تم إيقاف تصحيح الأوامر الغلط." }, { quoted: m });
      return done(jid, ".ايقاف تصحيح");
    }

    if (cmd === ".تشغيل تصحيح" || cmd === "تشغيل تصحيح" || cmd === ".تشغيل_تصحيح") {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".تشغيل_تصحيح");
      }
      data.autoCorrectEnabled = true;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "تم تشغيل تصحيح الأوامر الغلط." }, { quoted: m });
      return done(jid, ".تشغيل تصحيح");
    }

    if (cmd === ".بوت خاص" || cmd === "بوت خاص" || cmd.startsWith(".بوت خاص ") || cmd.startsWith("بوت خاص ")) {
      if (!installerOwner) {
        return true;
      }
      const arg = raw.replace(/^\.?بوت\s+خاص\s*/i, "").trim().toLowerCase();
      if (arg === "ايقاف" || arg === "الغاء" || arg === "off" || arg === "قفل") {
        data.privateMode = false;
      } else if (arg === "تشغيل" || arg === "تفعيل" || arg === "on") {
        data.privateMode = true;
      } else {
        data.privateMode = !data.privateMode;
      }
      saveData(data);
      await sendLuxMessage(
        sock,
        jid,
        {
          text: data.privateMode
            ? "تم تفعيل وضع البوت الخاص"
            : "تم إيقاف وضع البوت الخاص"
        },
        { quoted: m }
      );
      return done(jid, ".بوت خاص");
    }

    if (cmd === ".بوت نام" || cmd === "بوت نام") {
      if (!installerOwner) {
        return true;
      }
      sleepingSet.add(jid);
      data.sleepingChats = Array.from(sleepingSet);
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "تمام، هنام." }, { quoted: m });
      return done(jid, ".بوت نام");
    }

    if (cmd === ".بوت اصحي" || cmd === "بوت اصحي" || cmd === ".بوت اصحى" || cmd === "بوت اصحى") {
      if (!installerOwner) {
        return true;
      }
      sleepingSet.delete(jid);
      data.sleepingChats = Array.from(sleepingSet);
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "صحيت." }, { quoted: m });
      return done(jid, ".بوت اصحي");
    }

    // .خاصص / .عامم (لكل جروب لوحده)
    if (cmd === ".خاصص" || cmd === "خاصص") {
      if (!installerOwner) {
        return true;
      }
      data.groupPrivateMode = data.groupPrivateMode || {};
      data.groupPrivateMode[jid] = true;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "🔐 تم تفعيل وضع (خاصص) — البوت هيشتغل مع صاحبه بس في الجروب ده." }, { quoted: m });
      return done(jid, ".خاصص");
    }

    if (cmd === ".عامم" || cmd === "عامم") {
      if (!installerOwner) {
        return true;
      }
      data.groupPrivateMode = data.groupPrivateMode || {};
      data.groupPrivateMode[jid] = false;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "🔓 تم تفعيل وضع (عامم) — البوت هيشتغل مع الكل عادي." }, { quoted: m });
      return done(jid, ".عامم");
    }

    // .مود خاص / .مود عام
    if (cmd === ".مود خاص" || cmd === "مود خاص") {
      if (!installerOwner) {
        return true;
      }
      data.privateMode = true;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "👤 تم تفعيل (مود خاص) — نسخة واحدة فقط تتكلم ولصاحب البوت." }, { quoted: m });
      return done(jid, ".مود خاص");
    }

    if (cmd === ".مود عام" || cmd === "مود عام") {
      if (!installerOwner) {
        return true;
      }
      data.privateMode = false;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "🌐 تم تفعيل (مود عام) — الكل يتكلم والبوت بيرد برد واحد بس." }, { quoted: m });
      return done(jid, ".مود عام");
    }

    if (data.privateMode && !installerOwner) {
      return true;
    }

    if (data.groupPrivateMode && data.groupPrivateMode[jid] && !installerOwner) {
      return true;
    }

    if (sleepingSet.has(jid)) {
      return true;
    }

    // Check tempMuted (from 10 warnings)
    const tmKey = `${jid}:${sender}`;
    if (isGroup && data.tempMuted && data.tempMuted[tmKey]) {
      if (data.tempMuted[tmKey] > Date.now()) {
        if (!m.key.fromMe && !senderIsDev && !isSelfUser(m, sender, cleanPhone)) {
          sock.sendMessage(jid, { delete: m.key }).catch(() => {});
          return true;
        }
      } else {
        delete data.tempMuted[tmKey];
        saveData(data);
      }
    }

    // Check banned words in group
    if (isGroup && data.bannedWords && Array.isArray(data.bannedWords[jid]) && data.bannedWords[jid].length && !cmd.startsWith(".منع كلم") && !cmd.startsWith(".السماح بكلم")) {
      const lowTxt = raw.toLowerCase();
      const matchedBad = data.bannedWords[jid].find((w) => w && lowTxt.includes(w.toLowerCase()));
      if (matchedBad && !m.key.fromMe && !senderIsDev && !isSelfUser(m, sender, cleanPhone)) {
        sock.sendMessage(jid, { delete: m.key }).catch(() => {});
        await sendLuxMessage(
          sock,
          jid,
          { text: `🚫 تم حذف الرسالة يا @${jidUser(sender)} لأنها تحتوي على كلمة ممنوعة.`, mentions: [sender] }
        );
        return done(jid, "banned_word_deleted");
      }
    }

    if (!acquireGroupLeaderLock(jid, m?.key?.id, cleanPhone)) {
      return true;
    }

    if (
      isGroup &&
      !allowSpamSet.has(jid) &&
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

    if (
      btnId.startsWith("cancel_cmd:") ||
      (pending && ["الغاء", "إلغاء", "الغاء الامر", "إلغاء الأمر"].includes(cmd))
    ) {
      pendingCmds.delete(pendingKey);
      await sendLuxMessage(sock, jid, { text: "تم الإلغاء." }, { quoted: m });
      return done(jid, "cancel_cmd");
    }

    if (
      btnId.startsWith("run_cmd:") ||
      (pending && ["تنفيذ", "نفذ", "تنفيذ الامر", "تنفيذ الأمر"].includes(cmd))
    ) {
      const saved = pendingCmds.get(pendingKey);
      pendingCmds.delete(pendingKey);
      if (!saved) {
        await sendFailMessage(sock, jid, m, "انتهت مهلة تنفيذ الأمر المقترح");
        return done(jid, "run_cmd_expired");
      }
      return await handleExtraCommands({ sock, m, jid: rawJid, txt: saved.text, cleanPhone });
    }

    if (cmd === ".قول" || cmd.startsWith(".قول ") || cmd === "قول" || cmd.startsWith("قول ")) {
      const rawSpeech = raw.replace(/^\.?قول\s*/i, "").trim();
      const parsedSay = parseSayProMaxInput(rawSpeech);
      if (!parsedSay.text) {
        await sendFailMessage(sock, jid, m, "اكتب النص بعد الأمر (مثال: .قول سريع عميق أهلاً يا شباب)");
        return done(jid, ".قول");
      }
      const tts = await textToVoiceOgg(parsedSay.text, parsedSay);
      if (!tts.ok) {
        await sendFailMessage(sock, jid, m, tts.reason);
        return done(jid, ".قول_fail");
      }
      if (parsedSay.asDocument) {
        await sock.sendMessage(
          jid,
          {
            document: tts.buffer,
            mimetype: "audio/ogg",
            fileName: `zaino-say-${parsedSay.style}.ogg`,
            caption: decorateLuxuryText(`Pro Max (${parsedSay.style})`, "success")
          },
          { quoted: m }
        );
      } else {
        await sock.sendMessage(
          jid,
          { audio: tts.buffer, mimetype: "audio/ogg; codecs=opus", ptt: parsedSay.asVoice },
          { quoted: m }
        );
      }
      return done(jid, ".قول");
    }

    if (cmd === ".فك" || cmd === "فك") {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".فك");
      }
      const unlocked = await unlockViewOnceImageUltra(sock, jid, m, data, quoted);
      if (!unlocked.ok) {
        await sendFailMessage(sock, jid, m, unlocked.reason);
      }
      return done(jid, ".فك");
    }

    if (cmd === ".شرح" || cmd === "شرح") {
      await sock.sendMessage(jid, { text: buildCommandsGuide() }, { quoted: m });
      return done(jid, ".شرح");
    }

    if ([".اوامر", ".امر", "اوامر", "امر", ".هيلب", "!help"].includes(cmd)) {
      const out = buildCommandsMenu();
      await sock.sendMessage(jid, { text: out }, { quoted: m });
      return done(jid, ".امر");
    }

    if (cmd.startsWith(".سبام مكالمات") || cmd.startsWith(".سبام_مكالمات")) {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".سبام_مكالمات");
      }
      const simTarget = extractCallSimulationTarget(m, raw);
      if (!simTarget) {
        await sendFailMessage(sock, jid, m, "حدد الهدف بمنشن أو ريبلاي أو رقم بكود الدولة");
        return done(jid, ".سبام_مكالمات_missing_target");
      }
      const rec = recordCallSimulation({
        target: simTarget,
        requestedBy: sender,
        rings: 1,
        mode: "dry_run_single_ring_only",
        liveCallBlocked: true
      });
      const report = [
        "🧪 محاكاة رنة واحدة (Dry-Run — بدون اتصال أو رنة حقيقية)",
        `• الهدف: ${jidUser(simTarget)}`,
        "• الرنات المسجلة: 1 رنة افتراضية فقط",
        "• التنفيذ الفعلي على الشبكة: موقوف لحماية الحساب",
        `• مرجع السجل: ${rec.ts}`
      ].join("\n");
      await sendLuxMessage(sock, jid, { text: report }, { quoted: m });
      return done(jid, ".سبام_مكالمات");
    }

    if (cmd === ".فحص_مكتبات") {
      await sendLuxMessage(sock, jid, { text: execBanner(".فحص_مكتبات", "فحص أدوات السيرفر") }, { quoted: m });
      const check = async (bin, args) => {
        try {
          const { stdout } = await execFileAsync(bin, args, { timeout: 10000 });
          return `• ${bin}: ${String(stdout).split("\n")[0].trim()}`;
        } catch (e) {
          return `• ${bin}: ${e?.code || e?.message || "missing"}`;
        }
      };
      const lines = await Promise.all([
        check("ffmpeg", ["-version"]),
        check("yt-dlp", ["--version"]),
        check("python3", ["--version"]),
        check("ffprobe", ["-version"]),
        check("espeak", ["--version"])
      ]);
      await sendLuxMessage(sock, jid, { text: lines.join("\n") }, { quoted: m });
      return done(jid, ".فحص_مكتبات");
    }

    if (cmd === ".وقف" || cmd === "وقف") {
      const prevJob = stopChatQueue(jid, "manual_stop");
      const msg = prevJob
        ? `تم الإيقاف (${prevJob.label}) عند ${prevJob.sent}/${prevJob.total}`
        : "تم الإيقاف.";
      await sendLuxMessage(sock, jid, { text: msg }, { quoted: m });
      return done(jid, ".وقف");
    }

    if (cmd === ".حاله_كرتش" || cmd === ".حالة_كرتش") {
      readKarteshFolderCached(true);
      const stats = getKarteshFolderStats();
      const msg = [
        "حالة مجلد الكرتش",
        `• الملفات: ${stats.count}`,
        `• الحجم: ${(stats.totalBytes / 1024).toFixed(1)} KB`,
        ...stats.details
      ].join("\n");
      await sendLuxMessage(sock, jid, { text: msg }, { quoted: m });
      return done(jid, ".حاله_كرتش");
    }

    if (cmd === ".نسخ الجروب" || cmd === ".نسخ") {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".نسخ الجروب");
      }
      await sendLuxMessage(sock, jid, { text: execBanner(".نسخ الجروب", "نسخ أرقام الجروب") }, { quoted: m });
      const gMeta = await getGroupMeta();
      const phones = [
        ...new Set(
          (gMeta?.participants || [])
            .map((p) => normalizePhoneEG(p.phoneNumber || p.jid || p.id))
            .filter(Boolean)
        )
      ];
      data.copiedGroups[jid] = {
        subject: gMeta?.subject || "الجروب",
        phones
      };
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `تم نسخ ${phones.length} رقم.` }, { quoted: m });
      return done(jid, ".نسخ الجروب");
    }

    if (cmd === ".لصق الجروب" || cmd === ".لصق" || cmd === "لصق الجروب") {
      const g = data.copiedGroups[jid];
      if (!g?.phones?.length) {
        await sendFailMessage(sock, jid, m, "لم يتم نسخ أرقام هذا الجروب بعد (نفّذ .نسخ الجروب أولاً)");
        return done(jid, ".لصق الجروب");
      }
      const text = [
        `أرقام ${g.subject} (${g.phones.length})`,
        ...g.phones.map((x, i) => `${i + 1}- +${x}`)
      ].join("\n");
      await sendLuxMessage(sock, jid, { text }, { quoted: m });
      return done(jid, ".لصق الجروب");
    }

    if (cmd.startsWith(".سكربت")) {
      const q = raw.replace(/^\.سكربت\s*/i, "").trim();
      if (!q) {
        await sendFailMessage(sock, jid, m, "لم تكتب فكرة السكربت بعد الأمر");
        return done(jid, ".سكربت");
      }
      await sendLuxMessage(sock, jid, { text: execBanner(".سكربت", "كتابة كود سريع") }, { quoted: m });
      const res = await askGroq(
        `اكتب مقتطف كود نظيف وشرح سريع بالمصري عن: ${q}`,
        "أنت مبرمج شاطر تكتب كود مختصر ومنظم مع شرح سريع بالعامية المصرية."
      );
      await sendLuxMessage(sock, jid, { text: res }, { quoted: m });
      return done(jid, ".سكربت");
    }

    const zainoGroupCrashMatch = raw.match(/^(?:\.)?(?:كراش-الجروب|كراشش)(?:\s+(\d+))?$/i);
    if (zainoGroupCrashMatch) {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, "zaino_group_crash");
      }
      const rawNum = zainoGroupCrashMatch[1] ? Number(zainoGroupCrashMatch[1]) : MIN_QUEUE_COUNT;
      if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
        await sendFailMessage(sock, jid, m, `العدد خارج النطاق المسموح (${MIN_QUEUE_COUNT} - ${MAX_QUEUE_COUNT})`);
        return done(jid, "zaino_group_crash");
      }
      const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_QUEUE_COUNT);
      await zainoCrashHandler(m, {
        conn: sock,
        sock,
        args: [String(count)],
        text: String(count)
      });
      return done(jid, "zaino_group_crash");
    }

    const crashDestroyMatch = raw.match(/^\.كراش\s+تدمير(?:\s+(\d+))?$/i);
    if (crashDestroyMatch) {
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "crash_destroy", await getGroupMeta())) {
        return true;
      }
      const rawNum = crashDestroyMatch[1] ? Number(crashDestroyMatch[1]) : NaN;
      if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
        await sendFailMessage(sock, jid, m, `العدد خارج النطاق المسموح (${MIN_QUEUE_COUNT} - ${MAX_QUEUE_COUNT})`);
        return done(jid, ".كراش تدمير");
      }
      const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_QUEUE_COUNT);
      const destroyBody = getCrashDestroyBody();
      runCountdownAndRocket(
        sock,
        jid,
        count,
        ".كراش تدمير",
        "موجة التدمير",
        (i) => (i === 0 ? { content: { text: CRASH_DESTROY_INTRO } } : { content: { text: `[${i}/${count}]\n${destroyBody}` } }),
        m,
        640
      );
      return done(jid, ".كراش تدمير");
    }

    const karteshMatch = raw.match(/^\.كر[ا]?تش(?:\s+(\d+))?$/i);
    if (karteshMatch) {
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "kartesh", await getGroupMeta())) {
        return true;
      }
      const rawNum = karteshMatch[1] ? Number(karteshMatch[1]) : MIN_KARTESH_COUNT;
      if (!Number.isFinite(rawNum) || rawNum < MIN_KARTESH_COUNT) {
        await sendFailMessage(sock, jid, m, `العدد خارج النطاق المسموح (${MIN_KARTESH_COUNT} - ${MAX_KARTESH_COUNT})`);
        return done(jid, ".كرتش");
      }
      const count = clampQueueCount(rawNum, MIN_KARTESH_COUNT, MAX_KARTESH_COUNT);
      sendRocketQueue(
        sock,
        jid,
        count + 1,
        (i) => (i === 0 ? { content: { text: KARTESH_INTRO } } : { content: { text: getKarteshBody(i - 1) } }),
        m,
        512,
        ".كرتش"
      );
      return done(jid, ".كرتش");
    }

    const crashMatch = raw.match(/^\.كراش(?:\s+(\d+))?$/i);
    if (crashMatch) {
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "crash", await getGroupMeta())) {
        return true;
      }
      const rawNum = crashMatch[1] ? Number(crashMatch[1]) : NaN;
      if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
        await sendFailMessage(sock, jid, m, `العدد خارج النطاق المسموح (${MIN_QUEUE_COUNT} - ${MAX_QUEUE_COUNT})`);
        return done(jid, ".كراش");
      }
      const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_QUEUE_COUNT);
      runCountdownAndRocket(
        sock,
        jid,
        count,
        ".كراش",
        "موجة كراش",
        (i) => (i === 0 ? { content: { text: CRASH_INTRO } } : { content: { text: `[${i}/${count}]\n${CRASH_BODY}` } }),
        m,
        768
      );
      return done(jid, ".كراش");
    }

    const tayarMatch = raw.match(/^\.طير(?:\s+(\d+))?$/i);
    if (tayarMatch) {
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "tayar", await getGroupMeta())) {
        return true;
      }
      const rawNum = tayarMatch[1] ? Number(tayarMatch[1]) : NaN;
      if (!Number.isFinite(rawNum) || rawNum < MIN_QUEUE_COUNT) {
        await sendFailMessage(sock, jid, m, `العدد خارج النطاق المسموح (${MIN_QUEUE_COUNT} - ${MAX_TAYAR_COUNT})`);
        return done(jid, ".طير");
      }
      const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_TAYAR_COUNT);
      sendRocketQueue(
        sock,
        jid,
        count,
        (i) => ({ content: { text: `[${i + 1}/${count}]\n${TAYAR_BODY}` } }),
        m,
        640,
        ".طير"
      );
      return done(jid, ".طير");
    }

    const rakhama100Match = raw.match(/^\.رخامهه(?:\s+(\d+))?$/i);
    if (rakhama100Match) {
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "rakhama100", await getGroupMeta())) {
        return true;
      }
      const rawNum = rakhama100Match[1] ? Number(rakhama100Match[1]) : 100;
      const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_RAKHAMA100_COUNT);
      const line = "ZAINO EL MAGAL\nرخامة\nأنا المجال";
      sendRocketQueue(
        sock,
        jid,
        count,
        (i) => ({ content: { text: `[${i + 1}/${count}]\n${line}` } }),
        m,
        640,
        ".رخامهه"
      );
      return done(jid, ".رخامهه");
    }

    const rakhamaMatch = raw.match(/^\.رخام[ةه](?:\s+(\d+))?$/i);
    if (rakhamaMatch) {
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "rakhama", await getGroupMeta())) {
        return true;
      }
      const rawNum = rakhamaMatch[1] ? Number(rakhamaMatch[1]) : 20;
      const count = clampQueueCount(rawNum, MIN_QUEUE_COUNT, MAX_RAKHAMA100_COUNT);
      const mentionJid = quoted.mentionedJid[0] || null;
      sendRocketQueue(
        sock,
        jid,
        count,
        (i) => ({
          content: {
            text: `[${i + 1}/${count}] ${i === 0 && mentionJid ? `@${jidUser(mentionJid)} ` : ""}رخامه`,
            mentions: i === 0 && mentionJid ? [mentionJid] : []
          }
        }),
        m,
        512,
        ".رخامه"
      );
      return done(jid, ".رخامه");
    }

    if (cmd === ".ستيكر" || cmd === "ستيكر") {
      if (quoted.image) {
        await sendLuxMessage(sock, jid, { text: execBanner(".ستيكر", "تحويل الصورة لملصق") }, { quoted: m });
        const buf = await downloadMediaBuffer(quoted.image, "image");
        const webp = await runFfmpegTemp(
          ["-vf", "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000"],
          buf,
          "jpg",
          "webp"
        );
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
      } else if (quoted.video) {
        await sendLuxMessage(sock, jid, { text: execBanner(".ستيكر", "تحويل الفيديو لملصق") }, { quoted: m });
        const buf = await downloadMediaBuffer(quoted.video, "video");
        const webp = await runFfmpegTemp(
          ["-t", "6", "-vf", "fps=12,scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000", "-loop", "0", "-an"],
          buf,
          "mp4",
          "webp"
        );
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
      } else {
        await sendFailMessage(sock, jid, m, "يجب عمل ريبلاي على صورة أو فيديو");
      }
      return done(jid, ".ستيكر");
    }

    if (cmd === ".ستيكر صوتي" || cmd === ".ستيكر_صوتي") {
      if (!quoted.video) {
        await sendFailMessage(sock, jid, m, "يجب عمل ريبلاي على فيديو");
        return done(jid, ".ستيكر صوتي");
      }
      await sendLuxMessage(sock, jid, { text: execBanner(".ستيكر صوتي", "ملصق متحرك + صوت") }, { quoted: m });
      const buf = await downloadMediaBuffer(quoted.video, "video");
      const webp = await runFfmpegTemp(
        ["-t", "6", "-vf", "fps=12,scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000", "-loop", "0", "-an"],
        buf,
        "mp4",
        "webp"
      );
      const ogg = await runFfmpegTemp(["-t", "10", "-vn", "-c:a", "libopus", "-b:a", "64k"], buf, "mp4", "ogg");
      try {
        await sock.sendMessage(jid, { sticker: webp, sound: ogg }, { quoted: m });
      } catch {
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
        await sock.sendMessage(jid, { audio: ogg, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
      }
      return done(jid, ".ستيكر صوتي");
    }

    if (cmd === ".ازاله خلفيه" || cmd === "ازاله خلفيه" || cmd === ".ازاله_خلفيه") {
      if (!quoted.image) {
        await sendFailMessage(sock, jid, m, "يجب عمل ريبلاي على صورة");
        return done(jid, ".ازاله خلفيه");
      }
      await sendLuxMessage(sock, jid, { text: execBanner(".ازاله خلفيه", "تفريغ الخلفية") }, { quoted: m });
      const buf = await downloadMediaBuffer(quoted.image, "image");
      const { buffer, engine } = await removeBackgroundHybrid(buf);
      await sock.sendMessage(
        jid,
        {
          document: buffer,
          mimetype: "image/png",
          fileName: "zaino-nobg.png",
          caption: decorateLuxuryText(`تمت الإزالة (${engine})`, "success")
        },
        { quoted: m }
      );
      return done(jid, ".ازاله خلفيه");
    }

    if (cmd === ".ايديت" || cmd.startsWith(".ايديت ") || cmd === "ايديت" || cmd.startsWith("ايديت ")) {
      if (!quoted.video) {
        await sendFailMessage(sock, jid, m, "يجب عمل ريبلاي على فيديو");
        return done(jid, ".ايديت");
      }
      const customCaption = raw.replace(/^\.?ايديت\s*/i, "").trim();
      await sendLuxMessage(sock, jid, { text: execBanner(".ايديت", "رفع جودة + مؤثرات + كابشن") }, { quoted: m });
      const buf = await downloadMediaBuffer(quoted.video, "video");
      const vf = [
        "scale='min(1280,iw)':-2:flags=lanczos",
        "eq=contrast=1.38:saturation=1.60:brightness=0.06:gamma=1.08",
        "curves=preset=strong_contrast",
        "unsharp=7:7:1.5:5:5:0.9",
        "vignette=PI/5"
      ].join(",");
      const edited = await runFfmpegTemp(
        ["-vf", vf, "-af", "loudnorm,bass=g=4:f=110", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-c:a", "aac", "-b:a", "192k"],
        buf,
        "mp4",
        "mp4"
      );
      const capText = customCaption ? `تم الإيديت — ${customCaption}` : "تم الإيديت بجودة عالية";
      await sock.sendMessage(jid, { video: edited, caption: decorateLuxuryText(capText, "success") }, { quoted: m });
      return done(jid, ".ايديت");
    }

    if (cmd === ".شيل" || cmd.startsWith(".شيل ") || cmd === "شيل" || cmd.startsWith("شيل ")) {
      if (!quoted.video) {
        await sendFailMessage(sock, jid, m, "يجب عمل ريبلاي على فيديو");
        return done(jid, ".شيل");
      }
      const posArg = raw.replace(/^\.?شيل\s*/i, "").trim().toLowerCase() || "auto";
      const presets = {
        tl: [{ x: 0.015, y: 0.015, w: 0.34, h: 0.14 }],
        tr: [{ x: 0.645, y: 0.015, w: 0.34, h: 0.14 }],
        bl: [{ x: 0.015, y: 0.82, w: 0.36, h: 0.16 }],
        br: [{ x: 0.625, y: 0.82, w: 0.36, h: 0.16 }],
        ml: [
          { x: 0.005, y: 0.44, w: 0.30, h: 0.13 },
          { x: 0.005, y: 0.36, w: 0.32, h: 0.16 }
        ],
        mr: [{ x: 0.66, y: 0.42, w: 0.33, h: 0.16 }]
      };

      await sendLuxMessage(sock, jid, { text: execBanner(".شيل", `إزالة العلامة (${posArg})`) }, { quoted: m });
      const buf = await downloadMediaBuffer(quoted.video, "video");

      let vidW = Number(quoted.video.width) || 576;
      let vidH = Number(quoted.video.height) || 1024;
      try {
        ensureDirs();
        const probeIn = path.join(CACHE_DIR, `probe_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`);
        await fs.promises.writeFile(probeIn, buf);
        try {
          const { stdout } = await execFileAsync(
            "ffprobe",
            ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", probeIn],
            { timeout: 15000 }
          );
          const [pw, ph] = String(stdout).trim().split("x").map(Number);
          if (pw > 0 && ph > 0) {
            vidW = pw;
            vidH = ph;
          }
        } finally {
          fs.promises.unlink(probeIn).catch(() => {});
        }
      } catch {}

      const evenW = Math.max(2, Math.floor(vidW / 2) * 2);
      const evenH = Math.max(2, Math.floor(vidH / 2) * 2);

      const clampBox = (b) => {
        const x = Math.max(1, Math.min(evenW - 4, Math.round(evenW * b.x)));
        const y = Math.max(1, Math.min(evenH - 4, Math.round(evenH * b.y)));
        const w = Math.max(2, Math.min(evenW - x - 2, Math.round(evenW * b.w)));
        const h = Math.max(2, Math.min(evenH - y - 2, Math.round(evenH * b.h)));
        return { x, y, w, h };
      };

      const buildDelogoChain = (boxes) =>
        boxes
          .map((b) => {
            const { x, y, w, h } = clampBox(b);
            return `delogo=x=${x}:y=${y}:w=${w}:h=${h}:show=0`;
          })
          .join(",");

      let cleaned;
      if (posArg === "crop") {
        const cropH = Math.max(2, Math.floor((evenH * 0.86) / 2) * 2);
        const cropY = Math.max(0, Math.floor(((evenH - cropH) / 2) / 2) * 2);
        cleaned = await runFfmpegTemp(
          [
            "-vf", `scale=${evenW}:${evenH},crop=${evenW}:${cropH}:0:${cropY},scale=${evenW}:${evenH}`,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-c:a", "copy"
          ],
          buf,
          "mp4",
          "mp4"
        );
      } else if (posArg === "cover" || posArg === "blur") {
        const box = clampBox({ x: 0.005, y: 0.45, w: 0.28, h: 0.11 });
        const vf = [
          `scale=${evenW}:${evenH}`,
          `split[base][tmp]`,
          `[tmp]crop=${box.w}:${box.h}:${box.x}:${box.y},boxblur=18:4[blur]`,
          `[base][blur]overlay=${box.x}:${box.y}`
        ].join(";");
        cleaned = await runFfmpegTemp(
          [
            "-filter_complex", vf,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-c:a", "copy"
          ],
          buf,
          "mp4",
          "mp4"
        );
      } else {
        const boxes = posArg === "auto"
          ? [...presets.ml, ...presets.tl, ...presets.tr, ...presets.bl, ...presets.br, ...presets.mr]
          : (presets[posArg] || presets.ml);

        try {
          cleaned = await runFfmpegTemp(
            [
              "-vf", `scale=${evenW}:${evenH},${buildDelogoChain(boxes)}`,
              "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
              "-c:a", "copy"
            ],
            buf,
            "mp4",
            "mp4"
          );
        } catch {
          const box = clampBox({ x: 0.005, y: 0.45, w: 0.28, h: 0.11 });
          const vf = [
            `scale=${evenW}:${evenH}`,
            `split[base][tmp]`,
            `[tmp]crop=${box.w}:${box.h}:${box.x}:${box.y},boxblur=18:4[blur]`,
            `[base][blur]overlay=${box.x}:${box.y}`
          ].join(";");
          cleaned = await runFfmpegTemp(
            [
              "-filter_complex", vf,
              "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24", "-pix_fmt", "yuv420p",
              "-c:a", "copy"
            ],
            buf,
            "mp4",
            "mp4"
          );
        }
      }

      await sock.sendMessage(jid, { video: cleaned, caption: decorateLuxuryText(`تم التنظيف (${posArg})`, "success") }, { quoted: m });
      return done(jid, ".شيل");
    }

    if (cmd.startsWith(".mp3")) {
      const url = raw.replace(/^\.mp3\s*/i, "").trim();
      if (!/^https?:\/\/\S+/i.test(url)) {
        await sendFailMessage(sock, jid, m, "الرابط غير صحيح (مثال: .mp3 <الرابط>)");
        return done(jid, ".mp3");
      }
      let fullPath = null;
      try {
        await sendLuxMessage(sock, jid, { text: execBanner(".mp3", "تحميل الصوت") }, { quoted: m });
        fullPath = await downloadWithYtDlp(url, true);
        await sock.sendMessage(jid, { audio: fs.readFileSync(fullPath), mimetype: "audio/mpeg", ptt: false }, { quoted: m });
      } finally {
        if (fullPath) {
          try { fs.unlinkSync(fullPath); } catch {}
        }
      }
      return done(jid, ".mp3");
    }

    if (cmd.startsWith(".رابط") || cmd.startsWith("رابط ")) {
      const url = raw.replace(/^\.?رابط\s*/i, "").trim();
      if (!/^https?:\/\/\S+/i.test(url)) {
        await sendFailMessage(sock, jid, m, "الرابط غير صحيح (مثال: .رابط <الرابط>)");
        return done(jid, ".رابط");
      }
      let fullPath = null;
      try {
        await sendLuxMessage(sock, jid, { text: execBanner(".رابط", "تحميل الفيديو") }, { quoted: m });
        fullPath = await downloadWithYtDlp(url, false);
        if (fs.statSync(fullPath).size > 60 * 1024 * 1024) {
          await sendFailMessage(sock, jid, m, "حجم الفيديو أكبر من 60MB");
          return done(jid, ".رابط_too_big");
        }
        await sock.sendMessage(
          jid,
          { video: fs.readFileSync(fullPath), mimetype: "video/mp4", caption: decorateLuxuryText("تم التحميل", "success") },
          { quoted: m }
        );
      } finally {
        if (fullPath) {
          try { fs.unlinkSync(fullPath); } catch {}
        }
      }
      return done(jid, ".رابط");
    }

    if (cmd.startsWith(".بحث") || cmd.startsWith("بحث ")) {
      const qText = raw.replace(/^\.?بحث\s*/i, "").trim();
      if (!qText) {
        await sendFailMessage(sock, jid, m, "لم تكتب كلمة البحث بعد الأمر");
        return done(jid, ".بحث");
      }
      const result = await searchWeb(qText);
      await sendLuxMessage(sock, jid, { text: result }, { quoted: m });
      return done(jid, ".بحث");
    }

    if (cmd.startsWith(".زكرني") || cmd.startsWith("زكرني ")) {
      const rest = raw.replace(/^\.?زكرني\s*/i, "").trim();
      const parsed = parseReminderDelayMs(rest);
      if (!parsed) {
        await sendFailMessage(sock, jid, m, "صيغة الوقت غير صحيحة (مثال: .زكرني 5د راجع)");
        return done(jid, ".زكرني");
      }
      const msgBody = rest
        .replace(/^الساعة\s+\d{1,2}(?::\d{2})?\s*/i, "")
        .replace(/^\d+\s*(s|m|h|ث|د|س)\s*/i, "")
        .trim() || "تذكير!";
      setTimeout(async () => {
        try {
          await sendLuxMessage(sock, jid, {
            text: `تذكير (${parsed.label}) لـ @${jidUser(sender)}\n${msgBody}`,
            mentions: [sender]
          });
        } catch {}
      }, Math.min(parsed.delayMs, 24 * 60 * 60 * 1000));
      await sendLuxMessage(sock, jid, { text: `تم الضبط (${parsed.label})` }, { quoted: m });
      return done(jid, ".زكرني");
    }

    if (cmd === ".استرجاع فيديو" || cmd === ".استرجاع_فيديو" || cmd === "استرجاع فيديو") {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".استرجاع_فيديو");
      }
      const chatList = data.videos[jid] || [];
      const allList = [...chatList, ...Object.values(data.videos || {}).flat()];
      const scored = allList
        .filter(Boolean)
        .map((item) => {
          let score = 0;
          if (quoted.stanzaId && item.id === quoted.stanzaId) score += 100;
          if (quoted.participant && item.sender === quoted.participant) score += 40;
          if (item.deleted) score += 25;
          if (chatList.some((c) => c?.id === item.id)) score += 15;
          return { item, score };
        })
        .sort((a, b) => b.score - a.score || (b.item?.ts || 0) - (a.item?.ts || 0));

      let chosen = null;
      let vidBuf = null;
      for (const entry of scored) {
        const buf = readCachedMediaBuffer(entry.item);
        if (buf?.length) {
          chosen = entry.item;
          vidBuf = buf;
          break;
        }
      }

      if (!vidBuf && quoted.video) {
        try {
          vidBuf = await downloadMediaBuffer(quoted.video, "video");
          if (vidBuf?.length) {
            ensureDirs();
            const fallbackId = quoted.stanzaId || `rec_${Date.now()}`;
            const fp = path.join(CACHE_DIR, `${fallbackId}.mp4`);
            cacheMediaBuffer(fp, vidBuf, fallbackId);
            await fs.promises.writeFile(fp, vidBuf).catch(() => {});
            chosen = { id: fallbackId, filePath: fp, mimetype: quoted.video.mimetype || "video/mp4" };
          }
        } catch {}
      }

      if (!vidBuf) {
        const diskVid = findDiskMediaByExt([".mp4"]);
        if (diskVid) {
          vidBuf = readCachedMediaBuffer(diskVid.fp);
          chosen = { id: path.basename(diskVid.fp, ".mp4"), filePath: diskVid.fp, mimetype: "video/mp4" };
        }
      }

      if (!vidBuf) {
        await sendFailMessage(sock, jid, m, "لا يوجد فيديو محفوظ في الكاش أو القرص");
        return done(jid, ".استرجاع فيديو");
      }

      const secInfo = chosen?.seconds ? `• المدة: ${chosen.seconds}s` : "• المدة: غير محددة";
      await sock.sendMessage(
        jid,
        {
          video: vidBuf,
          mimetype: chosen?.mimetype || "video/mp4",
          caption: buildSingleRecoveryMessage("الفيديو", [secInfo])
        },
        { quoted: m }
      );
      return done(jid, ".استرجاع فيديو");
    }

    if (cmd === ".استرجاع_صوره" || cmd === ".استرجاع صوره") {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".استرجاع_صوره");
      }
      const imgs = data.images[jid] || [];
      const chosen = (quoted.stanzaId ? imgs.find((x) => x.id === quoted.stanzaId) : null) || imgs.find((x) => readCachedMediaBuffer(x));
      const imgBuf = readCachedMediaBuffer(chosen);
      if (!imgBuf) {
        await sendFailMessage(sock, jid, m, "لا توجد صور محفوظة في الكاش");
        return done(jid, ".استرجاع_صوره");
      }
      await sock.sendMessage(
        jid,
        {
          image: imgBuf,
          caption: buildSingleRecoveryMessage("الصورة", [`• المرسل: ${jidUser(chosen?.sender || jid)}`])
        },
        { quoted: m }
      );
      return done(jid, ".استرجاع_صوره");
    }

    if (cmd === ".ai" || cmd.startsWith(".ai ")) {
      const question = raw.replace(/^\.ai\s*/i, "").trim();
      if (!question) {
        await sendFailMessage(sock, jid, m, "لم تكتب سؤالك بعد .ai");
        return done(jid, ".ai");
      }
      const reply = await askGroq(question);
      await sendLuxMessage(sock, jid, { text: reply.slice(0, 3500) }, { quoted: m });
      return done(jid, ".ai");
    }

    if (cmd === ".ممنوع") {
      const letter = pick(FORBIDDEN_LETTERS);
      forbiddenGames.set(jid, { letter, expiresAt: Date.now() + 60_000, strikes: {} });
      await sendLuxMessage(sock, jid, { text: `ممنوع حرف *(${letter})* لمدة 60 ثانية` }, { quoted: m });
      return done(jid, ".ممنوع");
    }

    const fg = forbiddenGames.get(jid);
    if (fg && !raw.startsWith(".") && !senderIsDev) {
      if (fg.expiresAt <= Date.now()) {
        forbiddenGames.delete(jid);
      } else if (raw.includes(fg.letter)) {
        fg.strikes[sender] = (fg.strikes[sender] || 0) + 1;
        data.points[sender] = Math.max(0, (data.points[sender] || 0) - 2);
        saveData(data);
        await sendLuxMessage(
          sock,
          jid,
          { text: `@${jidUser(sender)} كتب *(${fg.letter})* (-2)`, mentions: [sender] },
          { quoted: m }
        );
        return done(jid, "forbidden_strike");
      }
    }

    if (cmd === ".فيلم" || cmd === ".مين_قالها") {
      const item = pick(MOVIE_BANK);
      movieGames.set(jid, { answer: item.answer, expiresAt: Date.now() + 60_000 });
      await sendLuxMessage(sock, jid, { text: `خمن خلال 60 ثانية:\n"${item.clue}"` }, { quoted: m });
      return done(jid, ".فيلم");
    }

    const mv = movieGames.get(jid);
    if (mv && mv.expiresAt > Date.now() && raw.includes(mv.answer)) {
      movieGames.delete(jid);
      data.points[sender] = (data.points[sender] || 0) + 6;
      saveData(data);
      await sendLuxMessage(
        sock,
        jid,
        { text: `صح يا @${jidUser(sender)}! *${mv.answer}* (+6)`, mentions: [sender] },
        { quoted: m }
      );
      return done(jid, "movie_win");
    }

    if (cmd === ".مافيا" && isGroup) {
      const meta = await getGroupMeta();
      const pool = (meta?.participants || [])
        .map((p) => jidStr(p.id || p))
        .filter((id) => id && !isProtectedDeveloper(id, cleanPhone, meta) && id !== jidStr(sock.user?.id));
      if (pool.length < 3) {
        await sendFailMessage(sock, jid, m, "عدد الأعضاء المتاحين أقل من 3");
        return done(jid, ".مافيا");
      }
      const suspects = pool.sort(() => Math.random() - 0.5).slice(0, Math.min(4, pool.length));
      const killer = pick(suspects);
      mafiaGames.set(jid, { suspects, killer, votes: {}, expiresAt: Date.now() + 60_000 });
      await sendLuxMessage(
        sock,
        jid,
        {
          text: `مافيا — \`.تصويت 1..${suspects.length}\`\n${suspects.map((id, i) => `${i + 1}- @${jidUser(id)}`).join("\n")}`,
          mentions: suspects
        },
        { quoted: m }
      );
      return done(jid, ".مافيا");
    }

    const voteMatch = raw.match(/^\.تصويت\s+([1-9])$/);
    if (voteMatch && mafiaGames.has(jid)) {
      const mg = mafiaGames.get(jid);
      if (mg.expiresAt <= Date.now()) {
        mafiaGames.delete(jid);
        await sendFailMessage(sock, jid, m, "انتهى وقت التصويت");
        return done(jid, "mafia_exp");
      }
      const picked = mg.suspects[Number(voteMatch[1]) - 1];
      if (!picked) {
        await sendFailMessage(sock, jid, m, "رقم المشتبه به غير صحيح");
        return done(jid, "mafia_bad");
      }
      mg.votes[sender] = picked;
      const tally = {};
      for (const v of Object.values(mg.votes)) {
        tally[v] = (tally[v] || 0) + 1;
      }
      const topTarget = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (Object.keys(mg.votes).length >= Math.min(3, mg.suspects.length)) {
        mafiaGames.delete(jid);
        if (topTarget === mg.killer) {
          data.points[sender] = (data.points[sender] || 0) + 8;
          saveData(data);
          await sendLuxMessage(sock, jid, { text: `كشفتوا القاتل! @${jidUser(mg.killer)} (+8)`, mentions: [mg.killer, sender] }, { quoted: m });
          return done(jid, "mafia_caught");
        }
        data.points[mg.killer] = (data.points[mg.killer] || 0) + 10;
        saveData(data);
        await sendLuxMessage(sock, jid, { text: `المافيا كسبت! @${jidUser(mg.killer)} (+10)`, mentions: [mg.killer] }, { quoted: m });
        return done(jid, "mafia_won");
      }
      await sendLuxMessage(sock, jid, { text: "تم تسجيل صوتك." }, { quoted: m });
      return done(jid, "mafia_voted");
    }

    if (cmd.startsWith(".غاره")) {
      if (!quotedTarget || quotedTarget === sender) {
        await sendFailMessage(sock, jid, m, "يجب منشن أو ريبلاي على شخص آخر");
        return done(jid, ".غاره");
      }
      if (isProtectedDeveloper(quotedTarget, cleanPhone, await getGroupMeta())) {
        await sendFailMessage(sock, jid, m, "لا يمكن شن غارة على المطورين");
        return done(jid, ".غاره_dev");
      }
      const win = Math.random() < 0.5;
      const targetBank = data.bank[quotedTarget] || 0;
      if (win && targetBank > 0) {
        const loot = Math.max(1, Math.min(15, Math.floor(targetBank * 0.2)));
        data.bank[quotedTarget] -= loot;
        data.points[sender] = (data.points[sender] || 0) + loot;
        saveData(data);
        await sendLuxMessage(sock, jid, { text: `غارة ناجحة! سحبت ${loot} من @${jidUser(quotedTarget)}`, mentions: [quotedTarget] }, { quoted: m });
        return done(jid, ".غاره_win");
      }
      const fine = Math.min(data.points[sender] || 0, 6);
      data.points[sender] = (data.points[sender] || 0) - fine;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `اتقفشت! خسرت ${fine}.`, mentions: [sender] }, { quoted: m });
      return done(jid, ".غاره_fail");
    }

    if (cmd.startsWith(".مبارزه") || cmd.startsWith(".مبارزة")) {
      if (!quotedTarget || quotedTarget === sender) {
        await sendFailMessage(sock, jid, m, "يجب منشن الخصم (مثال: .مبارزه @شخص 10)");
        return done(jid, ".مبارزه");
      }
      const bet = Math.max(0, Math.min(50, Number((raw.match(/\d+/) || [])[0] || 5)));
      if ((data.points[sender] || 0) < bet) {
        await sendFailMessage(sock, jid, m, "رصيد نقاطك غير كافٍ للرهان");
        return done(jid, ".مبارزه_low");
      }
      duels.set(`${jid}:${quotedTarget}`, {
        jid,
        challenger: sender,
        opponent: quotedTarget,
        bet,
        state: "pending",
        hp: { [sender]: 100, [quotedTarget]: 100 },
        expiresAt: Date.now() + 60_000
      });
      await sendLuxMessage(
        sock,
        jid,
        { text: `@${jidUser(sender)} تحدى @${jidUser(quotedTarget)} (${bet}) — \`.قبول\` / \`.رفض\``, mentions: [sender, quotedTarget] },
        { quoted: m }
      );
      return done(jid, ".مبارزه_sent");
    }

    if (cmd === ".رفض" && duels.has(`${jid}:${sender}`)) {
      duels.delete(`${jid}:${sender}`);
      await sendLuxMessage(sock, jid, { text: "تم الرفض." }, { quoted: m });
      return done(jid, ".رفض");
    }

    if (cmd === ".قبول" && duels.has(`${jid}:${sender}`)) {
      const d = duels.get(`${jid}:${sender}`);
      if (d.expiresAt <= Date.now()) {
        duels.delete(`${jid}:${sender}`);
        await sendFailMessage(sock, jid, m, "انتهت مهلة قبول التحدي");
        return done(jid, ".قبول_exp");
      }
      d.state = "active";
      d.turn = d.challenger;
      await sendLuxMessage(
        sock,
        jid,
        { text: `بدأت المبارزة! دور @${jidUser(d.turn)} — \`.ضرب\` / \`.مراوغه\``, mentions: [d.challenger, d.opponent] },
        { quoted: m }
      );
      return done(jid, ".قبول");
    }

    const activeDuel = Array.from(duels.values()).find(
      (d) => d.jid === jid && d.state === "active" && (d.challenger === sender || d.opponent === sender)
    );
    if (activeDuel && (cmd === ".ضرب" || cmd === ".مراوغه")) {
      if (activeDuel.turn !== sender) {
        await sendFailMessage(sock, jid, m, "ليس دورك الآن في المبارزة");
        return done(jid, "duel_turn");
      }
      const defender = sender === activeDuel.challenger ? activeDuel.opponent : activeDuel.challenger;
      let line = "";
      if (cmd === ".مراوغه") {
        activeDuel.dodging = sender;
        line = `@${jidUser(sender)} راوغ.`;
      } else {
        const dodged = activeDuel.dodging === defender && Math.random() < 0.65;
        activeDuel.dodging = null;
        if (dodged) {
          line = `@${jidUser(defender)} راوغ.`;
        } else {
          const dmg = 20 + Math.floor(Math.random() * 25);
          activeDuel.hp[defender] = Math.max(0, activeDuel.hp[defender] - dmg);
          line = `@${jidUser(sender)} ضرب @${jidUser(defender)} (-${dmg})`;
        }
      }
      if (activeDuel.hp[defender] <= 0) {
        duels.delete(`${jid}:${activeDuel.opponent}`);
        if (activeDuel.bet > 0) {
          data.points[defender] = Math.max(0, (data.points[defender] || 0) - activeDuel.bet);
          data.points[sender] = (data.points[sender] || 0) + activeDuel.bet;
          saveData(data);
        }
        await sendLuxMessage(
          sock,
          jid,
          { text: `${line}\nالفائز: @${jidUser(sender)} (+${activeDuel.bet})`, mentions: [sender, defender] },
          { quoted: m }
        );
        return done(jid, "duel_win");
      }
      activeDuel.turn = defender;
      await sendLuxMessage(
        sock,
        jid,
        { text: `${line}\nHP: ${activeDuel.hp[activeDuel.challenger]} | ${activeDuel.hp[activeDuel.opponent]} — @${jidUser(defender)}`, mentions: [defender] },
        { quoted: m }
      );
      return done(jid, "duel_hit");
    }

    if (cmd.startsWith(".روليت_روسي")) {
      if (!quotedTarget || quotedTarget === sender) {
        await sendFailMessage(sock, jid, m, "يجب منشن الخصم");
        return done(jid, ".روليت_روسي");
      }
      const loser = Math.random() < 0.5 ? sender : quotedTarget;
      const winner = loser === sender ? quotedTarget : sender;
      data.points[winner] = (data.points[winner] || 0) + 5;
      data.points[loser] = Math.max(0, (data.points[loser] || 0) - 5);
      saveData(data);
      await sendLuxMessage(
        sock,
        jid,
        { text: `@${jidUser(loser)} خسر 5 — مبروك @${jidUser(winner)} (+5)`, mentions: [loser, winner] },
        { quoted: m }
      );
      return done(jid, ".روليت_روسي");
    }

    if (cmd.startsWith(".رهان_نرد")) {
      if (!quotedTarget || quotedTarget === sender) {
        await sendFailMessage(sock, jid, m, "يجب منشن الخصم");
        return done(jid, ".رهان_نرد");
      }
      const bet = Math.max(1, Math.min(50, Number((raw.match(/\d+/) || [])[0] || 5)));
      const r1 = 1 + Math.floor(Math.random() * 6);
      const r2 = 1 + Math.floor(Math.random() * 6);
      if (r1 === r2) {
        await sendLuxMessage(sock, jid, { text: `تعادل (${r1} vs ${r2})` }, { quoted: m });
        return done(jid, ".رهان_نرد_draw");
      }
      const win = r1 > r2 ? sender : quotedTarget;
      const lose = r1 > r2 ? quotedTarget : sender;
      data.points[win] = (data.points[win] || 0) + bet;
      data.points[lose] = Math.max(0, (data.points[lose] || 0) - bet);
      saveData(data);
      await sendLuxMessage(
        sock,
        jid,
        { text: `(${r1} vs ${r2}) — كسب @${jidUser(win)} (+${bet})`, mentions: [win, lose] },
        { quoted: m }
      );
      return done(jid, ".رهان_نرد");
    }

    if (cmd === ".بروفايلي" || cmd === ".نظام") {
      await sendLuxMessage(
        sock,
        jid,
        { text: `النقاط: ${data.points[sender] || 0}\nالبنك: ${data.bank[sender] || 0}\nالدرع: ${data.shields[sender] ? "مفعّل" : "غير مفعّل"}` },
        { quoted: m }
      );
      return done(jid, cmd);
    }

    if (cmd === ".مكافاه") {
      data.points[sender] = (data.points[sender] || 0) + 5;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `+5 نقط! رصيدك: ${data.points[sender]}` }, { quoted: m });
      return done(jid, ".مكافاه");
    }

    if (cmd === ".بنك") {
      const p = data.points[sender] || 0;
      data.bank[sender] = (data.bank[sender] || 0) + p;
      data.points[sender] = 0;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `تم الإيداع! البنك: ${data.bank[sender]}` }, { quoted: m });
      return done(jid, ".بنك");
    }

    if (cmd.startsWith(".تحويل")) {
      const amount = Number((raw.match(/\d+/) || [])[0] || 0);
      if (!quotedTarget || amount <= 0 || (data.points[sender] || 0) < amount) {
        await sendFailMessage(sock, jid, m, "تأكد من منشن الشخص وكفاية النقاط (مثال: .تحويل @شخص 5)");
        return done(jid, ".تحويل");
      }
      data.points[sender] -= amount;
      data.points[quotedTarget] = (data.points[quotedTarget] || 0) + amount;
      saveData(data);
      await sendLuxMessage(
        sock,
        jid,
        { text: `تم تحويل ${amount} إلى @${jidUser(quotedTarget)}`, mentions: [quotedTarget] },
        { quoted: m }
      );
      return done(jid, ".تحويل");
    }

    if (cmd === ".توب") {
      const top = Object.entries(data.points).sort((a, b) => b[1] - a[1]).slice(0, 5);
      await sendLuxMessage(
        sock,
        jid,
        { text: `التوب\n${top.map(([u, p], i) => `${i + 1}- @${jidUser(u)} — ${p}`).join("\n") || "لا يوجد"}`, mentions: top.map(([u]) => u) },
        { quoted: m }
      );
      return done(jid, ".توب");
    }

    if (cmd === ".درع") {
      data.shields[sender] = true;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "تم تفعيل الدرع." }, { quoted: m });
      return done(jid, ".درع");
    }

    if (cmd === ".سرقه") {
      if (!quotedTarget || quotedTarget === sender) {
        await sendFailMessage(sock, jid, m, "يجب منشن أو ريبلاي على شخص آخر");
        return done(jid, ".سرقه");
      }
      if (isProtectedDeveloper(quotedTarget, cleanPhone, await getGroupMeta())) {
        await sendFailMessage(sock, jid, m, "لا يمكن السرقة من المطورين");
        return done(jid, ".سرقه_dev");
      }
      if (data.shields[quotedTarget]) {
        data.shields[quotedTarget] = false;
        saveData(data);
        await sendLuxMessage(sock, jid, { text: "الدرع صد السرقة." }, { quoted: m });
        return done(jid, ".سرقه_shield");
      }
      const stolen = Math.min(data.points[quotedTarget] || 0, 5);
      data.points[quotedTarget] = (data.points[quotedTarget] || 0) - stolen;
      data.points[sender] = (data.points[sender] || 0) + stolen;
      saveData(data);
      await sendLuxMessage(
        sock,
        jid,
        { text: `سرقت ${stolen} من @${jidUser(quotedTarget)}`, mentions: [quotedTarget] },
        { quoted: m }
      );
      return done(jid, ".سرقه");
    }

    if (["منشن", ".منشن"].includes(cmd)) {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, "منشن");
      }
      const meta = await getGroupMeta();
      const mentions = (meta?.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean);
      const listText = mentions.map((id, i) => `${i + 1}- @${jidUser(id)}`).join("\n");
      await sendLuxMessage(sock, jid, { text: `منشن\n${listText}`, mentions }, { quoted: m });
      return done(jid, "منشن");
    }

    // ── نظام التحذيرات (10 تحذيرات ثم كتم دقيقتين) ──
    if (cmd === ".تحذير" || cmd.startsWith(".تحذير ") || cmd === ".تحذيرات" || cmd.startsWith(".تحذيرات ")) {
      if (!isGroup || !quotedTarget) {
        await sendFailMessage(sock, jid, m, "الأمر للجروبات ولازم تعمل منشن أو ريبلاي للشخص");
        return done(jid, ".تحذير");
      }
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "warn", await getGroupMeta())) {
        return true;
      }
      data.warnings = data.warnings || {};
      const wKey = `${jid}:${quotedTarget}`;
      const count = (data.warnings[wKey] || 0) + 1;
      const ordinals = ["", "أول", "ثاني", "ثالث", "رابع", "خامس", "سادس", "سابع", "ثامن", "تاسع", "عاشر"];
      const ordText = ordinals[count] || String(count);

      if (count >= 10) {
        data.warnings[wKey] = 0;
        data.tempMuted = data.tempMuted || {};
        data.tempMuted[wKey] = Date.now() + 2 * 60 * 1000;
        saveData(data);
        await sendLuxMessage(
          sock,
          jid,
          {
            text: `⚠️ تحذيــــر ${ordText} ليك يا @${jidUser(quotedTarget)}
التحذير العاشر ب زعله 🩸
🔇 تم كتمك لمدة دقيقتين!`,
            mentions: [quotedTarget]
          },
          { quoted: m }
        );
      } else {
        data.warnings[wKey] = count;
        saveData(data);
        await sendLuxMessage(
          sock,
          jid,
          {
            text: `⚠️ تحذيــــر ${ordText} ليك يا @${jidUser(quotedTarget)} (${count}/10)
التحذير العاشر ب زعله 🩸`,
            mentions: [quotedTarget]
          },
          { quoted: m }
        );
      }
      return done(jid, ".تحذير");
    }

    if (cmd === ".فك تحذير" || cmd.startsWith(".فك تحذير ")) {
      if (!isGroup || !quotedTarget) {
        await sendFailMessage(sock, jid, m, "الأمر للجروبات ولازم تعمل منشن أو ريبلاي للشخص");
        return done(jid, ".فك تحذير");
      }
      data.warnings = data.warnings || {};
      const wKey = `${jid}:${quotedTarget}`;
      data.warnings[wKey] = 0;
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `✅ تم تصفير تحذيرات @${jidUser(quotedTarget)}`, mentions: [quotedTarget] }, { quoted: m });
      return done(jid, ".فك تحذير");
    }

    // ── منع الكلمات في الجروب ──
    if (cmd.startsWith(".منع كلمه") || cmd.startsWith(".منع كلمة")) {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".منع كلمه");
      }
      const word = raw.replace(/^\.?منع\s+كلم[ةه]\s*/i, "").trim();
      if (!word) {
        await sendFailMessage(sock, jid, m, "اكتب الكلمة بعد الأمر (مثال: .منع كلمه سبام)");
        return done(jid, ".منع كلمه");
      }
      data.bannedWords = data.bannedWords || {};
      data.bannedWords[jid] = Array.isArray(data.bannedWords[jid]) ? data.bannedWords[jid] : [];
      if (!data.bannedWords[jid].includes(word)) {
        data.bannedWords[jid].push(word);
        saveData(data);
      }
      await sendLuxMessage(sock, jid, { text: `🚫 تم منع كلمة: *${word}* في الجروب.` }, { quoted: m });
      return done(jid, ".منع كلمه");
    }

    if (cmd.startsWith(".السماح بكلمه") || cmd.startsWith(".السماح بكلمة")) {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".السماح بكلمه");
      }
      const word = raw.replace(/^\.?السماح\s+بكلم[ةه]\s*/i, "").trim();
      data.bannedWords = data.bannedWords || {};
      data.bannedWords[jid] = (data.bannedWords[jid] || []).filter((w) => w !== word);
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `✅ تم السماح بكلمة: *${word}*` }, { quoted: m });
      return done(jid, ".السماح بكلمه");
    }

    if (cmd === ".الكلمات الممنوعه" || cmd === ".الكلمات الممنوعة") {
      const list = (data.bannedWords && data.bannedWords[jid]) || [];
      await sendLuxMessage(
        sock,
        jid,
        { text: list.length ? `📋 الكلمات الممنوعة:\n${list.map((w, i) => `${i + 1}- ${w}`).join("\n")}` : "لا توجد كلمات ممنوعة في هذا الجروب." },
        { quoted: m }
      );
      return done(jid, ".الكلمات الممنوعه");
    }

    if ([".برا", "برا", ".طرد", "طرد"].includes(cmd)) {
      if (!isGroup || !quotedTarget) {
        await sendFailMessage(sock, jid, m, "الأمر للجروبات ويجب عمل ريبلاي على الشخص");
        return done(jid, ".برا");
      }
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "kick", await getGroupMeta())) {
        return true;
      }
      await sock.groupParticipantsUpdate(jid, [quotedTarget], "remove");
      await sendLuxMessage(sock, jid, { text: "تم الطرد." }, { quoted: m });
      return done(jid, ".برا");
    }

    if ([".كتم", "كتم"].includes(cmd)) {
      if (!isGroup || !quotedTarget) {
        await sendFailMessage(sock, jid, m, "الأمر للجروبات ويجب عمل ريبلاي أو منشن أو رقم الشخص");
        return done(jid, ".كتم");
      }
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "mute", await getGroupMeta())) {
        return true;
      }
      mutedSet.add(`${jid}:${quotedTarget}`);
      data.muted = Array.from(mutedSet);
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `تم كتم @${jidUser(quotedTarget)}`, mentions: [quotedTarget] }, { quoted: m });
      return done(jid, ".كتم");
    }

    if (cmd === ".فك كتم" || cmd.startsWith(".فك كتم ") || cmd === ".الغاء_كتم" || cmd === "فك الكتم") {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".فك كتم");
      }
      if (/الكل|الجميع/i.test(raw)) {
        data.muted = (data.muted || []).filter((entry) => !entry.startsWith(`${jid}:`));
        saveData(data);
        await sendLuxMessage(sock, jid, { text: "🔊 تم فك الكتم عن الجميع في الجروب." }, { quoted: m });
        return done(jid, ".فك كتم الكل");
      }
      if (!quotedTarget) {
        await sendFailMessage(sock, jid, m, "اعمل منشن أو ريبلاي أو اكتب رقم الشخص المراد فك كتمه");
        return done(jid, ".فك كتم");
      }
      mutedSet.delete(`${jid}:${quotedTarget}`);
      data.muted = Array.from(mutedSet);
      saveData(data);
      await sendLuxMessage(sock, jid, { text: `🔊 تم فك الكتم عن @${jidUser(quotedTarget)}`, mentions: [quotedTarget] }, { quoted: m });
      return done(jid, ".الغاء_كتم");
    }

    if ([".رول", "ترقية", ".ترقية"].includes(cmd)) {
      if (!isGroup || !quotedTarget) {
        await sendFailMessage(sock, jid, m, "الأمر للجروبات ويجب عمل ريبلاي على الشخص");
        return done(jid, ".رول");
      }
      await sock.groupParticipantsUpdate(jid, [quotedTarget], "promote");
      await sendLuxMessage(sock, jid, { text: "تمت الترقية." }, { quoted: m });
      return done(jid, ".رول");
    }

    if ([".خفض", "خفض", ".تنزيل", "تنزيل"].includes(cmd)) {
      if (!isGroup || !quotedTarget) {
        await sendFailMessage(sock, jid, m, "الأمر للجروبات ويجب عمل ريبلاي على الشخص");
        return done(jid, ".خفض");
      }
      if (await guardAgainstDevelopers(sock, jid, m, quoted, cleanPhone, isGroup, "demote", await getGroupMeta())) {
        return true;
      }
      await sock.groupParticipantsUpdate(jid, [quotedTarget], "demote");
      await sendLuxMessage(sock, jid, { text: "تم الخفض." }, { quoted: m });
      return done(jid, ".خفض");
    }

    if ([".قفل_الجروب", "قفل الجروب"].includes(cmd)) {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".قفل_الجروب");
      }
      await sock.groupSettingUpdate(jid, "announcement");
      await sendLuxMessage(sock, jid, { text: "تم القفل." }, { quoted: m });
      return done(jid, ".قفل_الجروب");
    }

    if ([".فتح_الجروب", "فتح الجروب"].includes(cmd)) {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".فتح_الجروب");
      }
      await sock.groupSettingUpdate(jid, "not_announcement");
      await sendLuxMessage(sock, jid, { text: "تم الفتح." }, { quoted: m });
      return done(jid, ".فتح_الجروب");
    }

    if ([".ترحيب", "ترحيب"].includes(cmd)) {
      data.welcome[jid] = { ...(data.welcome[jid] || {}), welcome: true };
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "تم تفعيل الترحيب." }, { quoted: m });
      return done(jid, ".ترحيب");
    }

    if ([".وداع", "وداع"].includes(cmd)) {
      data.welcome[jid] = { ...(data.welcome[jid] || {}), goodbye: true };
      saveData(data);
      await sendLuxMessage(sock, jid, { text: "تم تفعيل الوداع." }, { quoted: m });
      return done(jid, ".وداع");
    }

    if ([".زرف", "زرف"].includes(cmd)) {
      if (!isGroup) {
        await sendFailMessage(sock, jid, m, "الأمر مخصص للجروبات فقط");
        return done(jid, ".زرف");
      }
      const meta = await getGroupMeta();
      const botId = jidUser(sock.user?.id) || cleanPhone;
      const toRemove = (meta?.participants || [])
        .map((p) => jidStr(p.id || p))
        .filter(
          (id) =>
            id &&
            !id.includes(botId) &&
            !isSelfUser(m, id, cleanPhone) &&
            !isProtectedDeveloper(id, cleanPhone, meta)
        );
      for (let i = 0; i < toRemove.length; i += 6) {
        await Promise.allSettled(
          toRemove.slice(i, i + 6).map((id) => sock.groupParticipantsUpdate(jid, [id], "remove"))
        );
      }
      await sendLuxMessage(sock, jid, { text: "تم التنظيف." }, { quoted: m });
      return done(jid, ".زرف");
    }

    const inqKey = `${jid}:${sender}`;
    if (inquiryWaiting.get(inqKey)) {
      inquiryWaiting.delete(inqKey);
      await sendLuxMessage(sock, jid, { text: "معرفش." }, { quoted: m });
      return done(jid, "inq_reply");
    }

    if ([".استفسار", "استفسار"].includes(cmd)) {
      inquiryWaiting.set(inqKey, true);
      await sendLuxMessage(sock, jid, { text: "عايز إيه؟" }, { quoted: m });
      return done(jid, ".استفسار");
    }

    if (cmd === ".بوت") {
      await sock.sendMessage(jid, { text: BOT_SINGLE_REPLY }, { quoted: m });
      return done(jid, ".بوت");
    }

    if ([".رشقق", "رشقق"].includes(cmd)) {
      await Promise.allSettled(
        Array(10).fill("⚡").map((e) => sock.sendMessage(jid, { react: { text: e, key: m.key } }))
      );
      return done(jid, ".رشقق");
    }

    if ([".رشق", "رشق"].includes(cmd)) {
      const emojis = ["👑", "⚡", "⏳️", "⌛️"];
      await Promise.allSettled(
        emojis.map((e) => sock.sendMessage(jid, { react: { text: e, key: m.key } }))
      );
      return done(jid, ".رشق");
    }

    if (cmd === "ping") {
      await sendLuxMessage(sock, jid, { text: "شغال." }, { quoted: m });
      return done(jid, "ping");
    }

    if (cmd === "معلومات") {
      await sendLuxMessage(sock, jid, { text: "البوت شغال على " + cleanPhone }, { quoted: m });
      return done(jid, "معلومات");
    }

    if ([".نور_عيوني", "نور_عيوني", "نور عيني", ".نور عيني"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "يا رينو." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".زين_بيحب_رينو", "زين_بيحب_رينو"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "تمام." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".بحبك_اوي_يرنودتي") {
      await sendLuxMessage(sock, jid, { text: "تمام." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".بحبك", "بحبك"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "وأنا كمان." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".مش_بحبك", "مش بحبك"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "تمام." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".زهقان", "زهقان"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "قول." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".مجال", "مجال"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "مجال." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".زينو", "زينو"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "خط أحمر." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".عمك", "عمك"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "خط أحمر." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".نكته", "نكته"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: pick(JOKES) }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".انصحني", "انصحني"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: pick(ADVICE) }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".ديني", "ديني"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: pick(RELIGIOUS) }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".رعب", "رعب"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: pick(HORROR) }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".لو_خيروك", "لو_خيروك"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: pick(WOULD_YOU_RATHER) }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".لعبه_اسئله", "لعبه_اسئله"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: pick(TRUTH_QUESTIONS) }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".فضيحه", "فضيحه"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `@${jidUser(target)}: ${pick(SCANDALS)}`, mentions: [target] }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".تحقيق", "تحقيق"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `تحقيق مع @${jidUser(target)}`, mentions: [target] }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".تنبؤ", "تنبؤ"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "قريب." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".خمن_عمري", "خمن_عمري"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `${18 + Math.floor(Math.random() * 12)} سنة.` }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".حظك", "حظك"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `${Math.floor(Math.random() * 101)}%` }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".حب", "حب"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `${Math.floor(Math.random() * 101)}%` }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".تعاف", "تعاف"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "7/20." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".لوح", "لوح"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: "معتمد." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".جلسات", "جلسات"].includes(cmd)) {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".جلسات");
      }
      const sessionsList = Array.from(activeSessions).join(", ") || cleanPhone || "-";
      await sendLuxMessage(sock, jid, { text: "الجلسات النشطة (مطور): " + sessionsList }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".صوت", "صوت"].includes(cmd)) {
      if (fs.existsSync(AUDIO_LAUGH)) {
        await sock.sendMessage(jid, { audio: fs.readFileSync(AUDIO_LAUGH), mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
      } else {
        await sendLuxMessage(sock, jid, { text: "ههههههه" }, { quoted: m });
      }
      return done(jid, cmd);
    }

    if ([".طلقي", "طلقي"].includes(cmd)) {
      marriageMap.delete(sender);
      await sendLuxMessage(sock, jid, { text: "تم." }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".مراتي", "مراتي"].includes(cmd)) {
      const p = jidStr(marriageMap.get(sender));
      await sendLuxMessage(sock, jid, { text: p ? `@${jidUser(p)}` : "لا يوجد", mentions: p ? [p] : [] }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".اظهار_رقم", "اظهار_رقم"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `الرقم: ${jidUser(target)}` }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".سحب_صوره", "سحب صورة", ".سحب صورة"].includes(cmd)) {
      for (const c of [target, sender, jid].filter(Boolean)) {
        try {
          const url = await sock.profilePictureUrl(c, "image");
          if (url) {
            await sock.sendMessage(jid, { image: { url }, caption: decorateLuxuryText(`@${jidUser(target)}`, "success"), mentions: [target] }, { quoted: m });
            return done(jid, cmd);
          }
        } catch {}
      }
      await sendFailMessage(sock, jid, m, "صورة البروفايل غير متاحة أو خاصة");
      return done(jid, cmd);
    }

    if ([".عرض", "عرض"].includes(cmd)) {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".عرض");
      }
      const imgs = data.images[jid] || [];
      const chosen = (quoted.stanzaId ? imgs.find((x) => x.id === quoted.stanzaId) : null) || imgs.find((x) => readCachedMediaBuffer(x));
      const imgBuf = readCachedMediaBuffer(chosen);
      if (imgBuf) {
        await sock.sendMessage(
          jid,
          {
            image: imgBuf,
            caption: buildSingleRecoveryMessage("الصورة (عرض)", [`• المرسل: ${jidUser(chosen?.sender || jid)}`])
          },
          { quoted: m }
        );
      } else {
        await sendFailMessage(sock, jid, m, "لا توجد صورة محفوظة في الكاش");
      }
      return done(jid, cmd);
    }

    if ([".عرضض", ".عرضض_قوي", "عرضض"].includes(cmd)) {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".عرضض");
      }
      const imgs = data.images[jid] || [];
      const vids = data.videos[jid] || [];
      const msgs = (data.messages[jid] || []).filter((x) => x.id !== m.key.id).slice(0, 5);
      const chosenImg = (quoted.stanzaId ? imgs.find((x) => x.id === quoted.stanzaId) : null) || imgs.find((x) => readCachedMediaBuffer(x));
      const chosenVid = (quoted.stanzaId ? vids.find((x) => x.id === quoted.stanzaId) : null) || vids.find((x) => readCachedMediaBuffer(x));

      const imgBuf = readCachedMediaBuffer(chosenImg);
      const vidBuf = readCachedMediaBuffer(chosenVid);
      const msgLines = msgs.map((x, i) => `${i + 1}- @${jidUser(x.sender)}: ${x.text}`);
      const mentions = [...new Set(msgs.map((x) => jidStr(x.sender)).filter(Boolean))];

      if (vidBuf) {
        await sock.sendMessage(
          jid,
          {
            video: vidBuf,
            mimetype: chosenVid?.mimetype || "video/mp4",
            caption: buildSingleRecoveryMessage("الوسائط والرسائل (عرض قوي)", [
              `• صورة مرفقة: ${imgBuf ? "متوفرة" : "غير متوفرة"}`,
              ...msgLines
            ]),
            mentions
          },
          { quoted: m }
        );
        if (imgBuf) {
          await sock.sendMessage(jid, { image: imgBuf }, { quoted: m }).catch(() => {});
        }
      } else if (imgBuf) {
        await sock.sendMessage(
          jid,
          {
            image: imgBuf,
            caption: buildSingleRecoveryMessage("الوسائط والرسائل (عرض قوي)", msgLines),
            mentions
          },
          { quoted: m }
        );
      } else if (msgs.length) {
        await sock.sendMessage(
          jid,
          {
            text: buildSingleRecoveryMessage("الرسائل (عرض قوي)", msgLines),
            mentions
          },
          { quoted: m }
        );
      } else {
        await sendFailMessage(sock, jid, m, "لا يوجد محتوى محفوظ في الكاش");
      }
      return done(jid, ".عرضض");
    }

    if ([".استرجاع_رسائل", "استرجاع الرسائل", "استرجاع"].includes(cmd)) {
      if (!installerOwner) {
        return denyNonDeveloper(sock, jid, m, ".استرجاع_رسائل");
      }
      const list = data.messages[jid] || [];
      const del = list.filter((x) => x.deleted && x.id !== m.key.id);
      const pool = (del.length ? del : list.filter((x) => x.id !== m.key.id)).slice(0, 5);
      const lines = pool.map((x, i) => `${i + 1}- @${jidUser(x.sender)}: ${x.text}`);
      await sock.sendMessage(
        jid,
        {
          text: buildSingleRecoveryMessage("الرسائل", lines.length ? lines : ["• لا توجد رسائل محفوظة"]),
          mentions: [...new Set(pool.map((x) => jidStr(x.sender)).filter(Boolean))]
        },
        { quoted: m }
      );
      return done(jid, cmd);
    }

    if ([".نسبه_غباء", ".نسبه_ذكاء", ".نسبه_هبد"].includes(cmd)) {
      await sendLuxMessage(sock, jid, { text: `${cmd.slice(1)}: ${Math.floor(Math.random() * 101)}%` }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === "xo") {
      const b = Array(9).fill(null);
      xoGames.set(jid, { board: b, turn: "X" });
      await sendLuxMessage(sock, jid, { text: "XO! دور X\n\n" + renderBoard(b) }, { quoted: m });
      return done(jid, cmd);
    }

    if (/^[1-9]$/.test(cmd) && xoGames.has(jid)) {
      const g = xoGames.get(jid);
      const idx = Number(cmd) - 1;
      if (g.board[idx]) {
        return true;
      }
      g.board[idx] = g.turn;
      const r = checkWinner(g.board);
      if (r) {
        xoGames.delete(jid);
        await sendLuxMessage(sock, jid, { text: `${r === "DRAW" ? "تعادل!" : `الفائز: ${r}`}\n\n${renderBoard(g.board)}` }, { quoted: m });
        return done(jid, cmd);
      }
      g.turn = g.turn === "X" ? "O" : "X";
      await sendLuxMessage(sock, jid, { text: `دور ${g.turn}\n\n${renderBoard(g.board)}` }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd.startsWith(".ترجمه")) {
      const res = await askGroq(`ترجم: ${raw.replace(/^\.ترجمه\s*/i, "").trim()}`);
      await sendLuxMessage(sock, jid, { text: res }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd.startsWith(".عكس")) {
      await sendLuxMessage(sock, jid, { text: raw.slice(5).split("").reverse().join("") || "-" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd.startsWith(".اختار")) {
      const p = raw.slice(6).split(/،|,| أو /).map((x) => x.trim()).filter(Boolean);
      await sendLuxMessage(sock, jid, { text: pick(p) || "-" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".نرد") {
      await sendLuxMessage(sock, jid, { text: String(1 + Math.floor(Math.random() * 6)) }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".عمله") {
      await sendLuxMessage(sock, jid, { text: Math.random() < 0.5 ? "ملك" : "كتابة" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".وقت") {
      await sendLuxMessage(sock, jid, { text: new Date().toLocaleTimeString("ar-EG") }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".تاريخ") {
      await sendLuxMessage(sock, jid, { text: new Date().toLocaleDateString("ar-EG") }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".حاله_السيرفر") {
      await sendLuxMessage(sock, jid, { text: "السيرفر مستقر 100%" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".المطور") {
      await sendLuxMessage(sock, jid, { text: "زينو" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".فزوره") {
      await sendLuxMessage(sock, jid, { text: "الصوت." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".لغز") {
      await sendLuxMessage(sock, jid, { text: "العمر." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".دعاء") {
      await sendLuxMessage(sock, jid, { text: "اللهم بارك لنا في أوقاتنا." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".اذكار") {
      await sendLuxMessage(sock, jid, { text: "أستغفر الله العظيم." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".حقيقه") {
      await sendLuxMessage(sock, jid, { text: "الاستمرارية أهم من السرعة." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".صراحه") {
      await sendLuxMessage(sock, jid, { text: "إيه أكتر عادة بتعملها وأنت سهران؟" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".تحدي") {
      await sendLuxMessage(sock, jid, { text: "اكتب 3 كلمات تبدأ بحرف الميم." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".مقارنه") {
      await sendLuxMessage(sock, jid, { text: "القهوة الصبح vs السهر بالليل." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".مزاج") {
      await sendLuxMessage(sock, jid, { text: "رايق." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".طاقه") {
      await sendLuxMessage(sock, jid, { text: `${40 + Math.floor(Math.random() * 61)}%` }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".بطاريه") {
      await sendLuxMessage(sock, jid, { text: "100%" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".شحن") {
      await sendLuxMessage(sock, jid, { text: "تم الشحن." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".تذكيرات") {
      await sendLuxMessage(sock, jid, { text: "التذكيرات شغالة مع .زكرني" }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".ملخص") {
      await sendLuxMessage(sock, jid, { text: "نشاط عادي." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".قوانين") {
      await sendLuxMessage(sock, jid, { text: "احترام المتواجدين ومنع السبام." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".معلومات_الجروب") {
      await sendLuxMessage(sock, jid, { text: isGroup ? "جروب واتساب" : "للمجموعات فقط." }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".نسخه") {
      await sendLuxMessage(sock, jid, { text: `نسخة موحدة ${BRAND_CROWN_LINE}` }, { quoted: m });
      return done(jid, cmd);
    }

    if (cmd === ".سؤال_عشوائي") {
      await sendLuxMessage(sock, jid, { text: "لو معاك تذكرة سفر دلوقتي هتروح فين؟" }, { quoted: m });
      return done(jid, cmd);
    }

    if ([".مين_حبيبي", "مين_حبيبي"].includes(cmd) && isGroup) {
      const meta = await getGroupMeta();
      const list = (meta?.participants || []).map((p) => jidStr(p.id || p)).filter(Boolean);
      if (list.length) {
        const ch = pick(list);
        marriageMap.set(sender, ch);
        await sendLuxMessage(sock, jid, { text: `@${jidUser(ch)}`, mentions: [ch] }, { quoted: m });
      }
      return done(jid, cmd);
    }

    if (data.autoCorrectEnabled !== false && (raw.startsWith(".") || raw.startsWith("!")) && !isValidKnownCommand(raw)) {
      const { bestScore } = findSimilarCommands(raw, 3);
      if (bestScore <= 7) {
        await sendWrongCommandPrompt(sock, jid, m, sender, raw);
        return done(jid, "did_you_mean");
      }
    }

    return false;
  } catch (err) {
    const reason = String(err?.stderr || err?.message || err || "خطأ غير متوقع")
      .split("\n")
      .filter(Boolean)
      .slice(-1)[0]
      .slice(0, 240);
    await sendFailMessage(sock, jid, m, reason).catch(() => {});
    return done(jid, "err");
  }
}
