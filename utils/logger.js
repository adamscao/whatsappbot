// utils/logger.js
// Logging utility for consistent log formatting across the application

const winston = require('winston');
const path = require('path');
const fs = require('fs');

// Ensure logs directory exists
const logsDir = path.join(__dirname, '../logs');
if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir);
}

// Configure logger
const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.errors({ stack: true }),
        winston.format.splat(),
        winston.format.json()
    ),
    defaultMeta: { service: 'whatsapp-bot' },
    transports: [
        new winston.transports.File({
            filename: path.join(logsDir, 'error.log'),
            level: 'error',
            maxsize: 5242880, // 5MB
            maxFiles: 5
        }),
        new winston.transports.File({
            filename: path.join(logsDir, 'combined.log'),
            maxsize: 10485760, // 10MB
            maxFiles: 5
        })
    ]
});

// If we're not in production, also log to the console (LOG_CONSOLE=false turns it off)
if (process.env.NODE_ENV !== 'production' && process.env.LOG_CONSOLE !== 'false') {
    logger.add(new winston.transports.Console({
        format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
        )
    }));
}

// Log information message
function info(message) {
    logger.info(message);
}

// Log warning message
function warn(message) {
    logger.warn(message);
}

// Log error message. Only selected fields of the error are kept: API errors
// carry whole requests and responses.
function error(message, err = null) {
    if (err) {
        logger.error({ message, stack: err.stack, status: err.status, code: err.code });
    } else {
        logger.error(message);
    }
}

// Log debug message
function debug(message) {
    logger.debug(message);
}

module.exports = {
    info,
    warn,
    error,
    debug
};