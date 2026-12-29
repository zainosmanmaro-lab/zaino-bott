import express from 'express';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import { createRequire } from 'module';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  handleExtraCommands,
  recordIncomingMessage,
  markMessageDeleted,
  handleGroupParticipantsEvent,
} from './extraCommands.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const { attachBotEvents } = require('./botHandler.js');

// حراس منع إسقاط السيرفر بسبب 408 / 428 / 440 / أخطاء الشبكة غير الملتقطة
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED_REJECTION:', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT_EXCEPTION:', err?.message || err);
});

// SOCK_CHANNEL_HOOK_START
const BOT_HEADER = '𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋';
const BOT_FOOTER = 'https://whatsapp.com/channel/0029VbEWC3v3bbV7m3HWq42R';
const CHANNEL_JID = (process.env.WA_CHANNEL_JID || '0029VbEWC3v3bbV7m3HWq42R@newsletter').trim();
const CHANNEL_NAME = (process.env.WA_CHANNEL_NAME || '𝒁𝑨𝑰𝑵𝑶 𝑩𝑶𝑻').trim();
const CHANNEL_BTN_TEXT = (process.env.WA_CHANNEL_BTN_TEXT || 'عرض القناة').trim();

function buildViewChannelContext(existingContext = {}) {
  return {
    ...existingContext,
    forwardingScore: 999,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
      ...(existingContext.forwardedNewsletterMessageInfo || {}),
      newsletterJid: CHANNEL_JID,
      newsletterName: CHANNEL_NAME,
      serverMessageId: existingContext.forwardedNewsletterMessageInfo?.serverMessageId || 1,
    },
    externalAdReply: {
      ...(existingContext.externalAdReply || {}),
      title: CHANNEL_NAME,
      body: 'View Channel • اضغط لفتح القناة',
      mediaType: 1,
      renderLargerThumbnail: false,
      sourceUrl: BOT_FOOTER,
    },
  };
}

function buildInteractiveChannelPayload(text, contextInfo) {
  const buttonParamsJson = JSON.stringify({
    display_text: CHANNEL_BTN_TEXT,
    url: BOT_FOOTER,
    merchant_url: BOT_FOOTER,
  });

  return {
    viewOnceMessage: {
      message: {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2,
        },
        interactiveMessage: {
          body: { text },
          footer: { text: CHANNEL_NAME },
          contextInfo,
          nativeFlowMessage: {
            buttons: [
              {
                name: 'cta_url',
                buttonParamsJson,
              },
            ],
            messageParamsJson: JSON.stringify({
              from: 'api',
              template_id: 'view_channel_cta',
            }),
          },
        },
      },
    },
  };
}

async function sendInteractiveChannelButton(origSend, jid, text, contextInfo, options = {}) {
  const interactiveContent = buildInteractiveChannelPayload(text, contextInfo);

  if (typeof origSend?._sock?.relayMessage === 'function') {
    await origSend._sock.relayMessage(jid, interactiveContent, {
      messageId: options?.messageId,
      additionalAttributes: options?.additionalAttributes,
    });
    return { key: { remoteJid: jid, fromMe: true } };
  }

  return origSend(jid, interactiveContent, options);
}

function attachChannelHook(sock) {
  if (!sock) return sock;
  if (!sock.__origSendMessage && typeof sock.sendMessage === 'function') {
    const bound = sock.sendMessage.bind(sock);
    bound._sock = sock;
    sock.__origSendMessage = bound;
  }
  const origSend = sock.__origSendMessage;
  if (!origSend) return sock;
  if (sock.__channelHooked && sock.sendMessage === sock.__channelWrappedSend) {
    return sock;
  }

  const wrappedSend = async (jid, content, options = {}) => {
    let payload = content;
    const opts = options;

    if (payload && typeof payload === 'object' && typeof payload.text === 'string') {
      const body = payload.text.trim();
      if (body) {
        const top = body.startsWith(BOT_HEADER) ? '' : BOT_HEADER + '\n\n';
        const bottom = body.endsWith(BOT_FOOTER) ? '' : '\n\n' + BOT_FOOTER;
        const fullText = top + body + bottom;
        const mergedContext = buildViewChannelContext(payload.contextInfo || opts?.contextInfo || {});

        const wantButton =
          payload.disableChannelButton !== true &&
          process.env.WA_CHANNEL_BUTTON !== '0';

        if (wantButton) {
          try {
            return await sendInteractiveChannelButton(origSend, jid, fullText, mergedContext, opts);
          } catch (btnErr) {
            console.warn('VIEW_CHANNEL_BTN_FALLBACK:', btnErr?.message || btnErr);
          }
        }

        payload = {
          ...payload,
          text: fullText,
          contextInfo: mergedContext,
        };
      }
    }

    try {
      return await origSend(jid, payload, opts);
    } catch (err) {
      if (payload && typeof payload === 'object' && typeof payload.text === 'string') {
        const fallbackPayload = {
          text: payload.text,
          ...(payload.mentions ? { mentions: payload.mentions } : {}),
        };
        return origSend(jid, fallbackPayload, opts);
      }
      throw err;
    }
  };

  sock.__channelWrappedSend = wrappedSend;
  sock.__channelHooked = true;
  sock.sendMessage = wrappedSend;
  return sock;
}

function ensureChannelHookPersistent(sock) {
  if (!sock) return sock;
  if (!sock.__channelHooked || sock.sendMessage !== sock.__channelWrappedSend) {
    attachChannelHook(sock);
  }
  return sock;
}
// SOCK_CHANNEL_HOOK_END

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: true }));

const publicDir = path.resolve('./public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
}

const bgCandidates = [
  { file: path.resolve('./IMG-20261227-WA0098.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/IMG-20261227-WA0098.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./bg.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/bg.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./1000050771.jpg'), mime: 'image/jpeg' },
];

const bannerCandidates = [
  { file: path.resolve('./IMG-20261227-WA0098.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/IMG-20261227-WA0098.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./IMG-20261225-WA0014.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/IMG-20261225-WA0014.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./banner.jpg'), mime: 'image/jpeg' },
  { file: path.resolve('./public/banner.jpg'), mime: 'image/jpeg' },
  ...bgCandidates,
];

app.get('/assets/bg.jpg', (_req, res) => {
  const found = bgCandidates.find((c) => fs.existsSync(c.file));
  if (!found) return res.status(404).end();
  res.type(found.mime);
  fs.createReadStream(found.file).pipe(res);
});

app.get('/assets/banner.jpg', (_req, res) => {
  const found = bannerCandidates.find((c) => fs.existsSync(c.file));
  if (!found) return res.status(404).end();
  res.type(found.mime);
  fs.createReadStream(found.file).pipe(res);
});

// ================= كاش وسائط محدود (LRU) + طوابير آمنة =================
const mediaCacheDir = path.resolve('./media_cache');
fs.mkdirSync(mediaCacheDir, { recursive: true });

class BoundedMediaCache {
  constructor({ maxBytes = 64 * 1024 * 1024, cacheDir = null } = {}) {
    this.maxBytes = maxBytes;
    this.cacheDir = cacheDir;
    this.totalBytes = 0;
    this.map = new Map();
  }

  set(key, buf, filePath = null) {
    if (!key || !Buffer.isBuffer(buf) || !buf.length) return;
    const size = buf.length;
    if (size > this.maxBytes) return;
    if (this.map.has(key)) {
      const prev = this.map.get(key);
      this.totalBytes -= prev.size;
      this.map.delete(key);
    }
    while (this.totalBytes + size > this.maxBytes && this.map.size > 0) {
      const oldestKey = this.map.keys().next().value;
      const oldest = this.map.get(oldestKey);
      this.totalBytes -= oldest.size;
      this.map.delete(oldestKey);
    }
    this.map.set(key, { buf, size, filePath });
    this.totalBytes += size;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.buf;
  }
}

const MAX_CACHE_MB = Number(process.env.MAX_CACHE_MB || 64);
const mediaCache = new BoundedMediaCache({
  maxBytes: Math.max(16, MAX_CACHE_MB) * 1024 * 1024,
  cacheDir: mediaCacheDir,
});

class SafeSendLane {
  constructor({ fastConcurrency = 10, bulkConcurrency = 14, batchGapMs = 15 } = {}) {
    this.fastConcurrency = fastConcurrency;
    this.bulkConcurrency = bulkConcurrency;
    this.batchGapMs = batchGapMs;
    this.fastQueue = [];
    this.bulkQueue = [];
    this.pausedChats = new Set();
    this.drainingFast = false;
    this.drainingBulk = false;
  }

  stopChat(jid) {
    if (!jid) return;
    this.pausedChats.add(jid);
    this.fastQueue = this.fastQueue.filter((t) => t.jid !== jid);
    this.bulkQueue = this.bulkQueue.filter((t) => t.jid !== jid);
  }

  allowChat(jid) {
    if (!jid) return;
    this.pausedChats.delete(jid);
  }

  enqueue(sock, jid, content, options = {}, priority = 'fast') {
    if (!sock || !jid || this.pausedChats.has(jid)) return Promise.resolve(null);
    return new Promise((resolve) => {
      const task = { sock, jid, content, options, resolve };
      if (priority === 'bulk') {
        this.bulkQueue.push(task);
        this._drainBulk();
      } else {
        this.fastQueue.push(task);
        this._drainFast();
      }
    });
  }

  async _drainFast() {
    if (this.drainingFast) return;
    this.drainingFast = true;
    try {
      while (this.fastQueue.length) {
        const batch = this.fastQueue.splice(0, this.fastConcurrency);
        await Promise.allSettled(
          batch.map(async (t) => {
            if (this.pausedChats.has(t.jid)) return t.resolve(null);
            try {
              ensureChannelHookPersistent(t.sock);
              const res = await t.sock.sendMessage(t.jid, t.content, t.options);
              t.resolve(res);
            } catch {
              t.resolve(null);
            }
          })
        );
      }
    } finally {
      this.drainingFast = false;
    }
  }

  async _drainBulk() {
    if (this.drainingBulk) return;
    this.drainingBulk = true;
    try {
      while (this.bulkQueue.length) {
        const batch = this.bulkQueue.splice(0, this.bulkConcurrency);
        await Promise.allSettled(
          batch.map(async (t) => {
            if (this.pausedChats.has(t.jid)) return t.resolve(null);
            try {
              ensureChannelHookPersistent(t.sock);
              const res = await t.sock.sendMessage(t.jid, t.content, t.options);
              t.resolve(res);
            } catch {
              t.resolve(null);
            }
          })
        );
        if (this.bulkQueue.length) {
          await new Promise((r) => setTimeout(r, this.batchGapMs));
        }
      }
    } finally {
      this.drainingBulk = false;
    }
  }
}

const sendLane = new SafeSendLane();

// كاش مؤقت لبيانات الجروبات لتقليل ضغط الشبكة
const groupMetaCache = new Map();
const GROUP_META_TTL_MS = 5 * 60 * 1000;

// Dedup للرسائل المكررة لمنع إعادة المعالجة
const seenMsgIds = new Map();
function isDuplicateMsg(id) {
  if (!id) return false;
  const now = Date.now();
  const prev = seenMsgIds.get(id);
  if (prev && now - prev < 15000) return true;
  seenMsgIds.set(id, now);
  if (seenMsgIds.size > 6000) {
    const oldest = seenMsgIds.keys().next().value;
    if (oldest) seenMsgIds.delete(oldest);
  }
  return false;
}

// ================= مخزن الرسائل =================
const MAX_MSG_STORE = Number(process.env.MAX_MSG_STORE || 8000);
const MSG_TTL_MS = Number(process.env.MSG_TTL_MS || 24 * 60 * 60 * 1000);
const msgStoreMap = new Map();
const msgByIdMap = new Map();

function pruneMsgStore(now = Date.now()) {
  for (const [k, v] of msgStoreMap.entries()) {
    if (now - (v?.cachedAt || 0) > MSG_TTL_MS) {
      msgStoreMap.delete(k);
    }
  }
  while (msgStoreMap.size > MAX_MSG_STORE) {
    const oldest = msgStoreMap.keys().next().value;
    if (!oldest) break;
    msgStoreMap.delete(oldest);
  }
}

function storeMsgInCache(msg) {
  const jid = msg?.key?.remoteJid;
  const id = msg?.key?.id;
  if (!jid || !id || !msg?.message) return;
  const key = `${jid}:${id}`;
  const prev = msgStoreMap.get(key) || msgByIdMap.get(id);
  const mergedMsg = prev?.message ? { ...prev.message, ...msg.message } : msg.message;
  const entry = {
    key: { ...(prev?.key || {}), ...msg.key },
    message: mergedMsg,
    messageTimestamp: msg.messageTimestamp || prev?.messageTimestamp || Math.floor(Date.now() / 1000),
    cachedAt: Date.now(),
  };
  if (msgStoreMap.has(key)) msgStoreMap.delete(key);
  msgStoreMap.set(key, entry);
  msgByIdMap.set(id, entry);
  if (msgByIdMap.size > MAX_MSG_STORE) {
    const oldestId = msgByIdMap.keys().next().value;
    if (oldestId) msgByIdMap.delete(oldestId);
  }
  pruneMsgStore(entry.cachedAt);
}

// ================= مخزن الريكوردات (صوتيات/فويس فقط) =================
const MAX_VOICE_STORE = Number(process.env.MAX_VOICE_STORE || 300);
const VOICE_TTL_MS = Number(process.env.VOICE_TTL_MS || 24 * 60 * 60 * 1000);
const voiceNoteStoreMap = new Map();
const voiceByIdMap = new Map();

function isVoiceNoteNode(node, kind) {
  if (kind !== 'audio') return false;
  if (!node || typeof node !== 'object') return false;
  const mime = String(node.mimetype || '').toLowerCase();
  return Boolean(node.ptt) || mime.includes('ogg') || mime.includes('opus') || mime.includes('audio');
}

function pruneVoiceStore(now = Date.now()) {
  for (const [k, v] of voiceNoteStoreMap.entries()) {
    if (now - (v?.cachedAt || 0) > VOICE_TTL_MS) {
      voiceNoteStoreMap.delete(k);
    }
  }
  while (voiceNoteStoreMap.size > MAX_VOICE_STORE) {
    const oldest = voiceNoteStoreMap.keys().next().value;
    if (!oldest) break;
    voiceNoteStoreMap.delete(oldest);
  }
}

function storeVoiceNoteMeta(jid, id, node, participant = '') {
  if (!jid || !id || !node) return;
  const key = `${jid}:${id}`;
  const prev = voiceNoteStoreMap.get(key) || voiceByIdMap.get(id) || {};
  const entry = {
    jid,
    id,
    participant: participant || prev.participant || '',
    node: prev.node || node,
    mimetype: node.mimetype || prev.mimetype || 'audio/ogg; codecs=opus',
    ptt: node.ptt !== undefined ? Boolean(node.ptt) : (prev.ptt ?? true),
    seconds: node.seconds || prev.seconds || 0,
    buf: prev.buf || null,
    deleted: Boolean(prev.deleted),
    deletedAt: prev.deletedAt || null,
    cachedAt: Date.now(),
  };
  if (voiceNoteStoreMap.has(key)) voiceNoteStoreMap.delete(key);
  voiceNoteStoreMap.set(key, entry);
  voiceByIdMap.set(id, entry);
  if (voiceByIdMap.size > MAX_VOICE_STORE) {
    const oldestId = voiceByIdMap.keys().next().value;
    if (oldestId) voiceByIdMap.delete(oldestId);
  }
  pruneVoiceStore(entry.cachedAt);
}

function attachVoiceNoteBuffer(jid, id, buf, mimetype = '') {
  if (!id || !Buffer.isBuffer(buf) || !buf.length) return;
  const key = jid ? `${jid}:${id}` : null;
  const entry = (key && voiceNoteStoreMap.get(key)) || voiceByIdMap.get(id);
  if (!entry) return;
  entry.buf = buf;
  if (mimetype) entry.mimetype = mimetype;
  entry.cachedAt = Date.now();
}

function markVoiceNoteDeleted(jid, id) {
  if (!id) return false;
  let hit = false;
  const now = Date.now();
  const candidates = new Set([
    ...(jid ? normalizeJidVariants(jid).map((j) => `${j}:${id}`) : []),
  ]);
  for (const k of candidates) {
    const entry = voiceNoteStoreMap.get(k);
    if (entry) {
      entry.deleted = true;
      entry.deletedAt = now;
      hit = true;
    }
  }
  const byId = voiceByIdMap.get(id);
  if (byId && (!jid || normalizeJidVariants(jid).includes(byId.jid) || byId.jid === jid)) {
    byId.deleted = true;
    byId.deletedAt = now;
    hit = true;
  }
  if (!hit && jid) {
    for (const [k, entry] of voiceNoteStoreMap.entries()) {
      if (k.endsWith(`:${id}`) && (entry.jid === jid || normalizeJidVariants(jid).includes(entry.jid))) {
        entry.deleted = true;
        entry.deletedAt = now;
        hit = true;
      }
    }
  }
  return hit;
}

const VOICE_RESTORE_DEV_PHONES = new Set([
  '201282655010',
  '201096593329',
]);

function extractSenderPhoneDigits(sock, m) {
  const candidates = [
    m?.key?.participant,
    m?.key?.participantAlt,
    m?.participant,
    !m?.key?.fromMe && !String(m?.key?.remoteJid || '').endsWith('@g.us') ? m?.key?.remoteJid : '',
    !m?.key?.fromMe && !String(m?.key?.remoteJid || '').endsWith('@g.us') ? m?.key?.remoteJidAlt : '',
    m?.key?.fromMe ? sock?.user?.id : '',
    m?.key?.fromMe ? sock?.user?.lid : '',
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const str = String(raw);
    if (str.endsWith('@lid')) continue;
    const base = str.split(':')[0].split('@')[0];
    const digits = normalizePhoneInput(base);
    if (digits && digits.length >= 8) return digits;
  }
  return '';
}

function isVoiceRestoreDeveloper(sock, m, cleanPhone) {
  // مفتوح بالكامل بناءً على طلب المستخدم (بدون قفل أو رفض مطورين)
  return true;
}

function collectDeletedVoiceNotesForChat(jid) {
  const variants = new Set(normalizeJidVariants(jid));
  const seenIds = new Set();
  const list = [];
  for (const entry of voiceNoteStoreMap.values()) {
    if (!entry?.deleted) continue;
    const matchChat = entry.jid === jid || variants.has(entry.jid);
    if (!matchChat) continue;
    if (seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    list.push(entry);
  }
  list.sort((a, b) => (a.deletedAt || a.cachedAt || 0) - (b.deletedAt || b.cachedAt || 0));
  return list;
}

function getMsgFromCache(key) {
  if (!key?.remoteJid || !key?.id) return undefined;
  const entry = msgStoreMap.get(`${key.remoteJid}:${key.id}`);
  if (!entry) return undefined;
  if (Date.now() - (entry.cachedAt || 0) > MSG_TTL_MS) {
    msgStoreMap.delete(`${key.remoteJid}:${key.id}`);
    return undefined;
  }
  return entry.message;
}

function deepUnwrapViewOnce(msg) {
  let curr = msg;
  const seen = new Set();
  for (let i = 0; i < 10 && curr && typeof curr === 'object'; i++) {
    if (seen.has(curr)) break;
    seen.add(curr);
    if (curr.ephemeralMessage?.message) { curr = curr.ephemeralMessage.message; continue; }
    if (curr.viewOnceMessage?.message) { curr = curr.viewOnceMessage.message; continue; }
    if (curr.viewOnceMessageV2?.message) { curr = curr.viewOnceMessageV2.message; continue; }
    if (curr.viewOnceMessageV2Extension?.message) { curr = curr.viewOnceMessageV2Extension.message; continue; }
    if (curr.documentWithCaptionMessage?.message) { curr = curr.documentWithCaptionMessage.message; continue; }
    if (curr.editedMessage?.message) { curr = curr.editedMessage.message; continue; }
    if (curr.associatedChildMessage?.message) { curr = curr.associatedChildMessage.message; continue; }
    if (curr.message) { curr = curr.message; continue; }
    break;
  }
  return curr || {};
}

function normalizeJidVariants(jid) {
  if (!jid) return [];
  const base = String(jid).split(':')[0];
  const user = base.split('@')[0].replace(/\D/g, '');
  const set = new Set([jid, base]);
  if (user) {
    set.add(`${user}@s.whatsapp.net`);
    set.add(`${user}@lid`);
    set.add(`${user}@c.us`);
  }
  return [...set];
}

function deepExtractAllMedia(rawMsg) {
  const roots = [];
  const seen = new Set();
  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 12 || seen.has(node)) return;
    seen.add(node);
    const kinds = [
      ['imageMessage', 'image'],
      ['videoMessage', 'video'],
      ['audioMessage', 'audio'],
      ['documentMessage', 'document'],
      ['stickerMessage', 'sticker'],
    ];
    for (const [prop, kind] of kinds) {
      if (node[prop] && typeof node[prop] === 'object') {
        roots.push({ kind, node: node[prop] });
      }
    }
    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(rawMsg);
  return roots;
}

function persistMediaToCache(id, kind, buf) {
  if (!id || !buf || !buf.length) return null;
  mediaCache.set(id, buf);
  const extMap = { image: 'jpg', video: 'mp4', audio: 'ogg', sticker: 'webp', document: 'bin' };
  const ext = extMap[kind] || 'bin';
  const filePath = path.join(mediaCacheDir, `${id}.${ext}`);
  try {
    fs.writeFileSync(filePath, buf);
    return filePath;
  } catch {
    return null;
  }
}

function findCachedMediaOnDisk(stanzaId, fallbackId) {
  const ids = [stanzaId, fallbackId].filter(Boolean);
  for (const id of ids) {
    if (mediaCache.get(id)) return path.join(mediaCacheDir, `${id}.cache`);
    try {
      const files = fs.readdirSync(mediaCacheDir);
      const hit = files.find((f) => f.startsWith(id + '.'));
      if (hit) return path.join(mediaCacheDir, hit);
    } catch {}
  }
  return null;
}

async function resolveTargetForFakPro(sock, jid, m) {
  const unwrapped = deepUnwrapViewOnce(m?.message || {});
  const ctx =
    m?.message?.extendedTextMessage?.contextInfo ||
    m?.message?.imageMessage?.contextInfo ||
    m?.message?.videoMessage?.contextInfo ||
    m?.message?.documentMessage?.contextInfo ||
    m?.message?.audioMessage?.contextInfo ||
    unwrapped?.contextInfo ||
    {};

  const stanzaId = ctx.stanzaId || '';
  const participant = ctx.participant || '';
  const quotedMsg = ctx.quotedMessage || null;

  let cachedEntry = null;
  if (stanzaId) {
    const jidCandidates = [...new Set([...normalizeJidVariants(jid), ...normalizeJidVariants(participant)])];
    for (const cJid of jidCandidates) {
      const hit = msgStoreMap.get(`${cJid}:${stanzaId}`);
      if (hit) { cachedEntry = hit; break; }
    }
    if (!cachedEntry) cachedEntry = msgByIdMap.get(stanzaId) || null;
    if (!cachedEntry) {
      for (const [k, v] of msgStoreMap.entries()) {
        if (k.endsWith(`:${stanzaId}`)) { cachedEntry = v; break; }
      }
    }
  }

  const candidates = [];
  if (quotedMsg) candidates.push(...deepExtractAllMedia(quotedMsg));
  if (cachedEntry?.message) candidates.push(...deepExtractAllMedia(cachedEntry.message));
  if (m?.message) {
    const direct = deepExtractAllMedia(m.message).filter((x) => x.node !== quotedMsg);
    candidates.push(...direct);
  }

  const media = candidates.find((c) => c?.node && (c.node.url || c.node.directPath || c.node.mediaKey)) || candidates[0] || null;

  const text =
    quotedMsg?.conversation ||
    quotedMsg?.extendedTextMessage?.text ||
    deepUnwrapViewOnce(quotedMsg || {})?.conversation ||
    deepUnwrapViewOnce(quotedMsg || {})?.extendedTextMessage?.text ||
    cachedEntry?.message?.conversation ||
    cachedEntry?.message?.extendedTextMessage?.text ||
    deepUnwrapViewOnce(cachedEntry?.message || {})?.conversation ||
    deepUnwrapViewOnce(cachedEntry?.message || {})?.extendedTextMessage?.text ||
    media?.node?.caption ||
    '';

  return { stanzaId, participant, cachedEntry, media, candidates, text };
}

async function downloadMediaWithFallback(sock, mediaInfo, fallbackKey, cacheId = '') {
  if (!mediaInfo?.node) return null;
  const memHit = cacheId ? mediaCache.get(cacheId) : null;
  if (memHit?.length) return memHit;

  const { kind, node } = mediaInfo;
  const { downloadContentFromMessage } = await import('@whiskeysockets/baileys');

  try {
    const stream = await downloadContentFromMessage(node, kind);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    if (buf.length > 0) {
      persistMediaToCache(cacheId || fallbackKey?.id, kind, buf);
      return buf;
    }
  } catch {}

  try {
    if (typeof sock.downloadMediaMessage === 'function') {
      const buf = await sock.downloadMediaMessage(
        { key: fallbackKey || {}, message: { [`${kind}Message`]: node } },
        'buffer',
        {}
      );
      if (buf && Buffer.isBuffer(buf) && buf.length > 0) {
        persistMediaToCache(cacheId || fallbackKey?.id, kind, buf);
        return buf;
      }
    }
  } catch {}

  return null;
}

const sessions = new Map();
const startingLocks = new Map();
const pairCooldown = new Map();
const ipRateMap = new Map();
const statusRateMap = new Map();
const restartTimers = new Map();
const loggedOutPhones = new Set();
const aiChatSessions = new Map();
const recentBotTexts = new Map();
const runtimeOwners = new Set(
  String(process.env.BOT_OWNERS || '')
    .split(',')
    .map((s) => s.replace(/\D/g, ''))
    .filter(Boolean)
);
const extraDataPath = path.resolve('./extraData.json');
const sessionsDir = path.resolve(process.env.SESSION_DIR || './sessions');
fs.mkdirSync(sessionsDir, { recursive: true });

const MAX_ACTIVE_SESSIONS = Number(process.env.MAX_SESSIONS || 30);
const MAX_408_BEFORE_COOLDOWN = Number(process.env.MAX_408_RETRIES || 5);
const SERVER_BOOT_AT = Date.now();
let autoLoadRunning = false;
let cachedGroqModels = { list: [], expiresAt: 0 };

function normalizePhoneInput(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^01\d{9}$/.test(digits)) digits = '2' + digits;
  return digits;
}

function maskPhone(digits) {
  const s = String(digits || '').replace(/\D/g, '');
  if (s.length <= 5) return '***';
  return s.slice(0, 4) + '*'.repeat(Math.max(2, s.length - 7)) + s.slice(-3);
}

function restoreCredsFromEnvIfNeeded(phone, authDir) {
  const credsPath = path.join(authDir, 'creds.json');
  if (fs.existsSync(credsPath)) return false;

  const rawB64 = String(process.env.SESSION_B64 || process.env.WA_CREDS_B64 || '').trim();
  const envPhone = normalizePhoneInput(process.env.SESSION_PHONE || phone);
  if (!rawB64 || (envPhone && envPhone !== phone)) return false;

  try {
    const decoded = Buffer.from(rawB64, 'base64').toString('utf8');
    JSON.parse(decoded);
    fs.mkdirSync(authDir, { recursive: true });
    fs.writeFileSync(credsPath, decoded, 'utf8');
    console.log('SESSION_RESTORED_FROM_ENV:', maskPhone(phone));
    return true;
  } catch (e) {
    console.error('SESSION_ENV_RESTORE_ERR:', e?.message || e);
    return false;
  }
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, filePath);
}

function syncRuntimeOwnersEnv() {
  const merged = [...new Set([...runtimeOwners].filter(Boolean))];
  process.env.BOT_OWNERS = merged.join(',');
  return merged;
}

function registerInstallerOwner(phone, privateMode = null) {
  const clean = normalizePhoneInput(phone);
  if (clean) {
    runtimeOwners.add(clean);
    syncRuntimeOwnersEnv();
  }
  if (typeof privateMode === 'boolean') {
    try {
      const current = fs.existsSync(extraDataPath)
        ? JSON.parse(fs.readFileSync(extraDataPath, 'utf8'))
        : {};
      current.privateMode = privateMode;
      writeJsonAtomic(extraDataPath, current);
    } catch {}
  }
}

function getClientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket?.remoteAddress || 'unknown';
}

function checkPairIpRateLimit(ip) {
  const now = Date.now();
  const entry = ipRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    ipRateMap.set(ip, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= 12) return false;
  entry.count += 1;
  return true;
}

function checkStatusRateLimit(ip) {
  const now = Date.now();
  const entry = statusRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    statusRateMap.set(ip, { count: 1, resetAt: now + 60 * 1000 });
    return true;
  }
  if (entry.count >= 30) return false;
  entry.count += 1;
  return true;
}

setInterval(() => {
  const now = Date.now();
  const maxIdle = 6 * 60 * 60 * 1000;
  for (const [k, v] of aiChatSessions.entries()) {
    if (now - (v?.lastTouch || 0) > maxIdle) aiChatSessions.delete(k);
  }
  for (const [k, v] of recentBotTexts.entries()) {
    if (now - (v?.lastTouch || 0) > maxIdle) recentBotTexts.delete(k);
  }
  for (const [k, v] of groupMetaCache.entries()) {
    if (now - (v?.ts || 0) > GROUP_META_TTL_MS) groupMetaCache.delete(k);
  }
  for (const [ip, v] of ipRateMap.entries()) {
    if (now > (v?.resetAt || 0)) ipRateMap.delete(ip);
  }
  for (const [ip, v] of statusRateMap.entries()) {
    if (now > (v?.resetAt || 0)) statusRateMap.delete(ip);
  }
}, 15 * 60 * 1000).unref();

function countSavedSessions() {
  try {
    const dirs = fs.readdirSync(sessionsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    return Math.max(sessions.size, dirs.length);
  } catch {
    return sessions.size;
  }
}

function summarizeSessionStates() {
  let openCount = 0;
  let backoffCount = 0;
  for (const entry of sessions.values()) {
    if (entry.status === 'open') openCount += 1;
    else if (
      entry.status === 'conflict_440_backoff' ||
      entry.status === 'reconnecting' ||
      entry.status === 'cooldown_408' ||
      entry.status === 'connecting'
    ) backoffCount += 1;
  }
  return { openCount, backoffCount };
}

function unwrapMsgContent(msg) {
  return deepUnwrapViewOnce(msg);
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
  const prev = recentBotTexts.get(key) || { list: [], lastTouch: Date.now() };
  const arr = [...prev.list, clean].slice(-25);
  recentBotTexts.set(key, { list: arr, lastTouch: Date.now() });
}

function isEchoFromBot(key, m, txt) {
  if (!m?.key?.fromMe) return false;
  if (txt.includes(BOT_HEADER) || txt.includes(BOT_FOOTER)) return true;
  if (txt.startsWith('DIRECT_OK')) return true;
  const norm = normalizeCmdText(txt).slice(0, 300);
  const entry = recentBotTexts.get(key);
  return Boolean(entry?.list?.includes(norm));
}

async function sendBotReply(sock, cleanPhone, jid, text, quoted) {
  rememberBotText(`${cleanPhone}:${jid}`, text);
  return sendLane.enqueue(sock, jid, { text }, quoted ? { quoted } : undefined, 'fast');
}

function isInstantFastCmd(normTxt) {
  return ['ping', '!ping', '.بوت', '.اوامر', 'اوامر', 'معلومات'].includes(normTxt);
}

function sanitizeTtsText(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s،.؟!؟-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

async function fetchTtsAudioBuffer(text) {
  const clean = sanitizeTtsText(text);
  if (!clean) return null;

  const chunks = [];
  for (let i = 0; i < clean.length; i += 170) {
    chunks.push(clean.slice(i, i + 170));
  }

  const buffers = [];
  for (const part of chunks) {
    const googleUrl =
      'https://translate.google.com/translate_tts?ie=UTF-8&tl=ar&client=tw-ob&q=' +
      encodeURIComponent(part);
    const fallbackUrl =
      'https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=ar&client=gtx&q=' +
      encodeURIComponent(part);

    let r = await fetch(googleUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);

    if (!r || !r.ok) {
      r = await fetch(fallbackUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(10000),
      });
    }
    if (!r.ok) throw new Error(`TTS_HTTP_${r.status}`);
    buffers.push(Buffer.from(await r.arrayBuffer()));
  }

  return Buffer.concat(buffers);
}

function getAiSession(key) {
  if (!aiChatSessions.has(key)) {
    aiChatSessions.set(key, { active: false, history: [], profile: {}, lastTouch: Date.now() });
  }
  const s = aiChatSessions.get(key);
  if (!s.profile) s.profile = {};
  s.lastTouch = Date.now();
  return s;
}

function extractUserMemory(session, text) {
  const clean = String(text || '').trim();
  const nameMatch = clean.match(/(?:اسمي|انا اسمي|أنا اسمي|ناديني)\s+([\p{L}\s]{2,28})/u);
  if (nameMatch) {
    const candidate = nameMatch[1].trim().split(/\s+/).slice(0, 2).join(' ');
    if (candidate && !/^(بوت|زينو|ايه|مين|عايز)$/i.test(candidate)) {
      session.profile.name = candidate;
    }
  }
}

function buildSystemPromptForSession(session) {
  const namePart = session?.profile?.name ? ` اسم صاحبك في الشات دلوقتي: ${session.profile.name}.` : '';
  return ZAINO_SYSTEM_PROMPT + namePart;
}

function trySmartLocalAnswer(session, prompt) {
  const q = String(prompt || '').trim();
  if (/^(اسمي ايه|انا مين|أنا مين|عارف اسمي|فاكر اسمي)\??$/i.test(q)) {
    return session?.profile?.name
      ? `أيوة يا ${session.profile.name}، أنا فاكر اسمك طبعاً، مش زهايمر زيك.`
      : 'لسه مقولتليش اسمك يخويا، قولي اسمك وأنا أحفظه.';
  }
  const mathMatch = q.match(/^(?:احسب|كام)?\s*([0-9+\-*/().%\s^]{3,40})$/);
  if (mathMatch) {
    const expr = mathMatch[1].replace(/\^/g, '**').trim();
    if (/^[0-9+\-*/().%\s*]+$/.test(expr) && /[+\-*/%]/.test(expr)) {
      try {
        const val = Function(`"use strict"; return (${expr});`)();
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `الناتج: ${val}`;
        }
      } catch {}
    }
  }
  return null;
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

async function askGeminiFallback(history, systemPrompt = ZAINO_SYSTEM_PROMPT) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw new Error('MISSING_GEMINI_API_KEY');

  const contents = history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(msg.content || '').slice(0, 1800) }],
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
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.72, maxOutputTokens: 700 },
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

async function askGroqChat(history, systemPrompt = ZAINO_SYSTEM_PROMPT) {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  let groqErr = null;

  if (groqKey) {
    const envModel = (process.env.GROQ_MODEL || '').trim();
    const discovered = await fetchAvailableGroqModels(groqKey);
    const models = [...new Set([envModel, 'llama-3.3-70b-versatile', ...discovered].filter(Boolean))];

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
            messages: [{ role: 'system', content: systemPrompt }, ...history],
            max_tokens: 700,
            temperature: 0.72,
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
    return await askGeminiFallback(history, systemPrompt);
  } catch (gemErr) {
    console.error('AI_FALLBACK_FAILED:', groqErr?.message || groqErr, '|', gemErr?.message || gemErr);
    throw groqErr || gemErr;
  }
}

function closeSocketSafely(sock) {
  if (!sock) return;
  try { sock.ev?.removeAllListeners?.('connection.update'); } catch {}
  try { sock.ev?.removeAllListeners?.('messages.upsert'); } catch {}
  try { sock.ev?.removeAllListeners?.('messages.update'); } catch {}
  try { sock.ev?.removeAllListeners?.('messages.delete'); } catch {}
  try { sock.ev?.removeAllListeners?.('creds.update'); } catch {}
  try { sock.ws?.close?.(); } catch {}
  try { sock.end?.(undefined); } catch {}
}

function hasSavedCreds(cleanPhone) {
  const credsPath = path.join(sessionsDir, cleanPhone, 'creds.json');
  return fs.existsSync(credsPath);
}

function scheduleSessionRestart(cleanPhone, delayMs = 15000, reasonCode = '') {
  if (loggedOutPhones.has(cleanPhone)) return;
  if (restartTimers.has(cleanPhone)) return;
  const jitter = Math.floor(Math.random() * 1500);
  const finalDelay = delayMs + jitter;
  console.log(`SAFE_RESTART_QUEUED: ${maskPhone(cleanPhone)} code=${reasonCode || 'none'} in ${finalDelay}ms`);
  const timer = setTimeout(() => {
    restartTimers.delete(cleanPhone);
    if (loggedOutPhones.has(cleanPhone)) return;
    startUserSession(cleanPhone, { forceRestart: true }).catch((err) => {
      console.error('SAFE_RESTART_ERR:', maskPhone(cleanPhone), err?.message || err);
      scheduleSessionRestart(cleanPhone, 60000, 'RETRY_ERR');
    });
  }, finalDelay);
  timer.unref?.();
  restartTimers.set(cleanPhone, timer);
}

async function startUserSession(phone, { forceRestart = false, onCode } = {}) {
  const cleanPhone = normalizePhoneInput(phone);
  if (!cleanPhone) return null;

  loggedOutPhones.delete(cleanPhone);

  if (startingLocks.has(cleanPhone)) {
    return startingLocks.get(cleanPhone);
  }

  const run = async () => {
    if (restartTimers.has(cleanPhone)) {
      clearTimeout(restartTimers.get(cleanPhone));
      restartTimers.delete(cleanPhone);
    }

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

    const prevRetries = existing?.retries || 0;
    const prev408Count = existing?.count408 || 0;
    if (existing?.sock) {
      closeSocketSafely(existing.sock);
      sessions.delete(cleanPhone);
    }

    const authDir = path.join(sessionsDir, cleanPhone);
    fs.mkdirSync(authDir, { recursive: true });
    restoreCredsFromEnvIfNeeded(cleanPhone, authDir);

    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Ubuntu', 'Chrome', '22.04.4'],
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 18000,
      retryRequestDelayMs: 650,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      getMessage: async (key) => getMsgFromCache(key),
      cachedGroupMetadata: async (jid) => {
        const hit = groupMetaCache.get(jid);
        if (hit && Date.now() - hit.ts < GROUP_META_TTL_MS) return hit.data;
        try {
          const meta = await sock.groupMetadata(jid);
          if (meta) groupMetaCache.set(jid, { data: meta, ts: Date.now() });
          return meta;
        } catch {
          return hit?.data || undefined;
        }
      },
    });

    attachChannelHook(sock);

    const entry = {
      sock,
      status: 'connecting',
      code: null,
      lastCode: null,
      retries: prevRetries,
      count408: prev408Count,
      updatedAt: Date.now(),
    };
    sessions.set(cleanPhone, entry);

    sock.ev.on('creds.update', () => {
      Promise.resolve(saveCreds()).catch(() => {});
    });

    sock.ev.on('messages.delete', async (ev) => {
      try {
        for (const k of ev?.keys || []) {
          if (k?.remoteJid && k?.id) { markVoiceNoteDeleted(k.remoteJid, k.id); await markMessageDeleted(k.remoteJid, k.id); }
        }
      } catch {}
    });

    sock.ev.on('messages.update', async (updates) => {
      try {
        for (const u of updates || []) {
          if (u?.update?.message && u?.key?.remoteJid && u?.key?.id) {
            const prev = msgStoreMap.get(`${u.key.remoteJid}:${u.key.id}`);
            const merged = {
              key: { ...(prev?.key || {}), ...u.key },
              message: u.update.message,
              messageTimestamp: prev?.messageTimestamp || Math.floor(Date.now() / 1000),
            };
            storeMsgInCache(merged);
            if (typeof recordIncomingMessage === 'function') {
              recordIncomingMessage(sock, merged).catch(() => {});
            }
          }
          const stub = u?.update?.messageStubType;
          const revoked = stub === 1 || u?.update?.message === null;
          if (revoked && u?.key?.remoteJid && u?.key?.id) {
            markVoiceNoteDeleted(u.key.remoteJid, u.key.id);
            await markMessageDeleted(u.key.remoteJid, u.key.id);
          }
        }
      } catch {}
    });

    sock.ev.on('group-participants.update', async (ev) => {
      if (ev?.id) groupMetaCache.delete(ev.id);
      try { await handleGroupParticipantsEvent(sock, ev); } catch {}
    });

    ensureChannelHookPersistent(sock);
    attachBotEvents(sock, cleanPhone);

    // SERVER_DIRECT_PING
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;

      for (const m of messages || []) {
        try {
          if (!m?.key) continue;
          const jid = m.key.remoteJid || '';
          const msgId = m.key.id || '';

          if (type === 'notify' && msgId && isDuplicateMsg(`${cleanPhone}:${jid}:${msgId}`)) {
            continue;
          }

          if (type !== 'notify') {
            if (m.message) storeMsgInCache(m);
            continue;
          }

          const txt = getTextFromMessage(m);
          if (!txt) {
            if (m.message) {
              storeMsgInCache(m);
              const allMedia = deepExtractAllMedia(m.message);
              for (const med of allMedia) {
                if (isVoiceNoteNode(med.node, med.kind) && msgId) {
                  storeVoiceNoteMeta(jid, msgId, med.node, m.key.participant || '');
                }
              }
              const incomingMedia = allMedia[0];
              if (incomingMedia?.node && msgId && !findCachedMediaOnDisk(msgId)) {
                downloadMediaWithFallback(sock, incomingMedia, m.key, msgId).then((buf) => {
                  if (buf && incomingMedia && isVoiceNoteNode(incomingMedia.node, incomingMedia.kind)) {
                    attachVoiceNoteBuffer(jid, msgId, buf, incomingMedia.node.mimetype);
                  }
                }).catch(() => {});
              }
              if (typeof recordIncomingMessage === 'function') {
                recordIncomingMessage(sock, m).catch(() => {});
              }
            }
            continue;
          }

          const chatKey = `${cleanPhone}:${jid}`;
          if (isEchoFromBot(chatKey, m, txt)) continue;

          const normTxt = normalizeCmdText(txt);

          // رد فوري للأوامر السريعة قبل أي كاش أو تسجيل أو ميديا
          if (isInstantFastCmd(normTxt)) {
            if (normTxt === 'اوامر' || normTxt === '.اوامر') {
              await sendBotReply(sock, cleanPhone, jid, 'الأوامر التجريبية شغالة:\n- .قول <نص>\n- ping\n- اوامر\n- معلومات', m);
            } else if (normTxt === 'معلومات') {
              await sendBotReply(sock, cleanPhone, jid, 'البوت شغال بأمان وبنظام إعادة الاتصال التلقائي الدائم ✅', m);
            } else {
              await sendBotReply(sock, cleanPhone, jid, 'DIRECT_OK ✅ ' + txt, m);
            }
            if (m.message) storeMsgInCache(m);
            continue;
          }

          // تسجيل الكاش والميديا في الخلفية لعدم تعطيل الرد
          if (m.message) {
            storeMsgInCache(m);
            const incomingMedia = deepExtractAllMedia(m.message)[0];
            if (incomingMedia?.node && msgId && !findCachedMediaOnDisk(msgId)) {
              downloadMediaWithFallback(sock, incomingMedia, m.key, msgId).catch(() => {});
            }
            if (typeof recordIncomingMessage === 'function') {
              recordIncomingMessage(sock, m).catch((err) => {
                console.error('RECORD_MEDIA_ERR:', jid, msgId, err?.message || err);
              });
            }
          }

          const session = getAiSession(chatKey);

          if (normTxt === '.وقف') {
            sendLane.stopChat(jid);
            await sendBotReply(sock, cleanPhone, jid, '⛔ تم إيقاف طوابير الشات ده فوراً.', m);
            continue;
          }

          const sayMatch = normTxt.match(/^\.قول(?:\s+([\s\S]+))?$/i);
          if (sayMatch) {
            const phrase = (sayMatch[1] || '').trim();
            if (!phrase) {
              await sendBotReply(sock, cleanPhone, jid, 'اكتب الكلام بعد الأمر، مثال: .قول انت عبيط ولا اي', m);
              continue;
            }
            try {
              const audioBuf = await fetchTtsAudioBuffer(phrase);
              if (!audioBuf?.length) throw new Error('EMPTY_TTS');
              await sendLane.enqueue(
                sock,
                jid,
                { audio: audioBuf, mimetype: 'audio/mpeg', ptt: true },
                { quoted: m },
                'fast'
              );
            } catch (err) {
              console.error('SAY_TTS_ERR:', err?.message || err);
              await sendBotReply(sock, cleanPhone, jid, `معلش الصوت وقع لحظة، بس رسالتك: ${phrase.slice(0, 220)}`, m);
            }
            continue;
          }

          if (normTxt === '.شات افتح') {
            session.active = true;
            await sendBotReply(
              sock,
              cleanPhone,
              jid,
              'تمام، الشات اتفتح! اتكلم معايا براحتك من غير ما تكتب .ai، ولما تخلص اكتب: .شات اقفل',
              m
            );
            continue;
          }

          if (normTxt === '.شات اقفل') {
            session.active = false;
            session.history = [];
            await sendBotReply(sock, cleanPhone, jid, 'تمام، قفلت الشات. اكتب .ai أو .شات افتح وقت ما تحب.', m);
            continue;
          }

          if (normTxt === '.اوامريي') {
            await sendBotReply(
              sock,
              cleanPhone,
              jid,
              'قائمة أوامريي:\n' +
                '- استرجاع ريك (استرجاع الريكوردات الممسوحة)\n' +
                '- .قول <أي جملة> (فويس)\n' +
                '- .ai <سؤال أو بدون>\n' +
                '- .شات افتح / .شات اقفل\n' +
                '- .وقف (إيقاف طوابير الشات)\n' +
                '- .اوامر / اوامر\n' +
                '- .بوت / ping\n' +
                '- معلومات',
              m
            );
            continue;
          }

          const aiMatch = normTxt.match(/^\.ai(?:\s+([\s\S]+))?$/i);
          if (aiMatch) {
            const prompt = (aiMatch[1] || '').trim();
            session.active = true;

            if (!prompt) {
              const greeting = 'إزيك يسطا، قول عايز إيه بدل ما نضيع وقت؟ إحنا في شات مفتوح (ولما تفصل اكتب .شات اقفل).';
              session.history.push({ role: 'assistant', content: greeting });
              session.history = session.history.slice(-14);
              await sendBotReply(sock, cleanPhone, jid, greeting, m);
              continue;
            }

            extractUserMemory(session, prompt);
            const localReply = trySmartLocalAnswer(session, prompt);
            session.history.push({ role: 'user', content: prompt.slice(0, 1800) });
            session.history = session.history.slice(-14);

            if (localReply) {
              session.history.push({ role: 'assistant', content: localReply.slice(0, 1800) });
              session.history = session.history.slice(-14);
              await sendBotReply(sock, cleanPhone, jid, localReply, m);
              continue;
            }

            try {
              const reply = await askGroqChat(session.history, buildSystemPromptForSession(session));
              session.history.push({ role: 'assistant', content: reply.slice(0, 1800) });
              session.history = session.history.slice(-14);
              await sendBotReply(sock, cleanPhone, jid, reply, m);
            } catch (err) {
              const msg = err?.message || String(err);
              console.error('GROQ_AI_ERROR:', msg);
              const userMsg =
                msg === 'MISSING_GROQ_API_KEY'
                  ? 'مفتاح GROQ_API_KEY مش متظبط في Railway.'
                  : 'حصلت مشكلة لحظية في الرد، جرب تاني.';
              await sendBotReply(sock, cleanPhone, jid, userMsg, m);
            }
            continue;
          }

          if (session.active && !normTxt.startsWith('.') && !normTxt.startsWith('!')) {
            extractUserMemory(session, normTxt);
            const localReply = trySmartLocalAnswer(session, normTxt);
            session.history.push({ role: 'user', content: normTxt.slice(0, 1800) });
            session.history = session.history.slice(-14);

            if (localReply) {
              session.history.push({ role: 'assistant', content: localReply.slice(0, 1800) });
              session.history = session.history.slice(-14);
              await sendBotReply(sock, cleanPhone, jid, localReply, m);
              continue;
            }

            try {
              const reply = await askGroqChat(session.history, buildSystemPromptForSession(session));
              session.history.push({ role: 'assistant', content: reply.slice(0, 1800) });
              session.history = session.history.slice(-14);
              await sendBotReply(sock, cleanPhone, jid, reply, m);
            } catch (err) {
              const msg = err?.message || String(err);
              console.error('GROQ_AI_ERROR:', msg);
              await sendBotReply(sock, cleanPhone, jid, 'حصلت مشكلة لحظية في الرد، جرب تاني.', m);
            }
            continue;
          }

          if (/^استرجاع\s+ريك$/i.test(normTxt)) {
            if (!isVoiceRestoreDeveloper(sock, m, cleanPhone)) {
              await sendBotReply(
                sock,
                cleanPhone,
                jid,
                '⛔ الأمر ده للمطورين فقط.',
                m
              );
              continue;
            }
            const deletedVoices = collectDeletedVoiceNotesForChat(jid);
            if (!deletedVoices.length) {
              await sendBotReply(
                sock,
                cleanPhone,
                jid,
                '⚠️ مفيش ريكوردات ممسوحة متسجلة في الشات ده (لازم الريك يكون اتبعت والسيرفر شغال قبل ما يتمسح).',
                m
              );
              continue;
            }

            let restoredCount = 0;
            let missedCount = 0;

            for (const vEntry of deletedVoices) {
              let buf = vEntry.buf;
              if (!buf || !buf.length) {
                buf = await downloadMediaWithFallback(
                  sock,
                  { kind: 'audio', node: vEntry.node },
                  { remoteJid: vEntry.jid, id: vEntry.id, participant: vEntry.participant },
                  vEntry.id
                );
                if (buf && buf.length) {
                  attachVoiceNoteBuffer(vEntry.jid, vEntry.id, buf, vEntry.mimetype);
                }
              }

              if (!buf || !buf.length) {
                const diskPath = findCachedMediaOnDisk(vEntry.id);
                if (diskPath && fs.existsSync(diskPath) && !diskPath.endsWith('.cache')) {
                  try {
                    buf = fs.readFileSync(diskPath);
                  } catch {}
                }
              }

              if (buf && buf.length) {
                await sendLane.enqueue(
                  sock,
                  jid,
                  {
                    audio: buf,
                    mimetype: vEntry.mimetype || 'audio/ogg; codecs=opus',
                    ptt: true,
                  },
                  { quoted: m },
                  'fast'
                );
                vEntry.deleted = false;
                restoredCount += 1;
              } else {
                missedCount += 1;
              }
            }

            if (!restoredCount) {
              await sendBotReply(
                sock,
                cleanPhone,
                jid,
                '⚠️ لقيت ريكوردات ممسوحة بس ملفاتها الصوتية مش متخزنة في الكاش (اتمسحت قبل حفظ البافر).',
                m
              );
            } else if (missedCount > 0) {
              await sendBotReply(
                sock,
                cleanPhone,
                jid,
                `🎙️ تم استرجاع ${restoredCount} ريكورد ممسوح (وفيه ${missedCount} مقدرتش أجيب ملفه من الكاش).`,
                m
              );
            }
            continue;
          }

          if (/^(\.فك|فك|\.فك_ميديا|\.فك_الكل)(?:\s|$)/i.test(normTxt)) {
            const target = await resolveTargetForFakPro(sock, jid, m);
            const extraSnap = (() => {
              try {
                if (!fs.existsSync(extraDataPath)) return null;
                const raw = JSON.parse(fs.readFileSync(extraDataPath, 'utf8'));
                const msgs = raw?.messages || raw?.deletedMessages || {};
                const hitId = target.stanzaId || m?.key?.id;
                if (hitId && msgs[hitId]) return msgs[hitId];
                const list = Array.isArray(raw?.recentMessages) ? raw.recentMessages : [];
                return hitId ? list.find((x) => x?.id === hitId || x?.key?.id === hitId) || null : null;
              } catch {
                return null;
              }
            })();

            const diskCachePath = findCachedMediaOnDisk(target.stanzaId, m?.key?.id);
            const extraMediaPath =
              extraSnap?.mediaPath || extraSnap?.filePath || extraSnap?.cachePath || diskCachePath || null;
            const extraText = extraSnap?.text || extraSnap?.body || extraSnap?.caption || '';

            if (!target.candidates?.length && !target.text && !extraMediaPath && !extraText) {
              await sendBotReply(
                sock,
                cleanPhone,
                jid,
                '⚠️ رد (Reply) على صورة/فيديو/صوت/ملف/View Once أو رسالة محذوفة واكتب *.فك*، أو ابعت الميديا مباشرة مع *.فك*.',
                m
              );
              continue;
            }

            let sentSomething = false;
            const caption =
              '🔓 *تم الفك بنجاح (ZAINO ULTRA FAK MAX)*\n' +
              (target.media?.node?.caption ? `📝 النص: ${target.media.node.caption}` : '');

            for (const cand of target.candidates || []) {
              const buf = await downloadMediaWithFallback(
                sock,
                cand,
                target.cachedEntry?.key || m.key,
                target.stanzaId || m.key?.id
              );
              if (!buf || !buf.length) continue;
              if (cand.kind === 'image') {
                await sendLane.enqueue(sock, jid, { image: buf, caption }, { quoted: m }, 'fast');
              } else if (cand.kind === 'video') {
                await sendLane.enqueue(sock, jid, { video: buf, caption }, { quoted: m }, 'fast');
              } else if (cand.kind === 'audio') {
                await sendLane.enqueue(
                  sock,
                  jid,
                  { audio: buf, mimetype: cand.node?.mimetype || 'audio/mp4', ptt: Boolean(cand.node?.ptt) },
                  { quoted: m },
                  'fast'
                );
              } else if (cand.kind === 'sticker') {
                await sendLane.enqueue(sock, jid, { sticker: buf }, { quoted: m }, 'fast');
              } else {
                await sendLane.enqueue(
                  sock,
                  jid,
                  {
                    document: buf,
                    mimetype: cand.node?.mimetype || 'application/octet-stream',
                    fileName: cand.node?.fileName || 'unlocked_file',
                    caption,
                  },
                  { quoted: m },
                  'fast'
                );
              }
              sentSomething = true;
              break;
            }

            if (!sentSomething && extraMediaPath && fs.existsSync(extraMediaPath) && !extraMediaPath.endsWith('.cache')) {
              const diskBuf = fs.readFileSync(extraMediaPath);
              if (diskBuf.length > 0) {
                const ext = path.extname(extraMediaPath).toLowerCase();
                if (['.jpg', '.jpeg', '.png'].includes(ext)) await sendLane.enqueue(sock, jid, { image: diskBuf, caption }, { quoted: m }, 'fast');
                else if (['.mp4', '.mov', '.mkv'].includes(ext)) await sendLane.enqueue(sock, jid, { video: diskBuf, caption }, { quoted: m }, 'fast');
                else if (['.ogg', '.mp3', '.m4a', '.opus'].includes(ext)) {
                  await sendLane.enqueue(sock, jid, { audio: diskBuf, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m }, 'fast');
                } else if (ext === '.webp') await sendLane.enqueue(sock, jid, { sticker: diskBuf }, { quoted: m }, 'fast');
                else await sendLane.enqueue(sock, jid, { document: diskBuf, fileName: path.basename(extraMediaPath), caption }, { quoted: m }, 'fast');
                sentSomething = true;
              }
            }

            const finalText = target.text || extraText;
            if (!sentSomething && finalText) {
              await sendBotReply(sock, cleanPhone, jid, `🔓 *تم فك الرسالة:*\n${finalText}`, m);
              sentSomething = true;
            }

            if (!sentSomething) {
              await sendBotReply(
                sock,
                cleanPhone,
                jid,
                '⚠️ الرسالة دي وصلت من واتساب بدون mediaKey/مفاتيح تشفير في الـ payload؛ لو الميديا وصلت بعد تشغيل السيرفر بتتسجل تلقائي في media_cache.',
                m
              );
            }
            continue;
          }

          try {
            if (await handleExtraCommands({ sock, m, jid, txt, cleanPhone })) continue;
          } catch (e) {
            console.error('EXTRA_CMD_ERR:', e?.message || e);
          }
        } catch (msgErr) {
          console.error('MSG_HANDLER_ERR:', msgErr?.message || msgErr);
        }
      }
    });

    if (!sock.authState.creds.registered && onCode) {
      setTimeout(async () => {
        try {
          const rawCode = await sock.requestPairingCode(cleanPhone);
          const formatted = String(rawCode || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
          entry.code = formatted;
          entry.status = 'pairing';
          entry.updatedAt = Date.now();
          onCode(formatted, null, 'pairing');
        } catch (e) {
          onCode(null, e?.message || 'فشل طلب كود الربط', 'error');
        }
      }, 2200);
    }

    sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
      const statusCode = Number(lastDisconnect?.error?.output?.statusCode || 0);
      console.log('CONN_UPDATE:', maskPhone(cleanPhone), connection, statusCode || '');
      entry.updatedAt = Date.now();

      if (connection === 'open') {
        entry.status = 'open';
        entry.code = null;
        entry.retries = 0;
        entry.count408 = 0;
        entry.lastCode = null;
        loggedOutPhones.delete(cleanPhone);
        registerInstallerOwner(cleanPhone);
      } else if (connection === 'close') {
        if (sessions.get(cleanPhone)?.sock === sock) {
          sessions.delete(cleanPhone);
        }
        closeSocketSafely(sock);

        if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
          console.warn('SESSION_LOGGED_OUT:', maskPhone(cleanPhone));
          loggedOutPhones.add(cleanPhone);
          if (restartTimers.has(cleanPhone)) {
            clearTimeout(restartTimers.get(cleanPhone));
            restartTimers.delete(cleanPhone);
          }
          fs.rmSync(authDir, { recursive: true, force: true });
          return;
        }

        const is408 = statusCode === 408;
        const isConflict440 = statusCode === 440;
        const nextRetries = (entry.retries || 0) + 1;
        const next408 = is408 ? (entry.count408 || 0) + 1 : 0;

        if (is408 && next408 >= MAX_408_BEFORE_COOLDOWN) {
          console.warn('SESSION_COOLDOWN_408:', maskPhone(cleanPhone), 'auto-retry in 5m');
          sessions.set(cleanPhone, {
            sock: null,
            status: 'cooldown_408',
            code: null,
            lastCode: 408,
            retries: 0,
            count408: 0,
            updatedAt: Date.now(),
          });
          scheduleSessionRestart(cleanPhone, 5 * 60 * 1000, 'COOLDOWN_408');
          return;
        }

        const baseDelay = isConflict440 ? 35000 : is408 ? 18000 : 9000;
        const delayMs = Math.min(5 * 60 * 1000, baseDelay * Math.pow(2, Math.max(0, nextRetries - 1)));

        sessions.set(cleanPhone, {
          sock: null,
          status: isConflict440 ? 'conflict_440_backoff' : 'reconnecting',
          code: null,
          lastCode: statusCode || null,
          retries: nextRetries,
          count408: next408,
          updatedAt: Date.now(),
        });

        scheduleSessionRestart(cleanPhone, Math.round(delayMs), statusCode || 'CLOSE');
      }
    });

    return sock;
  };

  const promise = run().finally(() => {
    if (startingLocks.get(cleanPhone) === promise) {
      startingLocks.delete(cleanPhone);
    }
  });
  startingLocks.set(cleanPhone, promise);
  return promise;
}

async function autoLoadSavedSessions() {
  if (autoLoadRunning) return 0;
  autoLoadRunning = true;
  let loaded = 0;
  try {
    const envPhone = normalizePhoneInput(process.env.SESSION_PHONE || '');
    if (envPhone && (process.env.SESSION_B64 || process.env.WA_CREDS_B64)) {
      restoreCredsFromEnvIfNeeded(envPhone, path.join(sessionsDir, envPhone));
    }

    const dirs = fs
      .readdirSync(sessionsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => normalizePhoneInput(d.name))
      .filter((p) => p.length >= 8 && !loggedOutPhones.has(p))
      .slice(0, MAX_ACTIVE_SESSIONS);

    for (const phone of dirs) {
      if (!hasSavedCreds(phone)) continue;
      if (sessions.has(phone) || startingLocks.has(phone)) continue;

      console.log('AUTO_LOAD_SESSION:', maskPhone(phone));
      await startUserSession(phone, { forceRestart: false }).catch((err) => {
        console.error('AUTO_LOAD_ERR:', maskPhone(phone), err?.message || err);
      });
      loaded += 1;
      await new Promise((r) => setTimeout(r, 3200));
    }
  } catch (e) {
    console.error('AUTO_LOAD_SCAN_ERR:', e?.message || e);
  } finally {
    autoLoadRunning = false;
  }
  return loaded;
}

// حارس دائم (ALWAYS-ON WATCHDOG)
setInterval(() => {
  const now = Date.now();
  for (const [phone, entry] of sessions.entries()) {
    if (loggedOutPhones.has(phone)) continue;
    if (entry.status === 'open' || entry.status === 'pairing') continue;
    if (entry.status === 'connecting' && now - (entry.updatedAt || 0) <= 150 * 1000) continue;
    if (restartTimers.has(phone) || startingLocks.has(phone)) continue;
    if (now - (entry.updatedAt || 0) > 85 * 1000) {
      console.log('WATCHDOG_AUTO_RECONNECT:', maskPhone(phone), entry.status);
      scheduleSessionRestart(phone, 10000, 'WATCHDOG');
    }
  }
  autoLoadSavedSessions().catch(() => {});
}, 85 * 1000).unref();

app.get('/health', (_req, res) => {
  const state = summarizeSessionStates();
  const memMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
  res.json({
    ok: true,
    activeSessions: sessions.size,
    openSessions: state.openCount,
    backoffSessions: state.backoffCount,
    maxSessions: MAX_ACTIVE_SESSIONS,
    rssMb: memMb,
    uptimeSec: Math.floor((Date.now() - SERVER_BOOT_AT) / 1000),
  });
});

app.get('/api/ping', (_req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

app.get('/api/stats', (_req, res) => {
  const state = summarizeSessionStates();
  res.json({
    linkedAccounts: countSavedSessions(),
    activeSessions: sessions.size,
    openSessions: state.openCount,
    backoffSessions: state.backoffCount,
    maxSessions: MAX_ACTIVE_SESSIONS,
    ownersCount: runtimeOwners.size,
    uptimeSec: Math.floor((Date.now() - SERVER_BOOT_AT) / 1000),
    uptimeLabel: '24/7',
    pairTimeLabel: '~10s',
  });
});

app.get('/api/session-status', (req, res) => {
  const ip = getClientIp(req);
  if (!checkStatusRateLimit(ip)) {
    return res.status(429).json({ error: 'محاولات كثيرة، انتظر قليلاً' });
  }
  const cleanPhone = normalizePhoneInput(req.query?.phone);
  if (!cleanPhone || cleanPhone.length < 8) {
    return res.status(400).json({ error: 'رقم غير صالح' });
  }
  if (loggedOutPhones.has(cleanPhone)) {
    return res.json({ maskedPhone: maskPhone(cleanPhone), status: 'logged_out' });
  }
  const entry = sessions.get(cleanPhone);
  if (!entry) {
    return res.json({
      maskedPhone: maskPhone(cleanPhone),
      status: hasSavedCreds(cleanPhone) ? 'saved_waiting' : 'offline',
    });
  }
  return res.json({
    maskedPhone: maskPhone(cleanPhone),
    status: entry.status,
    retries: entry.retries || 0,
    updatedAt: entry.updatedAt,
  });
});

app.post('/api/session/action', (_req, res) => {
  return res.status(403).json({ error: 'تم تعطيل إجراءات التحكم بالجلسات لحماية الحسابات' });
});

app.get('/api/media/search', async (req, res) => {
  const q = String(req.query?.q || '').trim();
  if (!q) return res.status(400).json({ error: 'اكتب اسم الأغنية أو الفنان' });
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&limit=6`;
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
    const data = await r.json().catch(() => ({}));
    const items = (data?.results || []).map((it) => ({
      title: it.trackName || 'بدون عنوان',
      artist: it.artistName || '',
      artwork: (it.artworkUrl100 || '').replace('100x100', '300x300'),
      previewUrl: it.previewUrl || '',
      trackViewUrl: it.trackViewUrl || '',
    }));
    res.json({ items });
  } catch {
    res.status(502).json({ error: 'تعذر البحث حالياً' });
  }
});

app.post('/api/media/download', async (req, res) => {
  const rawUrl = String(req.body?.url || '').trim();
  const format = req.body?.format === 'mp4' ? 'mp4' : 'mp3';
  if (!/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ error: 'حط لينك صحيح يبدأ بـ http أو https' });
  }
  try {
    const args =
      format === 'mp3'
        ? ['-x', '--audio-format', 'mp3', '--no-playlist', '--dump-single-json', rawUrl]
        : ['-f', 'best[ext=mp4]/best', '--no-playlist', '--dump-single-json', rawUrl];
    const { stdout } = await execFileAsync('yt-dlp', args, { timeout: 25000 });
    const info = JSON.parse(stdout || '{}');
    const directUrl = info.url || info.webpage_url || '';
    if (!directUrl) return res.status(502).json({ error: 'لم يتم استخراج رابط التحميل' });
    res.json({
      title: info.title || 'Media',
      format,
      downloadUrl: directUrl,
    });
  } catch {
    res.status(501).json({
      error: 'أداة yt-dlp غير مفعّلة على السيرفر حالياً؛ جرّب البحث بالاسم للمعاينة أو استخدم رابط مباشر.',
    });
  }
});


const COMMAND_CATEGORIES = {
  system: {
    id: 'system',
    title: 'النظام والتحكم',
    icon: '⚙️',
    count: 23,
    commands: [
      { cmd: '.اوامر', desc: 'قائمة الأوامر (اوامر / .امر / امر / .هيلب / !help)' },
      { cmd: '.شرح', desc: 'شرح الأوامر (شرح)' },
      { cmd: '.وقف', desc: 'إيقاف طوابير الشات (وقف)' },
      { cmd: '.بوت اصحي', desc: 'تشغيل البوت (بوت اصحي / .بوت اصحى / بوت اصحى)' },
      { cmd: '.بوت نام', desc: 'إيقاف مؤقت للبوت' },
      { cmd: '.بوت خاص', desc: 'الوضع الخاص (ايقاف / الغاء / off / قفل / تشغيل / تفعيل / on)' },
      { cmd: '.مود خاص', desc: 'تفعيل الوضع الخاص (مود خاص)' },
      { cmd: '.مود عام', desc: 'تفعيل الوضع العام (مود عام)' },
      { cmd: '.خاصص', desc: 'خاصص' },
      { cmd: '.عامم', desc: 'عامم' },
      { cmd: '.ايقاف تصحيح', desc: 'إيقاف التصحيح (ايقاف تصحيح / .ايقاف_تصحيح)' },
      { cmd: '.تشغيل تصحيح', desc: 'تشغيل التصحيح (تشغيل تصحيح / .تشغيل_تصحيح)' },
      { cmd: '.فحص_مكتبات', desc: 'فحص المكتبات' },
      { cmd: '.نسخه', desc: 'عرض نسخة البوت' },
      { cmd: '.حاله_السيرفر', desc: 'حالة السيرفر (.حالة_السيرفر / حاله السيرفر)' },
      { cmd: '.المطور', desc: 'معلومات المطور' },
      { cmd: '.جلسات', desc: 'إدارة الجلسات (جلسات)' },
      { cmd: 'ping', desc: 'فحص سرعة الاستجابة' },
      { cmd: 'معلومات', desc: 'معلومات البوت' },
      { cmd: '.وقت', desc: 'الوقت الحالي' },
      { cmd: '.تاريخ', desc: 'التاريخ الحالي' },
      { cmd: '.شات افتح', desc: 'فتح شات مفتوح' },
      { cmd: '.شات اقفل', desc: 'قفل الشات المفتوح' },
    ],
  },
  crash: {
    id: 'crash',
    title: 'الكراش والهجوم والمحاكاة',
    icon: '💥',
    count: 13,
    commands: [
      { cmd: '.كراش تدمير', desc: 'كراش تدمير' },
      { cmd: '.كراش', desc: 'كراش قياسي' },
      { cmd: '.كراتش', desc: 'كراتش' },
      { cmd: '.كرتش', desc: 'كرتش' },
      { cmd: '.كراشش', desc: 'كراشش' },
      { cmd: '.كراش-الجروب', desc: 'كراش الجروب' },
      { cmd: '.حاله_كرتش', desc: 'حالة الكراش (.حالة_كرتش)' },
      { cmd: '.طير', desc: 'كراش طير' },
      { cmd: '.رخامهه', desc: 'رخامهه' },
      { cmd: '.رخامه', desc: 'رخامه' },
      { cmd: '.رشق', desc: 'رشق (رشق)' },
      { cmd: '.رشقق', desc: 'رشقق (رشقق)' },
      { cmd: '.سبام مكالمات', desc: 'سبام مكالمات (.سبام_مكالمات)' },
    ],
  },
  admin: {
    id: 'admin',
    title: 'إدارة الجروب',
    icon: '🛡️',
    count: 25,
    commands: [
      { cmd: 'منشن', desc: 'منشن جماعي (.منشن)' },
      { cmd: '.برا', desc: 'برا (برا)' },
      { cmd: '.طرد', desc: 'طرد عضو (طرد)' },
      { cmd: '.كتم', desc: 'كتم عضو (كتم)' },
      { cmd: '.فك كتم', desc: 'فك الكتم (.الغاء_كتم / فك الكتم)' },
      { cmd: '.تحذير', desc: 'تحذير عضو (.تحذيرات)' },
      { cmd: '.فك تحذير', desc: 'إزالة تحذير' },
      { cmd: '.منع كلمه', desc: 'منع كلمة (.منع كلمة)' },
      { cmd: '.السماح بكلمه', desc: 'السماح بكلمة (.السماح بكلمة)' },
      { cmd: '.الكلمات الممنوعه', desc: 'الكلمات الممنوعة (.الكلمات الممنوعة)' },
      { cmd: '.سماح_سبام', desc: 'سماح سبام (سماح سبام / .سماح سبام)' },
      { cmd: '.مضاد_سبام', desc: 'مضاد سبام (.مضاد_سبام ايقاف)' },
      { cmd: '.رول', desc: 'ترقية (ترقية / .ترقية)' },
      { cmd: '.خفض', desc: 'خفض رتبة (خفض / .تنزيل)' },
      { cmd: '.قفل_الجروب', desc: 'قفل الجروب (قفل الجروب)' },
      { cmd: '.فتح_الجروب', desc: 'فتح الجروب (فتح الجروب)' },
      { cmd: '.ترحيب', desc: 'تفعيل/ضبط الترحيب' },
      { cmd: '.وداع', desc: 'تفعيل/ضبط الوداع' },
      { cmd: '.زرف', desc: 'أمر زرف' },
      { cmd: '.نسخ الجروب', desc: 'نسخ الجروب (.نسخ)' },
      { cmd: '.لصق الجروب', desc: 'لصق الجروب (.لصق / لصق الجروب)' },
      { cmd: '.معلومات_الجروب', desc: 'معلومات الجروب' },
      { cmd: '.قوانين', desc: 'قوانين الجروب' },
    ],
  },
  media: {
    id: 'media',
    title: 'الوسائط والاسترجاع',
    icon: '🎬',
    count: 17,
    commands: [
      { cmd: '.قول', desc: 'تحويل نص لفويس (قول)' },
      { cmd: '.فك', desc: 'فك الوسائط والرسائل (فك)' },
      { cmd: '.كشف', desc: 'كشف (.كشف_قوي / .كشف قوي)' },
      { cmd: '.عرض', desc: 'عرض' },
      { cmd: '.عرضض', desc: 'عرضض (.عرضض_قوي / عرضض)' },
      { cmd: '.استرجاع_رسائل', desc: 'استرجاع الرسائل (استرجاع الرسائل / استرجاع)' },
      { cmd: '.استرجاع_صوره', desc: 'استرجاع الصور (.استرجاع صوره)' },
      { cmd: '.استرجاع فيديو', desc: 'استرجاع الفيديو (.استرجاع_فيديو / استرجاع فيديو)' },
      { cmd: 'استرجاع ريك', desc: 'استرجاع الريكوردات الممسوحة' },
      { cmd: '.سحب_صوره', desc: 'سحب صورة (سحب صورة / .سحب صورة)' },
      { cmd: '.ستيكر', desc: 'تحويل لملصق (ستيكر)' },
      { cmd: '.ستيكر صوتي', desc: 'ملصق صوتي (.ستيكر_صوتي)' },
      { cmd: '.ازاله خلفيه', desc: 'إزالة الخلفية (ازاله خلفيه / .ازاله_خلفيه)' },
      { cmd: '.ايديت', desc: 'تعديل (ايديت)' },
      { cmd: '.شيل', desc: 'شيل (شيل)' },
      { cmd: '.mp3', desc: 'تحويل لصوت MP3' },
      { cmd: '.رابط', desc: 'استخراج رابط (رابط)' },
    ],
  },
  ai: {
    id: 'ai',
    title: 'الذكاء والبحث والتذكير',
    icon: '🤖',
    count: 9,
    commands: [
      { cmd: '.ai', desc: 'المحادثة الذكية' },
      { cmd: '.بحث', desc: 'بحث (بحث)' },
      { cmd: '.سكربت', desc: 'توليد سكربت' },
      { cmd: '.ترجمه', desc: 'ترجمة النصوص' },
      { cmd: '.عكس', desc: 'عكس النص' },
      { cmd: '.اختار', desc: 'اختيار عشوائي' },
      { cmd: '.زكرني', desc: 'تذكير (زكرني)' },
      { cmd: '.تذكيرات', desc: 'عرض التذكيرات' },
      { cmd: '.ملخص', desc: 'تلخيص النص' },
    ],
  },
  economy: {
    id: 'economy',
    title: 'الاقتصاد والتحديات',
    icon: '🎮',
    count: 25,
    commands: [
      { cmd: '.بروفايلي', desc: 'عرض البروفايل' },
      { cmd: '.نظام', desc: 'نظام الاقتصاد' },
      { cmd: '.مكافاه', desc: 'المكافأة اليومية' },
      { cmd: '.بنك', desc: 'رصيد البنك' },
      { cmd: '.تحويل', desc: 'تحويل رصيد' },
      { cmd: '.توب', desc: 'المتصدرين' },
      { cmd: '.درع', desc: 'تفعيل درع' },
      { cmd: '.سرقه', desc: 'محاولة سرقة' },
      { cmd: '.غاره', desc: 'غارة' },
      { cmd: '.مبارزه', desc: 'مبارزة (.مبارزة)' },
      { cmd: '.قبول', desc: 'قبول تحدي' },
      { cmd: '.رفض', desc: 'رفض تحدي' },
      { cmd: '.ضرب', desc: 'ضرب' },
      { cmd: '.مراوغه', desc: 'مراوغة' },
      { cmd: '.روليت_روسي', desc: 'روليت روسي' },
      { cmd: '.رهان_نرد', desc: 'رهان نرد' },
      { cmd: '.تصويت', desc: 'تصويت' },
      { cmd: '.مافيا', desc: 'لعبة مافيا' },
      { cmd: '.ممنوع', desc: 'لعبة الممنوع' },
      { cmd: '.فيلم', desc: 'حزورة فيلم' },
      { cmd: '.مين_قالها', desc: 'مين قالها' },
      { cmd: 'xo', desc: 'لعبة إكس أو (1-9)' },
      { cmd: '.نرد', desc: 'رمي نرد' },
      { cmd: '.عمله', desc: 'رمي عملة' },
    ],
  },
  fun: {
    id: 'fun',
    title: 'الترفيه والردود والمعلومات',
    icon: '😂',
    count: 55,
    commands: [
      { cmd: '.نكته', desc: 'نكتة (نكته)' },
      { cmd: '.انصحني', desc: 'نصيحة (انصحني)' },
      { cmd: '.ديني', desc: 'معلومة دينية (ديني)' },
      { cmd: '.رعب', desc: 'قصة رعب (رعب)' },
      { cmd: '.لو_خيروك', desc: 'لو خيروك' },
      { cmd: '.لعبه_اسئله', desc: 'لعبة أسئلة' },
      { cmd: '.حقيقه', desc: 'حقيقة (فضاء / محيط / ارض)' },
      { cmd: '.فضيحه', desc: 'إفيه فضيحة' },
      { cmd: '.تحقيق', desc: 'تحقيق كوميدي' },
      { cmd: '.تنبؤ', desc: 'تنبؤ' },
      { cmd: '.خمن_عمري', desc: 'خمن عمري' },
      { cmd: '.حظك', desc: 'حظك اليوم' },
      { cmd: '.حب', desc: 'نسبة حب' },
      { cmd: '.تعاف', desc: 'تعاف' },
      { cmd: '.لوح', desc: 'لوح' },
      { cmd: '.صوت', desc: 'صوت' },
      { cmd: '.اظهار_رقم', desc: 'إظهار رقم' },
      { cmd: '.نسبه_غباء', desc: 'نسبة غباء' },
      { cmd: '.نسبه_ذكاء', desc: 'نسبة ذكاء' },
      { cmd: '.نسبه_هبد', desc: 'نسبة هبد' },
      { cmd: '.فزوره', desc: 'فزورة' },
      { cmd: '.لغز', desc: 'لغز' },
      { cmd: '.دعاء', desc: 'دعاء' },
      { cmd: '.اذكار', desc: 'أذكار' },
      { cmd: '.صراحه', desc: 'صراحة' },
      { cmd: '.تحدي', desc: 'تحدي' },
      { cmd: '.مقارنه', desc: 'مقارنة' },
      { cmd: '.مزاج', desc: 'مزاج' },
      { cmd: '.طاقه', desc: 'طاقة' },
      { cmd: '.بطاريه', desc: 'بطارية' },
      { cmd: '.شحن', desc: 'شحن' },
      { cmd: '.سؤال_عشوائي', desc: 'سؤال عشوائي' },
      { cmd: '.مين_حبيبي', desc: 'مين حبيبي' },
      { cmd: '.مراتي', desc: 'مراتي' },
      { cmd: '.طلقي', desc: 'طلقي' },
      { cmd: '.نور_عيوني', desc: 'نور عيوني (.نور عيني / نور عيني)' },
      { cmd: '.زين_بيحب_رينو', desc: 'إفيه زين ورينو' },
      { cmd: '.بحبك_اوي_يرنودتي', desc: 'إفيه رنودتي' },
      { cmd: '.بحبك', desc: 'بحبك' },
      { cmd: '.مش_بحبك', desc: 'مش بحبك' },
      { cmd: '.زهقان', desc: 'زهقان' },
      { cmd: '.مجال', desc: 'مجال' },
      { cmd: '.زينو', desc: 'إفيه زينو' },
      { cmd: '.عمك', desc: 'إفيه عمك' },
      { cmd: '.استفسار', desc: 'استفسار' },
      { cmd: '.بوت', desc: 'فحص البوت' },
    ],
  },
  confirm: {
    id: 'confirm',
    title: 'ردود تصحيح الأمر المقترح',
    icon: '✅',
    count: 4,
    commands: [
      { cmd: 'تنفيذ', desc: 'تنفيذ الأمر المقترح (نفذ / تنفيذ الامر / تنفيذ الأمر)' },
      { cmd: 'الغاء', desc: 'إلغاء الأمر المقترح (إلغاء / الغاء الامر / إلغاء الأمر)' },
    ],
  },
};

app.get('/api/commands-menu', (_req, res) => {
  res.json({ categories: Object.values(COMMAND_CATEGORIES) });
});

app.get('/', (_req, res) => {
  const initialLinked = countSavedSessions();
  res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 — SKY SILVER ULTRA</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root{
      --bg:#050f1d;
      --surface:#0c1d33;
      --sky-core:#0284c7;
      --sky-bright:#38bdf8;
      --sky-mist:#bae6fd;
      --silver:#e2e8f0;
      --silver-glow:#f8fafc;
      --ice:#7dd3fc;
      --emerald:#10b981;
      --text:#f8fafc;
      --muted:#cbd5e1;
    }
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{
      margin:0;min-height:100vh;font-family:'Cairo',system-ui,sans-serif;color:var(--text);
      background:
        radial-gradient(ellipse at 14% 6%, rgba(56,189,248,0.34), transparent 40%),
        radial-gradient(ellipse at 88% 12%, rgba(226,232,240,0.24), transparent 36%),
        radial-gradient(ellipse at 50% 96%, rgba(2,132,199,0.32), transparent 48%),
        linear-gradient(180deg, #071930 0%, #040c18 100%);
      padding:16px 16px 128px;overflow-x:hidden;
    }
    .edge-led{
      position:fixed;top:0;bottom:0;width:9px;pointer-events:none;z-index:30;
      overflow:visible;border-radius:999px;
      background:linear-gradient(180deg, rgba(56,189,248,0.28), rgba(248,250,252,0.45), rgba(2,132,199,0.28));
      box-shadow:0 0 18px rgba(56,189,248,0.85), 0 0 38px rgba(125,211,252,0.65), inset 0 0 8px #ffffff;
    }
    .edge-led.left{left:2px}
    .edge-led.right{right:2px}
    .edge-led::before{
      content:"";position:absolute;inset:-6px -8px;border-radius:999px;
      background:radial-gradient(circle at 50% 50%, rgba(56,189,248,0.55), transparent 72%);
      filter:blur(8px);animation:ledPulse 1.8s ease-in-out infinite alternate;
    }
    .edge-led::after{
      content:"";position:absolute;left:-2px;right:-2px;top:-55%;height:210%;
      border-radius:999px;
      background:linear-gradient(180deg,
        transparent 0%,
        rgba(56,189,248,0.95) 18%,
        #ffffff 38%,
        #7dd3fc 52%,
        #ffffff 66%,
        rgba(2,132,199,0.95) 84%,
        transparent 100%);
      box-shadow:0 0 24px #38bdf8, 0 0 48px #bae6fd;
      animation:edgeScan 2.1s linear infinite;will-change:transform;
    }
    @keyframes ledPulse{0%{opacity:.72;filter:blur(7px)}100%{opacity:1;filter:blur(12px)}}
    .edge-led.right::after{animation-direction:reverse}
    @keyframes edgeScan{0%{transform:translate3d(0,-25%,0)}100%{transform:translate3d(0,25%,0)}}
    .wrap{position:relative;z-index:2;width:100%;max-width:600px;margin:0 auto}
    .ticker{
      overflow:hidden;white-space:nowrap;background:rgba(8,23,44,0.9);
      border:1px solid rgba(186,230,253,0.52);border-radius:999px;
      padding:8px 16px;margin-bottom:13px;backdrop-filter:blur(14px);
      box-shadow:0 0 28px rgba(56,189,248,0.25);
    }
    .ticker-track{display:inline-block;padding-right:100%;animation:marquee 17s linear infinite;font-size:12.5px;font-weight:900;color:var(--sky-mist)}
    @keyframes marquee{0%{transform:translate3d(0,0,0)}100%{transform:translate3d(100%,0,0)}}
    .topbar{
      display:flex;align-items:center;justify-content:space-between;gap:10px;
      background:linear-gradient(145deg, rgba(18,46,82,0.92), rgba(5,13,26,0.96));
      border:1px solid rgba(186,230,253,0.46);border-radius:22px;
      padding:11px 15px;margin-bottom:14px;backdrop-filter:blur(16px);
      box-shadow:0 14px 36px rgba(2,10,23,0.62);
    }
    .live-pill{
      display:inline-flex;align-items:center;gap:7px;
      background:#07182d;border:1px solid rgba(56,189,248,0.65);
      color:var(--sky-mist);font-size:11.5px;font-weight:900;padding:6px 12px;border-radius:999px;
    }
    .live-dot{width:8px;height:8px;border-radius:50%;background:#34d399;box-shadow:0 0 12px #34d399;animation:pulseDot 1.5s infinite}
    @keyframes pulseDot{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.38);opacity:.65}}
    .brand-mini{display:flex;align-items:center;gap:10px;text-align:right}
    .brand-mini strong{display:block;font-size:15.5px;color:#fff;line-height:1.15}
    .brand-mini span{display:block;font-size:10px;color:var(--sky-mist);letter-spacing:1.2px;font-weight:800}
    .avatar{
      width:52px;height:52px;border-radius:50%;overflow:hidden;
      border:2px solid var(--silver-glow);background:var(--surface);
      box-shadow:0 0 22px rgba(125,211,252,0.52);flex-shrink:0;
    }
    .avatar img{width:100%;height:100%;object-fit:cover;object-position:center 18%;display:block}
    .card{
      position:relative;
      background:linear-gradient(165deg, rgba(17,45,81,0.9) 0%, rgba(5,13,26,0.97) 78%);
      border-radius:25px;padding:19px 17px;margin-bottom:15px;
      border:1px solid rgba(186,230,253,0.38);backdrop-filter:blur(16px);
      box-shadow:0 20px 44px rgba(2,10,23,0.62), inset 0 1px 0 rgba(255,255,255,0.16);
    }
    .hero-art{
      width:100%;aspect-ratio:16/9;border-radius:21px;overflow:hidden;
      border:1px solid rgba(248,250,252,0.72);margin-bottom:14px;
      background:
        linear-gradient(180deg, rgba(56,189,248,0.12) 0%, rgba(4,12,24,0.88) 100%),
        url('/assets/banner.jpg'),
        url('/assets/bg.jpg');
      background-size:cover;background-position:center 20%;
      position:relative;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding:13px;
      box-shadow:0 14px 32px rgba(56,189,248,0.25);
    }
    .hero-badge{
      background:rgba(5,15,30,0.88);border:1px solid rgba(248,250,252,0.78);
      color:var(--silver-glow);font-size:11px;font-weight:900;padding:5px 12px;border-radius:999px;
    }
    .slot-badge{
      background:rgba(14,165,233,0.28);border:1px solid rgba(186,230,253,0.82);
      color:#f0f9ff;font-size:11px;font-weight:900;padding:5px 12px;border-radius:999px;direction:ltr;
    }
    .crown-title{
      display:flex;align-items:center;justify-content:center;gap:8px;margin:0;
      font-size:26px;font-weight:900;
      background:linear-gradient(90deg,#ffffff 0%,#bae6fd 50%,#e2e8f0 100%);
      -webkit-background-clip:text;-webkit-text-fill-color:transparent;
      filter:drop-shadow(0 0 18px rgba(125,211,252,0.38));
    }
    .subtitle{margin:8px 0 13px;text-align:center;font-size:13.2px;color:var(--muted);line-height:1.7}
    .guard-strip{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;margin-bottom:14px}
    .guard-chip{
      font-size:11px;font-weight:800;padding:5px 11px;border-radius:999px;
      background:rgba(10,27,50,0.94);border:1px solid rgba(186,230,253,0.5);color:var(--sky-mist);
    }
    .guard-chip.emerald{background:rgba(6,78,59,0.42);border-color:rgba(16,185,129,0.72);color:#a7f3d0}
    .guard-chip.warn{background:rgba(15,35,62,0.94);border-color:rgba(248,250,252,0.62);color:var(--silver-glow)}
    .cta-main{
      width:100%;padding:13px 16px;border:1px solid rgba(255,255,255,0.82);border-radius:16px;
      font-family:inherit;font-size:15.5px;font-weight:900;cursor:pointer;color:#031020;
      background:linear-gradient(135deg, #f0f9ff 0%, #7dd3fc 48%, #0284c7 100%);
      box-shadow:0 10px 28px rgba(56,189,248,0.4);transition:transform .16s ease, filter .16s ease;
    }
    .cta-main:hover{filter:brightness(1.07);transform:translateY(-1px)}
    .btn-row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
    .cta-sec{
      width:100%;padding:10px 8px;border-radius:14px;border:1px solid rgba(186,230,253,0.38);
      background:rgba(8,22,42,0.94);color:var(--silver-glow);font-family:inherit;font-size:12px;font-weight:800;cursor:pointer;
      transition:border-color .15s ease, background .15s ease;
    }
    .cta-sec:hover{border-color:var(--sky-bright);background:rgba(18,46,82,0.92)}
    .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:15px}
    .stat{
      background:linear-gradient(180deg, rgba(17,45,81,0.94), rgba(5,13,26,0.97));
      border:1px solid rgba(186,230,253,0.36);border-radius:18px;padding:12px 6px;text-align:center;
      box-shadow:0 8px 22px rgba(2,10,23,0.45);
    }
    .stat .val{font-size:17px;font-weight:900;color:var(--sky-mist);direction:ltr}
    .stat .lbl{font-size:10.5px;color:var(--muted);margin-top:2px}
    .section-title{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 11px;font-size:15.5px;font-weight:900;color:#fff}
    .vip-tag{font-size:10.5px;padding:3px 10px;border-radius:999px;background:#0a2240;border:1px solid rgba(186,230,253,0.62);color:var(--sky-mist)}
    .tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}
    .tab-btn{padding:10px;border-radius:13px;border:1px solid rgba(186,230,253,0.28);background:#08192f;color:var(--muted);font-family:inherit;font-weight:800;cursor:pointer}
    .tab-btn.active{background:linear-gradient(135deg,#0284c7,#38bdf8);color:#041122;border-color:var(--silver-glow)}
    .media-results{margin-top:10px;display:grid;gap:8px}
    .track-item{display:flex;align-items:center;gap:10px;padding:10px;border-radius:15px;background:#08192f;border:1px solid rgba(186,230,253,0.26)}
    .track-item img{width:46px;height:46px;border-radius:10px;object-fit:cover;flex-shrink:0}
    .track-meta{flex:1;min-width:0;text-align:right}
    .track-meta strong{display:block;font-size:12.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .track-meta span{display:block;font-size:11px;color:var(--muted)}
    .track-dl{padding:6px 11px;border-radius:10px;border:1px solid rgba(186,230,253,0.65);background:#0f2b4d;color:var(--sky-mist);font-size:11.5px;font-weight:800;text-decoration:none}
    .cmd-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
    .cmd-box{background:rgba(7,20,38,0.94);border:1px solid rgba(186,230,253,0.26);border-radius:17px;padding:12px}
    .cmd-box h3{margin:0 0 8px;font-size:13px;color:var(--sky-mist);border-bottom:1px solid rgba(186,230,253,0.32);padding-bottom:6px}
    .cmd-list{display:flex;flex-wrap:wrap;gap:6px}
    .cmd-chip{background:#0f294a;border:1px solid rgba(125,211,252,0.45);color:#fff;font-size:11.5px;font-weight:700;padding:4px 9px;border-radius:10px;cursor:pointer;font-family:inherit;transition:all .14s ease}
    .cmd-chip:hover{border-color:var(--silver-glow);color:var(--sky-mist);transform:translateY(-1px)}
    label{display:block;font-size:12.5px;font-weight:800;color:var(--sky-mist);margin-bottom:6px}
    input,select{width:100%;padding:12px 14px;border-radius:14px;background:#040d1b;color:#fff;border:1px solid rgba(186,230,253,0.34);font-size:15px;font-family:inherit;outline:none}
    #phone{direction:ltr;text-align:center}
    input:focus,select:focus{border-color:var(--sky-bright);box-shadow:0 0 0 3px rgba(56,189,248,0.24)}
    .quick-opts{margin-top:9px}
    .toggle-pill{display:flex;align-items:center;justify-content:center;gap:8px;padding:10px 14px;border-radius:13px;background:#0b2342;border:1px solid rgba(186,230,253,0.3);font-size:12.5px;font-weight:800;color:var(--silver-glow);cursor:pointer}
    .toggle-pill input{width:auto;margin:0;accent-color:var(--sky-bright)}
    .session-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
    .sess-btn,.sess-link{display:flex;align-items:center;justify-content:center;gap:6px;text-decoration:none;padding:10px 8px;border-radius:13px;border:1px solid rgba(186,230,253,0.55);background:#08192f;color:var(--sky-mist);font-family:inherit;font-size:12px;font-weight:800;cursor:pointer}
    .sess-link{border-color:rgba(248,250,252,0.7);background:linear-gradient(135deg,#0284c7,#38bdf8);color:#041122}
    .status{margin-top:10px;min-height:20px;text-align:center;font-size:13px;color:var(--sky-mist);font-weight:700}
    .code-box{display:none;margin-top:10px;padding:15px;border-radius:18px;background:#040d1b;border:1.5px dashed rgba(186,230,253,0.88);text-align:center}
    .code{font-size:31px;font-weight:900;letter-spacing:5px;color:var(--silver-glow);direction:ltr;user-select:all}
    .ttl{margin-top:6px;font-size:12px;color:var(--muted);font-weight:700}
    .copy-btn{margin-top:10px;width:100%;padding:10px 14px;border-radius:13px;border:1px solid rgba(186,230,253,0.78);background:#0f2b4d;color:#fff;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer}
    .guide-sheet{background:#07172d;border:1px solid rgba(186,230,253,0.26);border-radius:16px;padding:14px;font-size:13.5px;line-height:1.85;color:#fff;white-space:pre-line}
    .channel-box{background:#07172d;border:1px solid rgba(186,230,253,0.52);border-radius:18px;padding:14px;font-size:12.5px;color:#fff;line-height:1.65}
    .channel-box a{display:inline-block;margin-top:6px;color:var(--sky-mist);font-weight:800;text-decoration:none;word-break:break-all}
    .safe-marquee{
      margin-top:13px;overflow:hidden;white-space:nowrap;border-radius:15px;padding:9px 14px;
      background:#07172d;border:1px solid rgba(16,185,129,0.42);
    }
    .safe-marquee-track{display:inline-block;padding-right:100%;animation:marquee 17s linear infinite;font-size:12.5px;font-weight:900;color:#a7f3d0}
    .dock{
      position:fixed;bottom:10px;left:50%;transform:translate3d(-50%,0,0);
      width:calc(100% - 26px);max-width:576px;z-index:20;
      display:grid;grid-template-columns:repeat(5,1fr);gap:4px;
      background:rgba(7,19,37,0.95);border:1px solid rgba(186,230,253,0.52);border-radius:22px;padding:6px;
      backdrop-filter:blur(16px);box-shadow:0 12px 32px rgba(2,10,23,0.78);
    }
    .dock a,.dock button{text-decoration:none;border:0;background:transparent;font-family:inherit;cursor:pointer;color:var(--muted);font-size:10.5px;font-weight:800;text-align:center;padding:8px 2px;border-radius:14px}
    .dock a.active{background:linear-gradient(135deg,#0284c7,#38bdf8);color:#041122;border:1px solid rgba(248,250,252,0.75)}
    @media (max-width:480px){.cmd-grid,.btn-row,.session-actions{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}}
  </style>
</head>
<body>
  <div class="edge-led left" aria-hidden="true"></div>
  <div class="edge-led right" aria-hidden="true"></div>

  <div class="wrap">
    <div class="ticker">
      <div class="ticker-track">⚡ بوت 𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳 • SKY SILVER ULTRA • SAFE QUEUE + LRU CACHE • يرجع أكتف تلقائي لو فصل لحد تسجيل الخروج • ⚡</div>
    </div>

    <div class="topbar">
      <div class="live-pill"><span class="live-dot"></span><span id="pingPill">ULTRA • -- FPS • --ms</span></div>
      <div class="brand-mini">
        <div class="avatar"><img src="/assets/banner.jpg" alt="ZAINO" onerror="this.onerror=null;this.src='/assets/bg.jpg';"></div>
        <div>
          <strong>𝒁𝑨𝑰𝑵𝑶 𝑨𝑳𝑴𝑨𝑮𝑨𝑳</strong>
          <span>SKY SILVER • ULTRA ENGINE</span>
        </div>
      </div>
    </div>

    <section id="home" class="card">
      <div class="hero-art">
        <span class="hero-badge">⚡ ZAINO SKY SILVER ULTRA</span>
        <span id="slotBadge" class="slot-badge">0 / ${MAX_ACTIVE_SESSIONS}</span>
      </div>
      <h1 class="crown-title">⚡ 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋</h1>
      <p class="subtitle">بوتيي أمان اربط وانت متطمن يخويا — شغال <b>24/7</b> بطوابير آمنة وكاش ذكي وسرعة استجابة عالية: لو فصل لأي سبب بيرجع <b>Active</b> على واتساب لوحده بدون إعادة ربط لحد ما تعمل تسجيل خروج بنفسك.</p>
      <div class="guard-strip">
        <span class="guard-chip emerald">♻️ Auto-Reconnect Always-On</span>
        <span class="guard-chip">🛡️ 408/440 + SafeLane</span>
        <span id="openChip" class="guard-chip warn">OPEN: 0 • RETRY: 0</span>
      </div>
      <button class="cta-main" type="button" onclick="goPair()">⚡ ابدأ التنصيب الآن</button>
      <div class="btn-row">
        <button class="cta-sec" type="button" onclick="document.getElementById('media').scrollIntoView({behavior:'smooth'})">🎵 تحميل أغاني</button>
        <a class="cta-sec" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${BOT_FOOTER}" target="_blank" rel="noopener">📢 قناة الواتساب</a>
        <button class="cta-sec" type="button" onclick="openGuide()">📖 شرح التنصيب</button>
      </div>
    </section>

    <div class="stats">
      <div class="stat">
        <div id="fpsStat" class="val">-- FPS</div>
        <div id="fpsSub" class="lbl">120Hz Compositor</div>
      </div>
      <div class="stat">
        <div id="pingStat" class="val">--ms</div>
        <div class="lbl">سرعة البنج</div>
      </div>
      <div class="stat">
        <div id="linkedCount" class="val">${initialLinked}</div>
        <div class="lbl">حساب اتربط</div>
      </div>
      <div class="stat">
        <div id="ownersCount" class="val">0</div>
        <div class="lbl">المُلاّك</div>
      </div>
    </div>

    <section id="pair" class="card">
      <div class="section-title">
        <span>تنصيب البوت برقم الهاتف</span>
        <span class="vip-tag">010 / 2010</span>
      </div>
      <p class="subtitle" style="text-align:right;margin-top:0">اكتب رقمك بأي صيغة (<b>0109****</b> أو <b>20109***</b>)، وخد الكود ودخّله قبل <b>30 ثانية</b>. بعد الربط الجلسة بتفضل محفوظة وترجع تلقائي لو فصلت.</p>
      <form id="f">
        <label for="phone">رقم الواتساب</label>
        <input id="phone" placeholder="01096593329 أو 201096593329" required>
        <div class="quick-opts">
          <label class="toggle-pill"><input id="privateModeToggle" type="checkbox"> وضع خاص</label>
        </div>
        <button id="btn" class="cta-main" style="margin-top:10px" type="submit">توليد كود الربط</button>
      </form>
      <div class="session-actions">
        <button id="checkSessBtn" class="sess-btn" type="button">📡 فحص حالة رقمي</button>
        <a class="sess-link" href="${BOT_FOOTER}" target="_blank" rel="noopener">📢 دخول قناة زينو</a>
      </div>
      <div id="out" class="status"></div>
      <div id="codeBox" class="code-box">
        <div id="codeVal" class="code"></div>
        <div id="ttlText" class="ttl"></div>
        <button id="copyBtn" type="button" class="copy-btn">نسخ الكود</button>
      </div>
      <div class="safe-marquee" aria-label="شريط الأمان">
        <div class="safe-marquee-track">♻️ لو البوت فصل بيرجع تلقائي أكتف على واتساب بدون إعادة ربط • يستمر في العمل لحد تسجيل الخروج • ♻️</div>
      </div>
    </section>

    <section id="media" class="card">
      <div class="section-title">
        <span>🎵 تحميل أغاني وفيديو</span>
        <span class="vip-tag">AUTO</span>
      </div>
      <div class="tabs">
        <button id="tabSearch" class="tab-btn active" type="button" onclick="switchMediaTab('search')">بحث باسم الأغنية</button>
        <button id="tabUrl" class="tab-btn" type="button" onclick="switchMediaTab('url')">تحميل بلينك فيديو</button>
      </div>
      <form id="mediaSearchForm">
        <label for="songQuery">اسم الأغنية أو الفنان</label>
        <input id="songQuery" placeholder="مثال: ويجز، عمرو دياب، مهرجان...">
        <button class="cta-main" style="margin-top:10px" type="submit">بحث ومعاينة</button>
      </form>
      <form id="mediaUrlForm" style="display:none">
        <label for="mediaUrl">لينك الفيديو أو الأغنية</label>
        <input id="mediaUrl" placeholder="https://...">
        <label for="mediaFormat" style="margin-top:8px">الصيغة</label>
        <select id="mediaFormat">
          <option value="mp3">MP3 (صوت فقط)</option>
          <option value="mp4">MP4 (فيديو)</option>
        </select>
        <button class="cta-main" style="margin-top:10px" type="submit">استخراج وتحميل</button>
      </form>
      <div id="mediaStatus" class="status"></div>
      <div id="mediaResults" class="media-results"></div>
    </section>

    <section id="commands" class="card">
      <div class="section-title">
        <span>قائمة الأوامر (مربعات الأقسام وأوامرها)</span>
        <span class="vip-tag">VIP</span>
      </div>
      <input id="cmdSearch" placeholder="ابحث عن أمر (مثال: استرجاع ريك، .قول، .كراش، xo)..." style="margin-bottom:10px;text-align:right;direction:rtl;">
      <div id="catGrid" class="cmd-grid"></div>
      <div id="catDrawer" style="display:none;margin-top:12px;background:#061428;border:1px solid rgba(186,230,253,0.55);border-radius:18px;padding:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <strong id="drawerTitle" style="color:var(--sky-mist);font-size:14.5px;"></strong>
          <button type="button" onclick="closeDrawer()" style="background:#0f294a;color:#fff;border:1px solid rgba(186,230,253,0.4);border-radius:10px;padding:4px 10px;cursor:pointer;font-family:inherit;font-weight:800;">إغلاق ✕</button>
        </div>
        <div id="drawerList" style="display:grid;gap:7px;"></div>
      </div>
      <div id="cmdToast" class="status"></div>
    </section>

    <section id="guide" class="card">
      <div class="section-title">
        <span>📖 شرح التنصيب</span>
        <span class="vip-tag">30s</span>
      </div>
      <div class="guide-sheet">هيحح بص يقلب زينو انت هتحط رقمك ب اي صيغه تمام كدا مثال
0109****
20109***
وهو هيطلعلك كود اتفقنا
هتاخد الكود و تفتحح واتساب يقلبي
وبعدها هتدوس علي التلت نقط الي فوق
ع يمين واختار
الاجهزه المرتبطه او
Linked devices
وهتدخل هتطلعلك قايمه بيقولك حط QR
فكك منها بص تحت خالص
هتلاقي
الاقتران بي رقم الهاتف او
Link with phone number instead
وهيطعلك مكان حط
حط في الكود كوبي بس حاول قبل
30 ثانيه عشان الكود صلاحيتو بتنتهي
وكان معاكو زينو ءلل مجال للشرحح</div>
    </section>

    <div class="channel-box">
      <div>👑 زينو ءلل مجاال بيمسي عليكو — Follow 𝒁𝑨𝑰𝑵𝑶      𝑩𝑶𝑻     😋:</div>
      <a href="${BOT_FOOTER}" target="_blank" rel="noopener">${BOT_FOOTER}</a>
    </div>
  </div>

  <nav class="dock">
    <a href="#home" data-nav="home" class="active">الرئيسية</a>
    <a href="#pair" data-nav="pair">الربط</a>
    <a href="#media" data-nav="media">الأغاني</a>
    <a href="#commands" data-nav="commands">الأوامر</a>
    <button type="button" onclick="openGuide()">الشرح</button>
  </nav>

  <script>
    let ttlTimer = null;
    let currentFps = 0;
    let frameCount = 0;
    let lastFpsTs = performance.now();
    function measureFps(now) {
      if (document.hidden) {
        frameCount = 0;
        lastFpsTs = now;
        requestAnimationFrame(measureFps);
        return;
      }
      frameCount += 1;
      const elapsed = now - lastFpsTs;
      if (elapsed >= 600) {
        currentFps = Math.round((frameCount * 1000) / elapsed);
        frameCount = 0;
        lastFpsTs = now;
        const fpsEl = document.getElementById('fpsStat');
        const subEl = document.getElementById('fpsSub');
        if (fpsEl) fpsEl.textContent = currentFps + ' FPS';
        if (subEl) subEl.textContent = currentFps >= 100 ? 'Ultra 120Hz' : (currentFps >= 58 ? 'Smooth 60Hz+' : 'Low-Power GPU');
      }
      requestAnimationFrame(measureFps);
    }
    requestAnimationFrame(measureFps);

    let pollTimer = null;
    let activePairPhone = '';

    function goPair() {
      const el = document.getElementById('pair');
      el.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => document.getElementById('phone')?.focus(), 350);
    }

    function openGuide() {
      document.getElementById('guide')?.scrollIntoView({ behavior: 'smooth' });
    }

    function switchMediaTab(tab) {
      const isSearch = tab === 'search';
      document.getElementById('tabSearch').classList.toggle('active', isSearch);
      document.getElementById('tabUrl').classList.toggle('active', !isSearch);
      document.getElementById('mediaSearchForm').style.display = isSearch ? '' : 'none';
      document.getElementById('mediaUrlForm').style.display = isSearch ? 'none' : '';
      document.getElementById('mediaStatus').textContent = '';
      document.getElementById('mediaResults').innerHTML = '';
    }

    document.getElementById('mediaSearchForm').onsubmit = async (e) => {
      e.preventDefault();
      const q = document.getElementById('songQuery').value.trim();
      const st = document.getElementById('mediaStatus');
      const box = document.getElementById('mediaResults');
      if (!q) return;
      st.textContent = 'جاري البحث...';
      box.innerHTML = '';
      try {
        const r = await fetch('/api/media/search?q=' + encodeURIComponent(q));
        const d = await r.json();
        if (!d.items?.length) {
          st.textContent = d.error || 'مفيش نتائج';
          return;
        }
        st.textContent = 'اختر نتيجة للمعاينة أو التحميل:';
        box.innerHTML = d.items.map((it) => \`
          <div class="track-item">
            <img src="\${it.artwork || '/assets/banner.jpg'}" alt="">
            <div class="track-meta">
              <strong>\${it.title}</strong>
              <span>\${it.artist}</span>
              \${it.previewUrl ? \`<audio controls preload="none" src="\${it.previewUrl}" style="width:100%;height:26px;margin-top:4px"></audio>\` : ''}
            </div>
            \${(it.previewUrl || it.trackViewUrl) ? \`<a class="track-dl" href="\${it.previewUrl || it.trackViewUrl}" target="_blank" rel="noopener">فتح</a>\` : ''}
          </div>
        \`).join('');
      } catch {
        st.textContent = 'حصل خطأ في البحث';
      }
    };

    document.getElementById('mediaUrlForm').onsubmit = async (e) => {
      e.preventDefault();
      const url = document.getElementById('mediaUrl').value.trim();
      const format = document.getElementById('mediaFormat').value;
      const st = document.getElementById('mediaStatus');
      const box = document.getElementById('mediaResults');
      if (!url) return;
      st.textContent = 'جاري المعالجة...';
      box.innerHTML = '';
      try {
        const r = await fetch('/api/media/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, format })
        });
        const d = await r.json();
        if (!r.ok) {
          st.textContent = d.error || 'تعذر التحميل';
          return;
        }
        st.textContent = 'تم استخراج الملف:';
        box.innerHTML = \`
          <div class="track-item">
            <div class="track-meta">
              <strong>\${d.title}</strong>
              <span>صيغة: \${d.format.toUpperCase()}</span>
            </div>
            <a class="track-dl" href="\${d.downloadUrl}" target="_blank" rel="noopener">تحميل</a>
          </div>
        \`;
      } catch {
        st.textContent = 'حدث خطأ في السيرفر';
      }
    };

    function formatCode(raw) {
      const clean = String(raw || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
      return clean.length > 4 ? clean.slice(0, 4) + '-' + clean.slice(4) : clean;
    }

    function startCodeTtl(seconds = 30) {
      clearInterval(ttlTimer);
      const el = document.getElementById('ttlText');
      let rem = seconds;
      const tick = () => {
        if (!el) return;
        if (rem <= 0) {
          el.textContent = 'انتهت صلاحية الـ 30 ثانية، اطلب كود جديد.';
          clearInterval(ttlTimer);
          return;
        }
        el.textContent = 'حاول قبل انتهاء الكود: ' + rem + ' ثانية';
        rem -= 1;
      };
      tick();
      ttlTimer = setInterval(tick, 1000);
    }

    function stopSessionPolling() {
      clearInterval(pollTimer);
      pollTimer = null;
    }

    function startSessionPolling(phoneRaw) {
      stopSessionPolling();
      const target = String(phoneRaw || '').replace(/\\D/g, '');
      if (!target) return;
      let checks = 0;
      pollTimer = setInterval(async () => {
        checks += 1;
        if (checks > 40) return stopSessionPolling();
        try {
          const r = await fetch('/api/session-status?phone=' + encodeURIComponent(target));
          const d = await r.json();
          if (d.status === 'open') {
            stopSessionPolling();
            clearInterval(ttlTimer);
            out.textContent = 'تم الربط بنجاح ✅ البوت شغال تلقائي لحد تسجيل الخروج';
            codeBox.style.display = 'none';
            refreshStats();
          } else if (d.status === 'logged_out') {
            stopSessionPolling();
            out.textContent = 'تم تسجيل الخروج من واتساب — ولّد كود جديد للربط.';
          } else if (d.status === 'cooldown_408') {
            out.textContent = 'جاري تهدئة الاتصال وإعادة الربط تلقائياً بدون تدخل...';
          }
        } catch {}
      }, 3000);
    }

    async function refreshStats() {
      const t0 = performance.now();
      try {
        const [pingRes, statsRes] = await Promise.all([fetch('/api/ping'), fetch('/api/stats')]);
        await pingRes.json().catch(() => ({}));
        const d = await statsRes.json();
        const ms = Math.max(1, Math.round(performance.now() - t0));
        const pill = document.getElementById('pingPill');
        const pingStat = document.getElementById('pingStat');
        const ownersCount = document.getElementById('ownersCount');
        const openChip = document.getElementById('openChip');
        if (pill) pill.textContent = 'ULTRA • ' + (currentFps || '--') + ' FPS • ' + ms + 'ms';
        if (pingStat) pingStat.textContent = ms + 'ms';
        if (ownersCount && typeof d.ownersCount === 'number') ownersCount.textContent = d.ownersCount;
        if (openChip) openChip.textContent = 'OPEN: ' + (d.openSessions || 0) + ' • RETRY: ' + (d.backoffSessions || 0);
        if (typeof d.linkedAccounts === 'number') document.getElementById('linkedCount').textContent = d.linkedAccounts;
        if (typeof d.activeSessions === 'number' && typeof d.maxSessions === 'number') {
          document.getElementById('slotBadge').textContent = d.activeSessions + ' / ' + d.maxSessions;
        }
      } catch {
        const pill = document.getElementById('pingPill');
        if (pill) pill.textContent = 'DEGRADED';
      }
    }
    refreshStats();
    setInterval(refreshStats, 12000);

    const navLinks = [...document.querySelectorAll('.dock a[data-nav]')];
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          navLinks.forEach((a) => a.classList.toggle('active', a.dataset.nav === id));
        }
      });
    }, { threshold: 0.35 });
    ['home', 'pair', 'media', 'commands'].forEach((id) => {
      const sec = document.getElementById(id);
      if (sec) observer.observe(sec);
    });

    let menuCategories = [];
    function renderCategoryGrid(filterText = '') {
      const grid = document.getElementById('catGrid');
      if (!grid) return;
      const q = filterText.trim().toLowerCase();
      const filtered = menuCategories.filter((cat) => {
        if (!q) return true;
        if (cat.title.toLowerCase().includes(q)) return true;
        return (cat.commands || []).some((c) => c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q));
      });
      grid.innerHTML = filtered.map((cat) => \`
        <button type="button" class="cmd-box" onclick="openCategory('\${cat.id}')" style="text-align:center;cursor:pointer;width:100%;transition:transform .14s ease,border-color .14s ease;">
          <div style="font-size:26px;line-height:1.2;">\${cat.icon}</div>
          <div style="font-size:14px;font-weight:900;color:#fff;margin-top:4px;">\${cat.title}</div>
          <div style="font-size:12px;color:var(--sky-mist);margin-top:3px;">\${cat.count} أمر</div>
        </button>
      \`).join('');
      if (q) {
        const matches = [];
        for (const cat of menuCategories) {
          for (const item of cat.commands || []) {
            if (item.cmd.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q)) {
              matches.push({ ...item, catTitle: cat.title });
            }
          }
        }
        if (matches.length) showDrawerList('نتائج البحث (' + matches.length + ')', matches);
      }
    }
    function showDrawerList(title, items) {
      const drawer = document.getElementById('catDrawer');
      const dTitle = document.getElementById('drawerTitle');
      const dList = document.getElementById('drawerList');
      if (!drawer || !dTitle || !dList) return;
      dTitle.textContent = title;
      dList.innerHTML = items.map((it) => \`
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:#0b2342;border:1px solid rgba(125,211,252,0.35);border-radius:12px;padding:9px 12px;">
          <div style="text-align:right;">
            <strong style="color:#fff;font-size:13px;">\${it.cmd}</strong>
            <div style="color:var(--muted);font-size:11px;">\${it.desc}</div>
          </div>
          <button type="button" onclick="copyCmd('\${it.cmd.replace(/'/g, "\\'")}', this)" style="background:#0284c7;color:#041122;border:0;border-radius:9px;padding:6px 11px;font-family:inherit;font-weight:900;font-size:11.5px;cursor:pointer;">نسخ</button>
        </div>
      \`).join('');
      drawer.style.display = 'block';
    }
    function openCategory(catId) {
      const cat = menuCategories.find((c) => c.id === catId);
      if (!cat) return;
      showDrawerList(cat.icon + ' ' + cat.title + ' (' + cat.count + ' أمر)', cat.commands || []);
    }
    function closeDrawer() {
      const drawer = document.getElementById('catDrawer');
      if (drawer) drawer.style.display = 'none';
    }
    async function copyCmd(cmd, btnEl) {
      try { await navigator.clipboard.writeText(cmd); } catch {}
      if (btnEl) {
        const prev = btnEl.textContent;
        btnEl.textContent = 'تم ✓';
        setTimeout(() => (btnEl.textContent = prev), 1400);
      }
      const t = document.getElementById('cmdToast');
      if (t) {
        t.textContent = 'تم نسخ الأمر: ' + cmd;
        setTimeout(() => (t.textContent = ''), 1800);
      }
    }
    fetch('/api/commands-menu')
      .then((r) => r.json())
      .then((d) => {
        menuCategories = d.categories || [];
        renderCategoryGrid();
      })
      .catch(() => {});
    document.getElementById('cmdSearch')?.addEventListener('input', (e) => {
      renderCategoryGrid(e.target.value || '');
    });

    const f = document.getElementById('f');
    const phone = document.getElementById('phone');
    const privateModeToggle = document.getElementById('privateModeToggle');
    const btn = document.getElementById('btn');
    const out = document.getElementById('out');
    const codeBox = document.getElementById('codeBox');
    const codeVal = document.getElementById('codeVal');
    const copyBtn = document.getElementById('copyBtn');

    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(codeVal.textContent.replace(/-/g, '').trim());
        copyBtn.textContent = 'تم النسخ ✓';
        setTimeout(() => (copyBtn.textContent = 'نسخ الكود'), 1800);
      } catch {}
    };

    document.getElementById('checkSessBtn').onclick = async () => {
      const target = (phone.value || activePairPhone).trim().replace(/\\D/g, '');
      if (!target) return (out.textContent = 'اكتب رقمك أولاً');
      try {
        const r = await fetch('/api/session-status?phone=' + encodeURIComponent(target));
        const d = await r.json();
        out.textContent = 'حالة الحساب (' + (d.maskedPhone || '***') + '): ' + (d.status || 'offline');
      } catch {
        out.textContent = 'تعذر فحص الحالة';
      }
    };

    f.onsubmit = async (e) => {
      e.preventDefault();
      btn.disabled = true;
      codeBox.style.display = 'none';
      clearInterval(ttlTimer);
      stopSessionPolling();
      activePairPhone = phone.value.trim();
      out.textContent = 'جاري توليد كود الربط...';
      try {
        const r = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phone.value,
            privateMode: Boolean(privateModeToggle?.checked),
            forceRestart: false
          })
        });
        const d = await r.json();
        if (d.code) {
          out.textContent = 'الكود جاهز:';
          codeVal.textContent = formatCode(d.code);
          codeBox.style.display = 'block';
          startCodeTtl(30);
          startSessionPolling(activePairPhone);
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
  const ip = getClientIp(req);
  if (!checkPairIpRateLimit(ip)) {
    return res.status(429).json({ error: 'طلبات كثيرة من نفس الشبكة، انتظر دقيقة' });
  }

  const phone = normalizePhoneInput(req.body?.phone);
  const privateMode = typeof req.body?.privateMode === 'boolean' ? req.body.privateMode : null;
  if (phone.length < 8 || phone.length > 15) {
    return res.status(400).json({ error: 'رقم غير صالح، اكتب الرقم بصيغة 010xxxxxxxx أو 2010xxxxxxxx' });
  }

  const currentEntry = sessions.get(phone);
  if (currentEntry?.status === 'open') {
    return res.status(200).json({ error: 'الرقم متصل بالفعل ولا يحتاج كود ربط جديد', state: 'open' });
  }

  const lastReq = pairCooldown.get(phone) || 0;
  if (Date.now() - lastReq < 12000) {
    return res.status(429).json({ error: 'انتظر بضع ثوانٍ قبل طلب كود جديد لنفس الرقم' });
  }
  pairCooldown.set(phone, Date.now());
  loggedOutPhones.delete(phone);
  registerInstallerOwner(phone, privateMode);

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
      forceRestart: currentEntry?.status === 'cooldown_408',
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
const server = app.listen(PORT, () => {
  console.log('Server running on', PORT);
  setTimeout(() => {
    autoLoadSavedSessions().catch(() => {});
  }, 2000);
});

function gracefulShutdown(signal) {
  console.log('SHUTDOWN_SIGNAL:', signal);
  for (const timer of restartTimers.values()) clearTimeout(timer);
  restartTimers.clear();
  for (const entry of sessions.values()) {
    closeSocketSafely(entry?.sock);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref?.();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
