// app.js
// Main application entry point - initializes WhatsApp client, database, and services

// Load environment variables
require('dotenv').config();

const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const db = require('./database/db');
const { backupDatabase } = require('./database/backup');
const messageRouter = require('./controllers/message_router');
const reminderService = require('./services/reminder/reminder_service');
const priceService = require('./services/crypto/price_service');
const modelRegistry = require('./services/ai/model_registry');
const scheduler = require('./utils/scheduler');
const logger = require('./utils/logger');
const config = require('./config/config');

// Initialize WhatsApp client
const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        executablePath: config.CHROMIUM_PATH,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--disable-gpu',
            '--disable-features=IsolateOrigins,site-per-process',
            '--disable-blink-features=AutomationControlled',
            '--disable-features=VizDisplayCompositor',
            '--disable-software-rasterizer',
            '--disable-background-networking',
            '--disable-default-apps',
            '--disable-extensions',
            '--disable-sync',
            '--disable-translate',
            '--metrics-recording-only',
            '--mute-audio',
            '--no-default-browser-check',
            '--safebrowsing-disable-auto-update',
            '--disable-client-side-phishing-detection',
            '--disable-component-update'
        ]
    }
});

let isInitialized = false;
let isShuttingDown = false;

// Exit and let systemd start a fresh process
async function shutdown(code) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info('Shutting down');
    setTimeout(() => process.exit(code), 10000).unref();
    try {
        scheduler.cancelAllJobs();
        await client.destroy();
        await db.closeDatabase();
    } catch (error) {
        logger.error(`Error during shutdown: ${error.message}`, error);
    }
    process.exit(code);
}

// The connection can die without any event, so ask for its state regularly
function startWatchdog() {
    let failures = 0;
    setInterval(async () => {
        const timeout = new Promise(resolve => setTimeout(resolve, 30000, 'TIMEOUT'));
        const state = await Promise.race([client.getState().catch(error => error.message), timeout]);
        failures = state === 'CONNECTED' ? 0 : failures + 1;
        if (failures > 0) logger.warn(`WhatsApp state: ${state} (${failures}/3)`);
        if (failures >= 3) {
            logger.error('WhatsApp connection lost, restarting');
            shutdown(1);
        }
    }, 5 * 60 * 1000);
}

function handleReady() {
    // The event can fire more than once
    if (isInitialized) return;
    isInitialized = true;

    logger.info('WhatsApp client is ready');
    logger.info(`Logged in as: ${client.info.wid.user}`);

    scheduler.initScheduler();
    reminderService.initReminderService(client);
    if (config.CRYPTO_SCHEDULER.enabled) {
        priceService.scheduleCryptoPriceUpdates(client, scheduler);
    } else {
        logger.info('Scheduled cryptocurrency price updates are disabled');
    }
    scheduler.scheduleRecurringJob('maintenance', '30 4 * * *', runMaintenance);
    setTimeout(runMaintenance, 60 * 1000);
    if (config.WEEKLY_RESTART.enabled) {
        scheduler.scheduleRecurringJob('weekly_restart', config.WEEKLY_RESTART.rule, () => shutdown(0));
    }
    startWatchdog();
}

async function runMaintenance() {
    await backupDatabase();
    await modelRegistry.checkForUpdates();
}

async function main() {
    logger.info('Starting WhatsApp bot...');
    await db.initialize();

    client.on('qr', qr => {
        qrcode.generate(qr, { small: true });
        logger.info('QR code generated. Scan with WhatsApp to authenticate.');
    });
    client.on('ready', handleReady);
    client.on('message', message => messageRouter.routeMessage(client, message));
    client.on('auth_failure', message => {
        logger.error(`Authentication failed: ${message}. Delete .wwebjs_auth and restart to log in again`);
        shutdown(1);
    });
    client.on('disconnected', reason => {
        logger.error(`WhatsApp client disconnected: ${reason}`);
        shutdown(1);
    });
    await client.initialize();
}

process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));
process.on('unhandledRejection', reason => logger.error(`Unhandled rejection: ${reason?.message || reason}`, reason));
process.on('uncaughtException', error => logger.error(`Uncaught exception: ${error.message}`, error));

main().catch(error => {
    logger.error(`Failed to start: ${error.message}`, error);
    shutdown(1);
});
