// services/reminder/reminder_service.js
// Sends reminders when they are due

const schedule = require('node-schedule');
const reminderModel = require('../../database/models/reminder');
const logger = require('../../utils/logger');
const scheduler = require('../../utils/scheduler');
const config = require('../../config/config');

let checking = false;

async function sendDueReminders(client) {
    // A slow check must not overlap with the next one and send twice
    if (checking) return;
    checking = true;
    try {
        for (const reminder of await reminderModel.getDueReminders()) {
            try {
                await client.sendMessage(reminder.chat_id, `${config.REMINDERS.prefix}${reminder.content}`);
                await reminderModel.markReminderAsTriggered(reminder.id);
            } catch (error) {
                logger.error(`Error sending reminder ${reminder.id}: ${error.message}`, error);
            }
        }
    } catch (error) {
        logger.error(`Error checking reminders: ${error.message}`, error);
    } finally {
        checking = false;
    }
}

function initReminderService(client) {
    const rule = new schedule.RecurrenceRule();
    rule.minute = new schedule.Range(0, 59, config.REMINDERS.checkIntervalMinutes);
    scheduler.scheduleRecurringJob('reminder_check', rule, () => sendDueReminders(client));
    // Catch up on what was due while the bot was down
    setTimeout(() => sendDueReminders(client), 5000);
}

module.exports = { initReminderService };
