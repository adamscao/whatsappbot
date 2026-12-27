// controllers/message_controller.js
// Controller for processing and responding to messages

const commandController = require('./command_controller');
const messageModel = require('../database/models/message');
const userPreferences = require('../database/models/user_preferences');
const aiService = require('../services/ai/ai_service');
const messageParser = require('../utils/message_parser');
const logger = require('../utils/logger');
const config = require('../config/config');

// Process incoming message
async function handleMessage(client, msg) {
    try {
        // Skip status messages and messages from the bot itself
        if (msg.isStatus || msg.fromMe) {
            return;
        }
        
        // Get basic message info
        const chatId = msg.from;
        const userId = msg.author || msg.from.split('@')[0];
        const isGroup = messageParser.isGroupMessage(msg);
        
        logger.debug(`Processing AI response for message: "${msg.body}"`);
        
        // Read the context before saving, so it does not contain the current message
        const messageHistory = await getMessageHistory(chatId, userId);
        await saveMessageToDatabase(msg, chatId, msg.body, 'user');
        
        // Process the AI response
        await processAIResponse(client, msg, userId, chatId, messageHistory);
    } catch (error) {
        logger.error(`Error processing message: ${error.message}`, { error });
    }
}

// Process AI response
async function processAIResponse(client, msg, userId, chatId, messageHistory) {
    try {
        // Send typing indicator
        await client.sendPresenceAvailable();

        // Use the already processed message text (bot mentions already removed in app.js)
        const messageText = msg.body;

        // Send to AI service (AI engines now have built-in web search)
        let aiResponse;
        try {
            logger.debug(`Sending message to AI: "${messageText}"`);
            aiResponse = await aiService.sendMessage(userId, chatId, messageText, messageHistory);
        } catch (aiError) {
            logger.error(`Error getting AI response: ${aiError.message}`, { error: aiError });
            aiResponse = "I'm sorry, I encountered an error processing your request. Please try again later.";
        }

        const responseText = String(aiResponse || "I'm sorry, I couldn't generate a response.");

        await client.sendMessage(chatId, responseText);

        // Save AI response to database
        await saveMessageToDatabase(msg, chatId, responseText, 'assistant');

        logger.debug(`Sent AI response to ${chatId}`);
    } catch (error) {
        logger.error(`Error in processAIResponse: ${error.message}`, { error });

        // Send error message
        try {
            await client.sendMessage(
                msg.from,
                "I'm sorry, I encountered an error while processing your message. Please try again later."
            );
        } catch (sendError) {
            logger.error(`Error sending error message: ${sendError.message}`, { error: sendError });
        }
    }
}

// Save message to database
async function saveMessageToDatabase(msg, chatId, content, role = 'user') {
    try {
        const timestamp = new Date();
        const userId = msg.author || msg.from.split('@')[0];
        
        await messageModel.saveMessage({
            userId,
            chatId,
            content,
            role,
            timestamp
        });
        
        logger.debug(`Saved ${role} message to database for chat ${chatId}`);
    } catch (error) {
        logger.error(`Error saving message to database: ${error.message}`, { error });
    }
}

// Get message history for context
async function getMessageHistory(chatId, userId) {
    try {
        // Get messages from database
        const dbMessages = await messageModel.getChatHistory(
            chatId, 
            config.MESSAGE_STORAGE.maxContextMessages,
            config.MESSAGE_STORAGE.contextExpirationHours
        );
        
        // Format for AI consumption
        const formattedMessages = dbMessages.map(msg => ({
            role: msg.role,
            content: msg.content
        }));
        
        // Add system message if not present
        let hasSystemMessage = formattedMessages.some(msg => msg.role === 'system');
        
        if (!hasSystemMessage) {
            // Get user preferences
            const userPrefs = await userPreferences.getUserPreferences(userId, chatId);
            const engineName = userPrefs.engine || config.DEFAULTS.engine;
            
            // Add system message based on engine
            formattedMessages.unshift({
                role: 'system',
                content: config.DEFAULTS.systemPrompt
            });
        }
        
        return formattedMessages;
    } catch (error) {
        logger.error(`Error getting message history: ${error.message}`, { error });
        
        // Return empty history if there's an error
        return [{
            role: 'system',
            content: config.DEFAULTS.systemPrompt
        }];
    }
}

module.exports = {
    handleMessage,
    processAIResponse,
    saveMessageToDatabase,
    getMessageHistory
};