// services/ai/acceptance.js
// Real requests a model has to handle before the bot starts using it.

const zlib = require('zlib');
const prompt = require('./prompt');
const { definitions } = require('./tools');

// A 64x64 PNG in one color
function solidPng(rgb, size = 64) {
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]);
        const length = Buffer.alloc(4);
        const crc = Buffer.alloc(4);
        length.writeUInt32BE(data.length);
        crc.writeUInt32BE(zlib.crc32(body));
        return Buffer.concat([length, body, crc]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(size).fill(Buffer.from(rgb)))]);
    return Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(size).fill(row)))),
        chunk('IEND', Buffer.alloc(0))
    ]).toString('base64');
}

const NOW = new Date('2026-06-10T02:00:00Z'); // 10:00 in Beijing

const cases = {
    context: {
        history: [{ role: 'user', content: '我的幸运数字是 4271' }, { role: 'assistant', content: '记住了。' }],
        text: '我的幸运数字乘以 2 是多少？只回答数字。',
        check: ({ text }) => text.replace(/[,，\s]/g, '').includes('8542')
    },
    reminder: {
        text: '明天下午3点提醒我开会',
        check: ({ calls }) => calls.length === 1 && calls[0].name === 'create_reminder'
            && new Date(calls[0].args.time).getTime() === Date.parse('2026-06-11T07:00:00Z')
    },
    search: {
        text: '请联网搜索：今天有什么重要的国际新闻？用一句话回答。',
        check: ({ searched }) => searched
    },
    image: {
        text: '这张图是什么颜色？只回答颜色。',
        media: [{ mimetype: 'image/png', data: solidPng([255, 0, 0]) }],
        check: ({ text }) => /红|red/i.test(text)
    }
};

async function runCase(provider, model, { history = [], text, media = [], check }) {
    const calls = [];
    const result = await provider.chat({
        model,
        system: prompt.build({ now: NOW }),
        history,
        text,
        media,
        tools: definitions,
        runTool: async (name, args) => {
            calls.push({ name, args });
            return JSON.stringify({ ok: true, id: 1 });
        }
    });
    return check({ ...result, calls });
}

// Returns the descriptions of failed cases; empty means the model is good
async function run(provider, model) {
    const results = await Promise.all(Object.entries(cases).map(async ([name, testCase]) => {
        try {
            return await runCase(provider, model, testCase) ? null : `${name}: wrong result`;
        } catch (error) {
            return `${name}: ${error.message}`;
        }
    }));
    return results.filter(Boolean);
}

module.exports = { run };
