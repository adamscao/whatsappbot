// database/models/model_state.js
// Persistence for the model registry

const db = require('../db');

async function get(slot) {
    const row = await db.getConnection().get('SELECT * FROM model_state WHERE slot = ?', [slot]);
    return row ? { ...row, blocked: JSON.parse(row.blocked) } : null;
}

async function save({ slot, current, previous = null, blocked = [], checked_at = null }) {
    await db.getConnection().run(
        `INSERT INTO model_state (slot, current, previous, blocked, checked_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (slot) DO UPDATE SET current = excluded.current, previous = excluded.previous,
             blocked = excluded.blocked, checked_at = excluded.checked_at`,
        [slot, current, previous, JSON.stringify(blocked), checked_at]
    );
}

module.exports = { get, save };
