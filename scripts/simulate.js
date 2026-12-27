// scripts/simulate.js
// Talk to the bot from the terminal without connecting to WhatsApp.

const path = require('path');
const readline = require('readline');
const { parseArgs } = require('util');

// The application uses paths relative to the project root
process.chdir(path.join(__dirname, '..'));

const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        group: { type: 'boolean', short: 'g', default: false },
        user: { type: 'string', short: 'u', default: '10000000001' },
        verbose: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false }
    }
});

if (options.help) {
    console.log('Usage: npm run sim -- [--group] [--user ID] [--verbose] [message]');
    process.exit(0);
}

// Must be set before the application modules load. dotenv does not override
// existing variables, so these win over .env.
process.env.NODE_ENV = 'development';
process.env.DATABASE_PATH = process.env.SIM_DATABASE_PATH || './database/sim.sqlite';
process.env.LOG_CONSOLE = String(options.verbose);
if (options.verbose) process.env.LOG_LEVEL = 'debug';
require('dotenv').config({ quiet: true });

const db = require('../database/db');
const config = require('../config/config');
const messageRouter = require('../controllers/message_router');
const reminderService = require('../services/reminder/reminder_service');
const priceService = require('../services/crypto/price_service');
const scheduler = require('../utils/scheduler');

const BOT_NUMBER = config.BOT_IDS.ids[0];
const GROUP_ID = 'simulated-group@g.us';

const state = { group: options.group, user: options.user };
let rl = null;
let replyCount = 0;

// Stand-in for the whatsapp-web.js client: only what the application calls
const client = {
    info: { wid: { user: BOT_NUMBER, _serialized: `${BOT_NUMBER}@c.us` } },
    async sendPresenceAvailable() {},
    async sendMessage(chatId, text) {
        replyCount++;
        console.log(`\n[bot -> ${chatId}]\n${text}\n`);
    }
};

function createMessage(body) {
    const sender = `${state.user}@c.us`;
    return {
        body,
        from: state.group ? GROUP_ID : sender,
        author: state.group ? sender : undefined,
        fromMe: false,
        isStatus: false,
        mentionedIds: []
    };
}

async function send(body) {
    const before = replyCount;
    await messageRouter.routeMessage(client, createMessage(body));
    if (replyCount === before) {
        console.log(state.group
            ? '(no reply: in groups the bot only answers when mentioned, e.g. "@bot hello")'
            : '(no reply: see logs/error.log)');
    }
}

const HELP = `Simulator commands (anything else is sent to the bot):
  :group        switch to a group chat (mention the bot with @bot)
  :private      switch to a private chat
  :user <ID>    speak as another user
  :push         show the scheduled price push
  :help         show this help
  :quit         exit`;

async function handleLine(line) {
    const text = line.trim();
    if (!text) return;
    if (!text.startsWith(':')) return send(text);

    const [command, arg] = text.slice(1).split(/\s+/);
    switch (command) {
        case 'group': state.group = true; break;
        case 'private': state.group = false; break;
        case 'user':
            if (arg) state.user = arg;
            else console.log('Usage: :user <ID>');
            break;
        case 'push': await priceService.sendCryptoPrices(client, [GROUP_ID]); break;
        case 'quit': rl.close(); break;
        default: console.log(HELP);
    }
}

function updatePrompt() {
    rl.setPrompt(`${state.user}@${state.group ? 'group' : 'private'}> `);
}

async function runInteractive() {
    scheduler.initScheduler();
    reminderService.initReminderService(client);
    console.log(`${HELP}\n`);

    rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let closed = false;
    rl.on('close', () => { closed = true; });
    updatePrompt();
    rl.prompt();

    // Lines are handled one at a time, in order
    for await (const line of rl) {
        await handleLine(line);
        if (closed && process.stdin.isTTY) break;
        updatePrompt();
        if (!closed) rl.prompt();
    }
}

async function main() {
    await db.initialize();
    if (positionals.length > 0) await send(positionals.join(' '));
    else await runInteractive();
    scheduler.cancelAllJobs();
    await db.closeDatabase();
    process.exit(0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
