// database/models/message.js
// Conversation history

const { randomUUID } = require('crypto');
const db = require('../db');

async function saveMessage({ userId, chatId, isGroup, content, role, timestamp = new Date() }) {
    await db.getConnection().run(
        'INSERT INTO messages (chat_id, sender_id, message_id, content, timestamp, is_group, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [chatId, userId, randomUUID(), content, timestamp.toISOString(), isGroup ? 1 : 0, role]
    );
}

// Recent messages, oldest first
async function getChatHistory(chatId, { maxMessages, maxAgeHours }) {
    const since = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();
    const rows = await db.getConnection().all(
        `SELECT role, content FROM messages WHERE chat_id = ? AND timestamp >= ? AND content != ''
         ORDER BY id DESC LIMIT ?`,
        [chatId, since, maxMessages]
    );
    return rows.reverse();
}

async function clearChatHistory(chatId) {
    await db.getConnection().run('DELETE FROM messages WHERE chat_id = ?', [chatId]);
}

module.exports = { saveMessage, getChatHistory, clearChatHistory };
