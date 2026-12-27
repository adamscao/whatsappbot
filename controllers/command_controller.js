// controllers/command_controller.js
// Shortcuts that work without the AI

const messageController = require('./message_controller');
const messageModel = require('../database/models/message');
const reminderModel = require('../database/models/reminder');
const priceService = require('../services/crypto/price_service');
const media = require('../services/media');
const { formatTime } = require('../utils/time');

const HELP = `*我能做什么*

直接用文字或语音跟我说就行，例如：
- 明天下午3点提醒我开会
- 我有哪些提醒？把开会那个取消
- 比特币现在多少钱？
- 今天有什么新闻？

也可以发图片、PDF，或引用一条消息来提问。群里请 @我。

*快捷命令*
$price [代币] - 加密货币价格
$listrem - 列出提醒
$rmrem <编号> - 删除提醒
$clear - 清除对话记录
$help - 显示本帮助`;

const commands = {
    help: ({ reply }) => reply(HELP),

    async clear({ chatId, reply }) {
        media.forget(chatId);
        await messageModel.clearChatHistory(chatId);
        await reply('对话记录已清除。');
    },

    async price({ reply }, [symbol = 'all']) {
        await reply(priceService.formatCryptoPrices(await priceService.getCryptoPrices(symbol)));
    },

    async listrem({ userId, chatId, reply }) {
        const reminders = await reminderModel.getUserReminders(userId, chatId);
        await reply(reminders.length
            ? `*你的提醒*\n\n${reminders.map(({ id, content, trigger_time: time }) =>
                `*${id}.* ${content}\n${formatTime(new Date(time))}`).join('\n\n')}`
            : '你没有待触发的提醒。');
    },

    async rmrem({ userId, chatId, reply }, [id]) {
        if (!/^\d+$/.test(id || '')) return reply('请写上提醒编号，例如：$rmrem 12');
        const removed = await reminderModel.removeReminder(Number(id), userId, chatId);
        return reply(removed ? `✅ 提醒 ${id} 已删除。` : `没有编号为 ${id} 的提醒。`);
    },

    reminder(request, args) {
        if (args.length === 0) return request.reply('请写上时间和内容，例如：$reminder 明天下午3点开会');
        return messageController.handleMessage({ ...request, text: `设置提醒：${args.join(' ')}` });
    }
};

async function handleCommand(request) {
    const [name, ...args] = request.text.slice(1).trim().split(/\s+/);
    const command = Object.hasOwn(commands, name.toLowerCase()) && commands[name.toLowerCase()];
    if (command) await command(request, args);
    else await request.reply(`没有 *${name}* 这个命令。发送 $help 查看用法，或者直接用文字告诉我。`);
}

module.exports = { handleCommand };
