// controllers/message_router.js
// Decides whether and how the bot reacts to an incoming message.
// Shared by the WhatsApp client (app.js) and the simulator (scripts/simulate.js).

const messageController = require('./message_controller');
const commandController = require('./command_controller');
const messageParser = require('../utils/message_parser');
const logger = require('../utils/logger');
const config = require('../config/config');

// Route an incoming message to the command or AI message controller
async function routeMessage(client, message) {
    try {
        logger.debug(`[MESSAGE EVENT FIRED] From: ${message.from}, IsStatus: ${message.isStatus}, Body: ${message.body ? message.body.substring(0, 50) : 'no body'}`);

        // Skip status messages
        if (message.isStatus) {
            logger.debug('Skipping status message');
            return;
        }

        // Skip messages from self
        if (message.fromMe) {
            logger.debug('Skipping message from self');
            return;
        }

        // Channels (newsletters) and broadcast lists are not conversations
        if (/@(newsletter|broadcast)$/.test(message.from)) {
            logger.debug('Skipping channel or broadcast message');
            return;
        }

        // Media and system notices arrive without text
        if (!message.body || !message.body.trim()) {
            logger.debug(`Skipping message without text, type: ${message.type}`);
            return;
        }

        logger.debug(`Received message from ${message.from}: ${message.body}`);
        
        // Determine if it's a group chat
        const isGroup = messageParser.isGroupMessage(message);

        // For group chats, check if bot is mentioned or group is whitelisted
        if (isGroup) {
            const isWhitelisted = config.GROUP_WHITELIST.enabled &&
                                  config.GROUP_WHITELIST.groups.includes(message.from);
            const isMentioned = messageParser.isBotMentioned(
                message,
                client.info.wid._serialized,
                config.BOT_IDS.ids
            );

            // Skip if not mentioned and not in whitelist
            if (!isMentioned && !isWhitelisted) {
                logger.debug('Message in group but bot not mentioned and not whitelisted, ignoring');
                return;
            }

            if (isMentioned) {
                logger.debug('Bot mentioned in group chat, processing message');
            } else if (isWhitelisted) {
                logger.debug('Message in whitelisted group, processing message');
            }
        }
        
        // Remove bot mention regardless of whether it's a group or private chat
        const processedBody = messageParser.removeBotMention(
            message.body,
            client.info.wid.user,
            config.BOT_IDS.ids
        );
        
        // Create a processed message object with the modified body
        const processedMessage = {...message, body: processedBody};
        
        logger.debug(`Processed message: ${processedBody}`);
        
        // Check if processed message is a command
        if (processedBody.startsWith(config.COMMANDS.prefix) || 
            processedBody.startsWith('!') || 
            processedBody.startsWith('/')) {
            logger.debug(`Detected command: ${processedBody}`);
            await commandController.handleCommand(client, processedMessage);
            return;
        }
        
        // Not a command, handle as regular message
        await messageController.handleMessage(client, processedMessage);
    } catch (error) {
        logger.error(`Error handling message: ${error.message}`, { error });
    }
}

module.exports = {
    routeMessage
};
