// config/config.js
// Configuration settings for the application

const number = (name, fallback) => {
    const value = Number(process.env[name]);
    return process.env[name] && Number.isFinite(value) ? value : fallback;
};

// All user-facing times and daily limits use this time zone
const TIME_ZONE = 'Asia/Shanghai';

const DATABASE = {
    path: process.env.DATABASE_PATH || './database/whatsapp_bot.sqlite',
    backupDir: process.env.BACKUP_DIR || './backups',
    backupsToKeep: 14
};

// Browser used by whatsapp-web.js
const CHROMIUM_PATH = process.env.CHROMIUM_PATH || '/usr/bin/chromium-browser';

// Chromium's memory use grows over months, so production restarts weekly:
// Monday 04:30 in TIME_ZONE. systemd starts the bot again.
const WEEKLY_RESTART = {
    enabled: process.env.NODE_ENV === 'production',
    rule: { rule: '30 4 * * 1', tz: TIME_ZONE }
};

const COMMAND_PREFIXES = ['$', '!', '/'];

const AI = {
    // A slot is "<provider>/<tier>". The model that serves it is chosen by
    // services/ai/model_registry.js, which moves to newer versions by itself.
    primary: 'openai/sol',
    fallback: 'anthropic/sonnet',
    // Starting points, used until the registry finds something newer
    initialModels: {
        'openai/sol': 'gpt-6.2-sol',
        'anthropic/sonnet': 'claude-sonnet-5-5'
    },
    transcriptionModel: 'gpt-transcribe',
    effort: 'low',
    maxOutputTokens: 8000,
    maxToolRounds: 8,
    maxSearches: 4,
    timeoutMs: 120000
};

const MODEL_UPDATES = {
    checkIntervalDays: 7,
    // Give new releases time to settle before using them
    minAgeDays: 14,
    // Move without waiting when the current model is about to be shut down
    urgentBeforeShutdownDays: 30
};

// AI replies per day; anyone may talk to the bot, so these cap the API bill
const LIMITS = {
    perUserPerDay: number('DAILY_LIMIT_PER_USER', 30),
    totalPerDay: number('DAILY_LIMIT_TOTAL', 300)
};

const MEDIA = {
    maxFileBytes: 15 * 1024 * 1024,
    maxAudioBytes: 5 * 1024 * 1024,
    // A picture or PDF stays available for follow-up questions this long
    followUpMinutes: 15
};

const CRYPTO_SCHEDULER = {
    // Automatic pushes go to real groups, so they are off outside production
    // unless CRYPTO_PUSH_ENABLED=true
    enabled: process.env.CRYPTO_PUSH_ENABLED
        ? process.env.CRYPTO_PUSH_ENABLED === 'true'
        : process.env.NODE_ENV === 'production',
    intervalHours: 4,
    // Array of group IDs to send automatic updates to
    targetGroups: ['120363392098042428@g.us'],
    // List of cryptocurrencies to track
    currencies: ['BTC', 'ETH', 'LTC', 'BCH'],
    // API endpoint for fetching prices (CoinGecko's price endpoint 403s from
    // this server's IP, so we use Binance's public market data API instead)
    apiEndpoint: 'https://api.binance.com/api/v3/ticker/24hr'
};

// IDs the bot may be mentioned by, besides the one it is logged in with
const BOT_IDS = [
    '8618980575100',    // Primary phone number
    '5712893722756'     // Linked ID (lid)
];

const CONTEXT = {
    maxMessages: 20,
    maxAgeHours: 24
};

const REMINDERS = {
    checkIntervalMinutes: 1,
    prefix: '⏰ 提醒：'
};

module.exports = {
    TIME_ZONE,
    DATABASE,
    CHROMIUM_PATH,
    WEEKLY_RESTART,
    COMMAND_PREFIXES,
    AI,
    MODEL_UPDATES,
    LIMITS,
    MEDIA,
    CRYPTO_SCHEDULER,
    BOT_IDS,
    CONTEXT,
    REMINDERS
};
