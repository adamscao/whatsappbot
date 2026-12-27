// services/ai/providers/anthropic.js
// Anthropic: chat with tools (Messages API) and model list

const { Anthropic } = require('@anthropic-ai/sdk');
const config = require('../../../config/config');

let client = null;
function getClient() {
    client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: config.AI.timeoutMs, maxRetries: 1 });
    return client;
}

function mediaPart({ mimetype, data }) {
    return {
        type: mimetype.startsWith('image/') ? 'image' : 'document',
        source: { type: 'base64', media_type: mimetype, data }
    };
}

// Text after the last tool block, followed by the pages it cites
function finalText(content) {
    const lastTool = content.findLastIndex(block => block.type !== 'text' && !block.type.includes('thinking'));
    const blocks = content.slice(lastTool + 1).filter(block => block.type === 'text');
    const text = blocks.map(block => block.text).join('').trim();
    const urls = [...new Set(blocks.flatMap(block => block.citations || []).map(c => c.url).filter(Boolean))];
    return text && urls.length ? `${text}\n\n${urls.slice(0, 3).join('\n')}` : text;
}

// Returns { text, searched }. runTool(name, args) must return a string.
async function chat({ model, system, history, text, media = [], tools, runTool }) {
    const firstUser = history.findIndex(message => message.role === 'user');
    const messages = [
        ...(firstUser < 0 ? [] : history.slice(firstUser)).map(({ role, content }) => ({ role, content })),
        { role: 'user', content: [...media.map(mediaPart), { type: 'text', text }] }
    ];
    let searched = false;

    for (let round = 0; round < config.AI.maxToolRounds; round++) {
        const response = await getClient().messages.create({
            model,
            system,
            messages,
            tools: [
                { type: 'web_search_20250305', name: 'web_search', max_uses: config.AI.maxSearches },
                ...tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters }))
            ],
            output_config: { effort: config.AI.effort },
            max_tokens: config.AI.maxOutputTokens
        });

        searched ||= response.content.some(block => block.type === 'web_search_tool_result');
        if (response.stop_reason === 'pause_turn') {
            messages.push({ role: 'assistant', content: response.content });
            continue;
        }
        if (response.stop_reason !== 'tool_use') {
            const answer = finalText(response.content);
            if (!answer) throw new Error(`Empty response from ${model} (${response.stop_reason})`);
            return { text: answer, searched };
        }

        const results = [];
        for (const block of response.content.filter(item => item.type === 'tool_use')) {
            results.push({ type: 'tool_result', tool_use_id: block.id, content: await runTool(block.name, block.input) });
        }
        messages.push({ role: 'assistant', content: response.content }, { role: 'user', content: results });
    }
    throw new Error(`${model} did not finish within ${config.AI.maxToolRounds} tool rounds`);
}

async function listModels() {
    const models = [];
    for await (const model of getClient().models.list({ limit: 100 })) {
        const match = /^claude-[a-z]+-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(model.id);
        if (!match || !model.line) continue;
        models.push({
            id: model.id,
            tier: model.line,
            version: [Number(match[1]), Number(match[2] || 0)],
            releasedAt: new Date(model.created_at),
            shutdownAt: model.retires_at ? new Date(model.retires_at) : null
        });
    }
    return models;
}

module.exports = { chat, listModels };
