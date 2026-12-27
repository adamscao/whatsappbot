const { test, beforeEach, before, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

process.chdir(path.join(__dirname, '..'));
process.env.DATABASE_PATH = ':memory:';
process.env.LOG_CONSOLE = 'false';
process.env.LOG_LEVEL = 'silent';

const db = require('../database/db');
const config = require('../config/config');
const usage = require('../database/models/usage');
const modelState = require('../database/models/model_state');
const registry = require('../services/ai/model_registry');
const acceptance = require('../services/ai/acceptance');
const openai = require('../services/ai/providers/openai');
const anthropic = require('../services/ai/providers/anthropic');
const { createRunner } = require('../services/ai/tools');
const { toWhatsApp } = require('../utils/format');
const { routeMessage } = require('../controllers/message_router');

const NOW = new Date('2026-12-27T00:00:00Z');
const model = (id, version, releasedAt, shutdownAt = null, tier = 'sol') =>
    ({ id, tier, version, releasedAt: new Date(releasedAt), shutdownAt: shutdownAt && new Date(shutdownAt) });
const ids = options => registry.findUpgrades({ tier: 'sol', now: NOW, ...options }).map(item => item.id);

let sent;
const client = {
    info: { wid: { user: '999' } },
    sendMessage: async (chatId, text) => { sent.push([chatId, text]); }
};
const incoming = (body, extra = {}) =>
    routeMessage(client, { type: 'chat', from: '1@c.us', body, mentionedIds: [], ...extra });

before(() => db.initialize());
beforeEach(async () => {
    sent = [];
    mock.restoreAll();
    for (const table of ['messages', 'reminders', 'daily_usage', 'model_state']) {
        await db.getConnection().run(`DELETE FROM ${table}`);
    }
});

test('upgrades to the newest settled version of the same tier', () => {
    const models = [
        model('gpt-6.2-sol', [6, 2], '2026-11-02'),
        model('gpt-6.10-sol', [6, 10], '2026-12-01'),
        model('gpt-6.3-sol', [6, 3], '2026-11-20'),
        model('gpt-7-sol', [7, 0], '2026-12-20'),
        model('gpt-7-astra', [7, 0], '2026-11-01', null, 'astra'),
        model('gpt-6.1-sol', [6, 1], '2026-09-27')
    ];
    assert.deepEqual(ids({ models, current: 'gpt-6.2-sol' }), ['gpt-6.10-sol', 'gpt-6.3-sol']);
    assert.deepEqual(ids({ models, current: 'gpt-6.2-sol', blocked: ['gpt-6.10-sol'] }), ['gpt-6.3-sol']);
    assert.deepEqual(ids({ models, current: 'gpt-6.10-sol' }), []);
});

test('does not wait when the current model is shutting down or gone', () => {
    const next = model('gpt-7-sol', [7, 0], '2026-12-20');
    assert.deepEqual(ids({ models: [model('gpt-6.2-sol', [6, 2], '2026-11-02', '2027-01-10'), next], current: 'gpt-6.2-sol' }), ['gpt-7-sol']);
    assert.deepEqual(ids({ models: [next], current: 'gpt-6.2-sol' }), ['gpt-7-sol']);
});

test('switches only after acceptance, and rollback is permanent', async () => {
    mock.method(anthropic, 'listModels', async () => []);
    mock.method(openai, 'listModels', async () => [
        model('gpt-6.2-sol', [6, 2], '2026-01-01'), model('gpt-6.3-sol', [6, 3], '2026-01-02'), model('gpt-6.4-sol', [6, 4], '2026-01-03')
    ]);
    mock.method(acceptance, 'run', async (provider, id) => id === 'gpt-6.4-sol' ? ['image: wrong result'] : []);
    await registry.checkForUpdates();
    assert.equal((await registry.getState('openai/sol')).current, 'gpt-6.3-sol');

    // Not due again yet
    openai.listModels.mock.resetCalls();
    await registry.checkForUpdates();
    assert.equal(openai.listModels.mock.callCount(), 0);

    await registry.rollback('openai/sol');
    await registry.checkForUpdates({ force: true });
    assert.equal((await registry.getState('openai/sol')).current, 'gpt-6.2-sol');
});

test('daily limits: tells the user once and resets at midnight in Beijing', async () => {
    const limits = { perUserPerDay: 1, totalPerDay: 2 };
    const evening = new Date('2026-12-27T15:59:00Z');
    assert.deepEqual(await usage.consume('a', limits, evening), { allowed: true, notify: true });
    assert.deepEqual(await usage.consume('a', limits, evening), { allowed: false, notify: true });
    assert.deepEqual(await usage.consume('a', limits, evening), { allowed: false, notify: false });
    assert.equal((await usage.consume('b', limits, evening)).allowed, true);
    assert.equal((await usage.consume('c', limits, evening)).allowed, false);
    assert.equal((await usage.consume('a', limits, new Date('2026-12-27T16:00:00Z'))).allowed, true);
});

test('ignores channels, status, stickers, empty text and groups without a mention', async () => {
    const chat = mock.method(openai, 'chat', async () => ({ text: 'hi' }));
    await incoming('news', { from: '5@newsletter' });
    await incoming('x', { from: 'status@broadcast' });
    await incoming('', {});
    await incoming('', { type: 'sticker', hasMedia: true });
    await incoming('notice', { type: 'e2e_notification' });
    await incoming('hello', { from: '7@g.us', author: '1@lid' });
    assert.equal(chat.mock.callCount(), 0);
    await incoming('@999 hello', { from: '7@g.us', author: '1@lid', mentionedIds: ['999@c.us'] });
    assert.equal(chat.mock.calls[0].arguments[0].text, 'hello');
    assert.deepEqual(sent, [['7@g.us', 'hi']]);
});

test('history has earlier messages once and not the current one', async () => {
    const chat = mock.method(openai, 'chat', async ({ text }) => ({ text: `re ${text}` }));
    // Sent together: must still be answered in order
    await Promise.all([incoming('one'), incoming('two')]);
    assert.deepEqual(chat.mock.calls[1].arguments[0].history,
        [{ role: 'user', content: 'one' }, { role: 'assistant', content: 're one' }]);
    assert.deepEqual(sent.map(item => item[1]), ['re one', 're two']);
});

test('fallback takes over and knows what the first model already did', async () => {
    const time = new Date(Date.now() + 3600000).toISOString();
    mock.method(openai, 'chat', async ({ runTool }) => {
        await runTool('create_reminder', { time, content: '开会' });
        throw new Error('boom');
    });
    const second = mock.method(anthropic, 'chat', async () => ({ text: 'done' }));
    await incoming('提醒我开会');
    assert.match(second.mock.calls[0].arguments[0].system, /Already done.*create_reminder/s);
    assert.deepEqual(sent, [['1@c.us', 'done']]);
});

test('apologizes when both providers fail', async () => {
    mock.method(openai, 'chat', async () => { throw new Error('a'); });
    mock.method(anthropic, 'chat', async () => { throw new Error('b'); });
    await incoming('hi');
    assert.match(sent[0][1], /抱歉/);
});

test('media: pictures stay available for follow-ups, voice is transcribed, video is refused', async () => {
    const chat = mock.method(openai, 'chat', async () => ({ text: 'ok' }));
    const from = '2@c.us';
    const file = (mimetype, data = 'AAAA') => async () => ({ mimetype, data });
    await incoming('', { from, type: 'image', hasMedia: true, downloadMedia: file('image/jpeg') });
    await incoming('左边是什么', { from });
    assert.equal(chat.mock.calls[0].arguments[0].media.length, 1);
    assert.equal(chat.mock.calls[1].arguments[0].media.length, 1);
    await incoming('$clear', { from });
    await incoming('hi', { from });
    assert.equal(chat.mock.calls[2].arguments[0].media.length, 0);

    sent = [];
    await incoming('', { from, type: 'video', hasMedia: true });
    await incoming('', { from, type: 'image', hasMedia: true, downloadMedia: file('image/png', 'A'.repeat(config.MEDIA.maxFileBytes * 2)) });
    assert.match(sent[0][1], /视频/);
    assert.match(sent[1][1], /太大/);
});

test('quoted messages are included', async () => {
    const chat = mock.method(openai, 'chat', async () => ({ text: 'ok' }));
    await incoming('翻译一下', { from: '3@c.us', hasQuotedMsg: true, getQuotedMessage: async () => ({ body: 'good morning', hasMedia: false }) });
    assert.match(chat.mock.calls[0].arguments[0].text, /good morning[\s\S]*翻译一下/);
});

test('reminders belong to one user in one chat and cannot be in the past', async () => {
    const run = async (context, name, args = {}) => JSON.parse(await createRunner(context).runTool(name, args));
    const mine = { userId: '1', chatId: '1@c.us' };
    const time = new Date(Date.now() + 3600000).toISOString();
    const { id } = await run(mine, 'create_reminder', { time, content: 'x' });
    assert.ok(id);
    assert.equal((await run(mine, 'create_reminder', { time, content: 'x' })).id, id);
    assert.ok((await run(mine, 'create_reminder', { time: '2020-01-01T00:00:00Z', content: 'x' })).error);
    assert.equal((await run({ ...mine, chatId: '7@g.us' }, 'list_reminders')).length, 0);
    assert.ok((await run({ ...mine, userId: '2' }, 'delete_reminder', { id })).error);
    assert.equal((await run(mine, 'delete_reminder', { id })).deleted, id);
});

test('the AI is told which reminders exist', async () => {
    const chat = mock.method(openai, 'chat', async () => ({ text: 'ok' }));
    const context = { userId: '4', chatId: '4@c.us' };
    await createRunner(context).runTool('create_reminder', { time: new Date(Date.now() + 3600000).toISOString(), content: '交房租' });
    await incoming('hi', { from: '4@c.us' });
    assert.match(chat.mock.calls[0].arguments[0].system, /交房租/);
});

test('weekly restart is on Monday 04:30 in Beijing', () => {
    const job = require('node-schedule').scheduleJob(config.WEEKLY_RESTART.rule, () => {});
    const next = new Date(job.nextInvocation().getTime());
    job.cancel();
    assert.equal(next.toLocaleString('en-GB', { timeZone: 'Asia/Shanghai', weekday: 'long', hour: '2-digit', minute: '2-digit' }), 'Monday 04:30');
});

test('formats for WhatsApp', () => {
    assert.equal(
        toWhatsApp('## Title\n**bold** see [site](https://a.com/x?utm_source=openai)\n```\n**raw**\n```'),
        '*Title*\n*bold* see site: https://a.com/x\n```\n**raw**\n```'
    );
});
