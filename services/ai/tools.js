// services/ai/tools.js
// Functions the AI can call. They only reach the data of the current user and chat.

const reminderModel = require('../../database/models/reminder');
const priceService = require('../crypto/price_service');
const logger = require('../../utils/logger');
const { formatTime } = require('../../utils/time');

async function listReminders({ userId, chatId }) {
    const reminders = await reminderModel.getUserReminders(userId, chatId);
    return reminders.map(({ id, content, trigger_time: time }) => ({ id, content, time: formatTime(new Date(time)) }));
}

const tools = [
    {
        name: 'create_reminder',
        description: 'Create a one-time reminder. The bot sends the content to this chat at the given time.',
        parameters: {
            type: 'object',
            properties: {
                time: { type: 'string', description: 'ISO 8601 date and time with UTC offset, e.g. 2026-05-20T15:30:00+08:00' },
                content: { type: 'string', description: 'Only the thing to remember, in the language of the user, e.g. "开会", without "remind you to"' }
            },
            required: ['time', 'content'],
            additionalProperties: false
        },
        changesData: true,
        async run({ time, content }, { userId, chatId, isGroup }) {
            const date = new Date(time);
            if (Number.isNaN(date.getTime()) || !content?.trim()) return { error: 'Invalid time or content' };
            if (date <= new Date()) return { error: `The time is in the past. It is now ${formatTime(new Date())}` };
            const existing = await listReminders({ userId, chatId });
            const same = existing.find(item => item.time === formatTime(date) && item.content === content.trim());
            if (same) return { ...same, note: 'This reminder was already set' };
            const id = await reminderModel.createReminder({ userId, chatId, content: content.trim(), time: date, isGroup });
            return id ? { id, time: formatTime(date), content } : { error: 'Could not save the reminder' };
        }
    },
    {
        name: 'list_reminders',
        description: "List the user's upcoming reminders in this chat.",
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        run: (args, context) => listReminders(context)
    },
    {
        name: 'delete_reminder',
        description: 'Delete a reminder by ID. Use list_reminders first if you do not know the ID.',
        parameters: {
            type: 'object',
            properties: { id: { type: 'integer' } },
            required: ['id'],
            additionalProperties: false
        },
        changesData: true,
        async run({ id }, { userId, chatId }) {
            return await reminderModel.removeReminder(id, userId, chatId) ? { deleted: id } : { error: `No reminder ${id}` };
        }
    },
    {
        name: 'get_crypto_price',
        description: 'Current cryptocurrency price in USD and CNY with the 24-hour change in percent.',
        parameters: {
            type: 'object',
            properties: { symbol: { type: 'string', description: 'Ticker such as BTC, or "all" for the main ones' } },
            required: ['symbol'],
            additionalProperties: false
        },
        run: ({ symbol }) => priceService.getCryptoPrices(symbol)
    }
];

const definitions = tools.map(({ name, description, parameters }) => ({ name, description, parameters }));

// Runs tools for one message. changes lists what was already done, so that a
// second model taking over does not do it again.
function createRunner(context) {
    const changes = [];
    async function runTool(name, args) {
        const tool = tools.find(item => item.name === name);
        let result;
        try {
            result = tool ? await tool.run(args, context) : { error: `Unknown tool ${name}` };
            if (tool?.changesData && !result.error) changes.push(`${name} ${JSON.stringify(result)}`);
        } catch (error) {
            logger.error(`Tool ${name} failed: ${error.message}`, error);
            result = { error: 'The tool failed' };
        }
        return JSON.stringify(result);
    }
    return { runTool, changes };
}

module.exports = { definitions, createRunner, listReminders };
