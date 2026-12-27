// services/ai/assistant.js
// Answers a message with the primary model, or the fallback when that fails.

const config = require('../../config/config');
const logger = require('../../utils/logger');
const registry = require('./model_registry');
const openai = require('./providers/openai');
const prompt = require('./prompt');
const tools = require('./tools');
const { toWhatsApp } = require('../../utils/format');

const isModelGone = error => error.status === 404 || error.code === 'model_not_found';

async function reply({ text, media, history, context }) {
    const { runTool, changes } = tools.createRunner(context);

    async function attempt(slot, model) {
        const { provider } = registry.parseSlot(slot);
        const done = changes.length
            ? `\n\nAlready done for the current message, do not repeat it, just confirm: ${changes.join('; ')}`
            : '';
        const system = prompt.build({ reminders: await tools.listReminders(context) }) + done;
        const started = Date.now();
        const result = await provider.chat({
            model, system, history, text, media, tools: tools.definitions, runTool
        });
        logger.info(`Answered with ${model} in ${Date.now() - started} ms${result.searched ? ', searched the web' : ''}`);
        return toWhatsApp(result.text);
    }

    const primary = await registry.getState(config.AI.primary);
    try {
        return await attempt(config.AI.primary, primary.current);
    } catch (error) {
        logger.error(`${primary.current} failed: ${error.message}`, error);
        if (isModelGone(error)) {
            // Look for a replacement now instead of at the next weekly check
            registry.checkForUpdates({ force: true });
        }
    }
    const fallback = await registry.getState(config.AI.fallback);
    return attempt(config.AI.fallback, fallback.current);
}

module.exports = { reply, transcribe: openai.transcribe };
