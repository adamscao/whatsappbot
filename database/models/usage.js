// database/models/usage.js
// Daily AI usage per user

const db = require('../db');
const config = require('../../config/config');

function today(now = new Date()) {
    return now.toLocaleDateString('sv-SE', { timeZone: config.TIME_ZONE });
}

async function increment(day, userId) {
    const row = await db.getConnection().get(
        `INSERT INTO daily_usage (day, user_id, count) VALUES (?, ?, 1)
         ON CONFLICT (day, user_id) DO UPDATE SET count = count + 1
         RETURNING count`,
        [day, userId]
    );
    return row.count;
}

// Count one AI request. Returns whether it may proceed, and whether this is
// the first refusal today (so the user is told once, not every time).
async function consume(userId, limits = config.LIMITS, now = new Date()) {
    const day = today(now);
    const used = await increment(day, userId);
    if (used > limits.perUserPerDay) {
        return { allowed: false, notify: used === limits.perUserPerDay + 1 };
    }
    const total = await increment(day, '*');
    return { allowed: total <= limits.totalPerDay, notify: true };
}

module.exports = { consume, today };
