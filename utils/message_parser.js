// utils/message_parser.js
// Reading WhatsApp message fields

const isGroupMessage = message => message.from.endsWith('@g.us');

// "123@c.us" -> "123"
const bareId = id => id.split('@')[0];

// The person who wrote the message; the same in private chats and groups
const getUserId = message => bareId(message.author || message.from);

function isBotMentioned(message, botIds) {
    if ((message.mentionedIds || []).some(id => botIds.includes(bareId(id)))) return true;
    const body = (message.body || '').toLowerCase();
    return ['@bot', 'hey bot', ...botIds.map(id => `@${id}`)].some(mention => body.includes(mention));
}

function removeBotMention(text, botIds) {
    let result = text || '';
    for (const id of botIds) result = result.replaceAll(`@${id}`, ' ');
    return result.replace(/^\s*(@bot|hey bot)\b[\s,，:：]*/i, '').trim();
}

module.exports = { isGroupMessage, getUserId, isBotMentioned, removeBotMention };
