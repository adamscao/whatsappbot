// controllers/message_router.js
// Decides whether and how the bot reacts to an incoming message.
// Shared by the WhatsApp client (app.js) and the simulator (scripts/simulate.js).

const messageController = require('./message_controller');
const commandController = require('./command_controller');
const parser = require('../utils/message_parser');
const logger = require('../utils/logger');
const config = require('../config/config');

// Everything else is a sticker, a system notice or similar
const HANDLED_TYPES = ['chat', 'image', 'ptt', 'audio', 'document', 'video'];

// Last task per chat, so that messages are answered one at a time and in order
const queues = new Map();

function enqueue(chatId, task) {
    const result = (queues.get(chatId) || Promise.resolve()).then(task);
    queues.set(chatId, result);
    result.finally(() => {
        if (queues.get(chatId) === result) queues.delete(chatId);
    });
    return result;
}

async function processMessage(client, message, isGroup, botIds) {
    try {
        const text = parser.removeBotMention(message.body, botIds);
        const request = {
            message,
            text,
            isGroup,
            chatId: message.from,
            userId: parser.getUserId(message),
            reply: content => client.sendMessage(message.from, content)
        };

        if (config.COMMAND_PREFIXES.some(prefix => text.startsWith(prefix))) {
            await commandController.handleCommand(request);
        } else {
            await messageController.handleMessage(request);
        }
    } catch (error) {
        logger.error(`Error handling message: ${error.message}`, error);
    }
}

async function routeMessage(client, message) {
    if (message.isStatus || message.fromMe) return;
    // Channels (newsletters) and broadcast lists are not conversations
    if (/@(newsletter|broadcast)$/.test(message.from)) return;
    if (!HANDLED_TYPES.includes(message.type)) return;
    if (message.type === 'chat' && !message.body?.trim()) return;

    const isGroup = parser.isGroupMessage(message);
    const botIds = [client.info.wid.user, ...config.BOT_IDS];
    if (isGroup && !parser.isBotMentioned(message, botIds)) return;

    await enqueue(message.from, () => processMessage(client, message, isGroup, botIds));
}

module.exports = { routeMessage };
