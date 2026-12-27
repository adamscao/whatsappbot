// scripts/models.js
// Inspect and control which model serves each slot:
//   npm run models                      show the current models
//   npm run models -- check             look for newer models now
//   npm run models -- rollback <slot>   return to the previous model for good

const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('dotenv').config({ quiet: true });

const db = require('../database/db');
const config = require('../config/config');
const registry = require('../services/ai/model_registry');

async function main() {
    const [command = 'status', slot] = process.argv.slice(2);
    await db.initialize();
    if (command === 'check') await registry.checkForUpdates({ force: true });
    else if (command === 'rollback' && config.AI.initialModels[slot]) await registry.rollback(slot);
    else if (command !== 'status') throw new Error('Usage: npm run models -- [status | check | rollback <slot>]');

    for (const name of [config.AI.primary, config.AI.fallback]) {
        const state = await registry.getState(name);
        console.log(`${name}: ${state.current} (previous: ${state.previous || '-'}, blocked: ${state.blocked.join(', ') || '-'}, checked: ${state.checked_at || 'never'})`);
    }
    await db.closeDatabase();
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});
