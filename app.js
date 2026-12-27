// app.js
// Main application entry point - initializes WhatsApp client, database, and services

// Load environment variables
require('dotenv').config();

const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const db = require('./database/db');
const messageRouter = require('./controllers/message_router');
const reminderService = require('./services/reminder/reminder_service');
const priceService = require('./services/crypto/price_service');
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
            '--disable-web-security',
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

// Flag to prevent duplicate initialization
let isInitialized = false;

// QR code generation event handler
function handleQRCode(qr) {
    qrcode.generate(qr, { small: true });
    logger.info('QR code generated. Scan with WhatsApp to authenticate.');
}

// Ready event handler
function handleReady() {
    // Prevent duplicate initialization
    if (isInitialized) {
        logger.debug('Client already initialized, skipping duplicate ready event');
        return;
    }

    logger.info('WhatsApp client is ready');

    // Test if client can receive messages
    logger.debug('Message handler registered, waiting for messages...');

    // Initialize scheduled tasks
    scheduler.initScheduler();

    // Initialize reminder service
    reminderService.initReminderService(client);

    // Initialize cryptocurrency price updates
    if (config.CRYPTO_SCHEDULER.enabled) {
        priceService.scheduleCryptoPriceUpdates(client, scheduler);
    } else {
        logger.info('Scheduled cryptocurrency price updates are disabled');
    }

    // Log client info
    logger.info(`Logged in as: ${client.info.wid.user}`);

    // Mark as initialized
    isInitialized = true;
}

// Message event handler
function handleMessage(message) {
    return messageRouter.routeMessage(client, message);
}

// Authentication failure handler
function handleAuthFailure(error) {
    logger.error('Authentication failed', { error });
    logger.info('Please delete the .wwebjs_auth directory and restart the application');
    process.exit(1);
}

// Disconnection handler
function handleDisconnected(reason) {
    logger.warn('WhatsApp client disconnected', { reason });
    isInitialized = false;
}

// Loading screen handler
function handleLoadingScreen(percent, message) {
    logger.debug(`Loading: ${percent}% - ${message}`);
}

// Initialize application
async function initializeApp() {
    try {
        // Initialize database
        await db.initialize();
        logger.info('Database initialized successfully');
        
        // Set up event handlers
        client.on('qr', handleQRCode);
        client.on('ready', handleReady);
        client.on('message', handleMessage);
        client.on('auth_failure', handleAuthFailure);
        client.on('disconnected', handleDisconnected);
        client.on('loading_screen', handleLoadingScreen);
        
        // Start WhatsApp client
        logger.info('Starting WhatsApp client...');
        await client.initialize();
    } catch (error) {
        logger.error(`Failed to initialize application: ${error.message}`, { 
            error, 
            stack: error.stack 
        });
        process.exit(1);
    }
}

// Main execution
function main() {
    logger.info('Starting WhatsApp bot...');
    initializeApp();
}

// Global error handlers to prevent crashes
process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Rejection:', {
        reason: reason ? reason.toString() : 'Unknown',
        stack: reason && reason.stack ? reason.stack : 'No stack trace'
    });
});

process.on('uncaughtException', (error) => {
    logger.error('Uncaught Exception:', {
        error: error.message,
        stack: error.stack
    });
});

main();