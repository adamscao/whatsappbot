// services/media.js
// Turns WhatsApp attachments into something the AI can read

const config = require('../config/config');
const logger = require('../utils/logger');
const assistant = require('./ai/assistant');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

class UnsupportedMediaError extends Error {}

const byteLength = base64 => Math.floor(base64.length * 3 / 4);

// Returns { transcript } for audio, { text } for text files and { file } for pictures and PDFs
async function read(message) {
    if (message.type === 'video') {
        throw new UnsupportedMediaError('暂时看不了视频，可以发截图、语音或文字给我。');
    }

    const media = await message.downloadMedia();
    if (!media?.data) throw new UnsupportedMediaError('没能下载这个附件，请重新发送一次。');

    const mimetype = media.mimetype.split(';')[0].trim().toLowerCase();
    const isAudio = mimetype.startsWith('audio/') || ['ptt', 'audio'].includes(message.type);
    const limit = isAudio ? config.MEDIA.maxAudioBytes : config.MEDIA.maxFileBytes;
    if (byteLength(media.data) > limit) {
        throw new UnsupportedMediaError(`文件太大了，最大支持 ${limit / 1024 / 1024} MB。`);
    }

    if (isAudio) {
        const transcript = await assistant.transcribe({ data: media.data, mimetype });
        if (!transcript) throw new UnsupportedMediaError('没听清这段语音，请再说一次或者打字给我。');
        return { transcript };
    }
    if (IMAGE_TYPES.includes(mimetype) || mimetype === 'application/pdf') {
        return { file: { mimetype, data: media.data, filename: media.filename || undefined } };
    }
    if (mimetype.startsWith('text/') || mimetype === 'application/json') {
        const content = Buffer.from(media.data, 'base64').toString('utf8').slice(0, 100000);
        return { text: `[文件 ${media.filename || ''}]\n${content}` };
    }
    throw new UnsupportedMediaError('暂时读不了这种文件，支持图片、语音、PDF 和纯文本。');
}

// The message being replied to: its text and, if readable, its attachment
async function readQuoted(message) {
    if (!message.hasQuotedMsg) return null;
    try {
        const quoted = await message.getQuotedMessage();
        if (!quoted) return null;
        const content = quoted.hasMedia ? await read(quoted) : {};
        return { ...content, text: [quoted.body, content.transcript, content.text].filter(Boolean).join('\n') };
    } catch (error) {
        logger.warn(`Could not read the quoted message: ${error.message}`);
        return null;
    }
}

// Most recent picture or PDF per chat, in memory only
const recent = new Map();

function remember(chatId, file) {
    clearTimeout(recent.get(chatId)?.timer);
    const timer = setTimeout(() => recent.delete(chatId), config.MEDIA.followUpMinutes * 60 * 1000);
    timer.unref();
    recent.set(chatId, { file, timer });
}

const recall = chatId => recent.get(chatId)?.file;

function forget(chatId) {
    clearTimeout(recent.get(chatId)?.timer);
    recent.delete(chatId);
}

module.exports = { read, readQuoted, remember, recall, forget, UnsupportedMediaError };
