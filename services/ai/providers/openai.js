// services/ai/providers/openai.js
// OpenAI: chat with tools (Responses API), transcription and model list

const { OpenAI, toFile } = require('openai');
const config = require('../../../config/config');

let client = null;
function getClient() {
    client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: config.AI.timeoutMs, maxRetries: 1 });
    return client;
}

function mediaPart({ mimetype, data, filename }) {
    const url = `data:${mimetype};base64,${data}`;
    return mimetype.startsWith('image/')
        ? { type: 'input_image', image_url: url }
        : { type: 'input_file', filename: filename || 'document.pdf', file_data: url };
}

// Returns { text, searched }. runTool(name, args) must return a string.
async function chat({ model, system, history, text, media = [], tools, runTool }) {
    const input = [
        ...history.map(({ role, content }) => ({ role, content })),
        { role: 'user', content: [...media.map(mediaPart), { type: 'input_text', text }] }
    ];
    let searched = false;

    for (let round = 0; round < config.AI.maxToolRounds; round++) {
        const response = await getClient().responses.create({
            model,
            instructions: system,
            input,
            tools: [
                { type: 'web_search' },
                ...tools.map(({ name, description, parameters }) =>
                    ({ type: 'function', name, description, parameters, strict: false }))
            ],
            max_tool_calls: config.AI.maxSearches,
            reasoning: { effort: config.AI.effort },
            max_output_tokens: config.AI.maxOutputTokens,
            // Nothing is kept at OpenAI, so reasoning has to travel with the input
            store: false,
            include: ['reasoning.encrypted_content']
        });

        searched ||= response.output.some(item => item.type === 'web_search_call');
        const calls = response.output.filter(item => item.type === 'function_call');
        if (calls.length === 0) {
            const answer = response.output_text?.trim();
            if (!answer) throw new Error(`Empty response from ${model} (${response.status})`);
            return { text: answer, searched };
        }

        input.push(...response.output);
        for (const call of calls) {
            input.push({
                type: 'function_call_output',
                call_id: call.call_id,
                output: await runTool(call.name, JSON.parse(call.arguments || '{}'))
            });
        }
    }
    throw new Error(`${model} did not finish within ${config.AI.maxToolRounds} tool rounds`);
}

async function transcribe({ data, mimetype }) {
    const type = mimetype.split(';')[0];
    const extension = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
        'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm', 'audio/flac': 'flac' }[type] || 'ogg';
    const file = await toFile(Buffer.from(data, 'base64'), `voice.${extension}`, { type });
    const result = await getClient().audio.transcriptions.create({ model: config.AI.transcriptionModel, file });
    return result.text.trim();
}

// Variants such as gpt-6.2-sol-healthcare do not match any tier
async function listModels() {
    const models = [];
    for await (const model of getClient().models.list()) {
        const match = /^gpt-(\d+)(?:\.(\d+))?-([a-z]+)$/.exec(model.id);
        if (!match) continue;
        models.push({
            id: model.id,
            tier: match[3],
            version: [Number(match[1]), Number(match[2] || 0)],
            releasedAt: new Date(model.created * 1000),
            shutdownAt: model.shutdown_date ? new Date(model.shutdown_date) : null
        });
    }
    return models;
}

module.exports = { chat, transcribe, listModels };
