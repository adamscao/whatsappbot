// scripts/simulate.js
// Talk to the bot from the terminal without connecting to WhatsApp.

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { parseArgs } = require('util');

const startDir = process.cwd();
// The application uses paths relative to the project root
process.chdir(path.join(__dirname, '..'));

const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        group: { type: 'boolean', short: 'g', default: false },
        user: { type: 'string', short: 'u', default: '10000000001' },
        file: { type: 'string', short: 'f' },
        verbose: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h', default: false }
    }
});

if (options.help) {
    console.log('Usage: npm run sim -- [--group] [--user ID] [--file PATH] [--verbose] [message]');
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

const BOT_NUMBER = config.BOT_IDS[0];
const GROUP_ID = 'simulated-group@g.us';

const state = { group: options.group, user: options.user };
let rl = null;
let replyCount = 0;

// Stand-in for the whatsapp-web.js client: only what the application calls
const client = {
    info: { wid: { user: BOT_NUMBER, _serialized: `${BOT_NUMBER}@c.us` } },
    async sendMessage(chatId, text) {
        replyCount++;
        console.log(`\n[bot -> ${chatId}]\n${text}\n`);
    }
};

const FILE_TYPES = {
    '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.png': ['image', 'image/png'],
    '.webp': ['image', 'image/webp'], '.ogg': ['ptt', 'audio/ogg; codecs=opus'], '.mp3': ['audio', 'audio/mpeg'],
    '.m4a': ['audio', 'audio/mp4'], '.wav': ['audio', 'audio/wav'], '.pdf': ['document', 'application/pdf'],
    '.txt': ['document', 'text/plain'], '.mp4': ['video', 'video/mp4']
};

function createMessage(body, file) {
    const sender = `${state.user}@c.us`;
    const message = {
        type: 'chat',
        body,
        from: state.group ? GROUP_ID : sender,
        author: state.group ? sender : undefined,
        fromMe: false,
        isStatus: false,
        hasMedia: false,
        hasQuotedMsg: false,
        mentionedIds: []
    };
    if (file) {
        const fullPath = path.resolve(startDir, file);
        const [type, mimetype] = FILE_TYPES[path.extname(file).toLowerCase()] || ['document', 'application/octet-stream'];
        const data = fs.readFileSync(fullPath).toString('base64');
        Object.assign(message, {
            type,
            hasMedia: true,
            downloadMedia: async () => ({ mimetype, data, filename: path.basename(file) })
        });
    }
    return message;
}

async function send(body, file) {
    const before = replyCount;
    await messageRouter.routeMessage(client, createMessage(body, file));
    if (replyCount === before) {
        console.log(state.group
            ? '(no reply: in groups the bot only answers when mentioned, e.g. "@bot hello")'
            : '(no reply)');
    }
}

const HELP = `Simulator commands (anything else is sent to the bot):
  :group        switch to a group chat (mention the bot with @bot)
  :private      switch to a private chat
  :user <ID>    speak as another user
  :file <path> [text]  send a picture, voice message, PDF or text file
  :push         show the scheduled price push
  :help         show this help
  :quit         exit`;

async function handleLine(line) {
    const text = line.trim();
    if (!text) return;
    if (!text.startsWith(':')) return send(text);

    const [command, arg, ...rest] = text.slice(1).split(/\s+/);
    switch (command) {
        case 'group': state.group = true; break;
        case 'private': state.group = false; break;
        case 'user':
            if (arg) state.user = arg;
            else console.log('Usage: :user <ID>');
            break;
        case 'file':
            if (arg && fs.existsSync(path.resolve(startDir, arg))) await send(rest.join(' '), arg);
            else console.log('Usage: :file <path> [text]');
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
    if (positionals.length > 0 || options.file) await send(positionals.join(' '), options.file);
    else await runInteractive();
    scheduler.cancelAllJobs();
    await db.closeDatabase();
    process.exit(0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
