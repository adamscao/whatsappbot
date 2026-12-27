// controllers/message_controller.js
// Answers messages with the AI

const messageModel = require('../database/models/message');
const usage = require('../database/models/usage');
const assistant = require('../services/ai/assistant');
const media = require('../services/media');
const logger = require('../utils/logger');
const config = require('../config/config');

async function showTyping(message) {
    try {
        const chat = await message.getChat?.();
        await chat?.sendStateTyping();
    } catch (error) {
        logger.debug(`Could not show typing: ${error.message}`);
    }
}

// Collects everything the message refers to:
// prompt goes to the AI, note is what later messages see in the history
async function readRequest({ message, text, chatId }) {
    const files = [];
    const parts = [];
    const notes = [];

    const quoted = await media.readQuoted(message);
    if (quoted?.text) parts.push(`[引用的消息]\n${quoted.text}\n[引用结束]`);
    if (quoted?.file) files.push(quoted.file);

    if (message.hasMedia) {
        const content = await media.read(message);
        if (content.transcript) {
            parts.push(`[语音] ${content.transcript}`);
            notes.push(`[语音] ${content.transcript}`);
        }
        if (content.text) parts.push(content.text);
        if (content.file) {
            files.push(content.file);
            notes.push(content.file.mimetype === 'application/pdf' ? '[PDF 文件]' : '[图片]');
        }
        if (!text && content.file) parts.push('（用户发来这个附件，没有附加说明。）');
    } else if (files.length === 0 && media.recall(chatId)) {
        files.push(media.recall(chatId));
        parts.push('[附件是用户前面发的，与当前消息无关时请忽略]');
    }
    if (files.length) media.remember(chatId, files.at(-1));

    if (text) {
        parts.push(text);
        notes.push(text);
    }
    return { prompt: parts.join('\n\n'), note: notes.join(' ') || '[附件]', files };
}

async function handleMessage(request) {
    const { message, chatId, userId, isGroup, reply } = request;

    const { allowed, notify } = await usage.consume(userId);
    if (!allowed) {
        logger.info('Daily limit reached');
        if (notify) await reply('今天的使用次数已达上限，北京时间零点后可以继续使用。');
        return;
    }

    await showTyping(message);
    try {
        const { prompt, note, files } = await readRequest(request);
        if (!prompt) return;

        // Read the context before saving, so it does not contain the current message
        const history = await messageModel.getChatHistory(chatId, config.CONTEXT);
        const answer = await assistant.reply({
            text: prompt, media: files, history, context: { userId, chatId, isGroup }
        });
        await reply(answer);
        await messageModel.saveMessage({ userId, chatId, isGroup, content: note, role: 'user' });
        await messageModel.saveMessage({ userId, chatId, isGroup, content: answer, role: 'assistant' });
    } catch (error) {
        if (error instanceof media.UnsupportedMediaError) {
            await reply(error.message);
            return;
        }
        logger.error(`Could not answer: ${error.message}`, error);
        await reply('抱歉，处理时出了点问题，请稍后再试。');
    }
}

module.exports = { handleMessage };
