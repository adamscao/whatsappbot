// database/models/reminder.js
// Reminders. Users only see and delete their own, in the chat they set them in.

const db = require('../db');

async function createReminder({ userId, chatId, content, time, isGroup }) {
    const result = await db.getConnection().run(
        `INSERT INTO reminders (user_id, chat_id, content, trigger_time, is_triggered, is_group)
         VALUES (?, ?, ?, ?, 0, ?)`,
        [userId, chatId, content, time.toISOString(), isGroup ? 1 : 0]
    );
    return result.lastID;
}

function getUserReminders(userId, chatId) {
    return db.getConnection().all(
        `SELECT * FROM reminders WHERE user_id = ? AND chat_id = ? AND is_triggered = 0 ORDER BY trigger_time`,
        [userId, chatId]
    );
}

async function removeReminder(id, userId, chatId) {
    const result = await db.getConnection().run(
        'DELETE FROM reminders WHERE id = ? AND user_id = ? AND chat_id = ? AND is_triggered = 0',
        [id, userId, chatId]
    );
    return result.changes > 0;
}

function getDueReminders() {
    return db.getConnection().all(
        'SELECT * FROM reminders WHERE trigger_time <= ? AND is_triggered = 0 ORDER BY trigger_time',
        [new Date().toISOString()]
    );
}

async function markReminderAsTriggered(id) {
    await db.getConnection().run(
        'UPDATE reminders SET is_triggered = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [id]
    );
}

module.exports = { createReminder, getUserReminders, removeReminder, getDueReminders, markReminderAsTriggered };
