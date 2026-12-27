// services/ai/model_registry.js
// Keeps every slot (provider + tier) on the newest model version that passes
// the acceptance tests.

const config = require('../../config/config');
const logger = require('../../utils/logger');
const modelState = require('../../database/models/model_state');
const acceptance = require('./acceptance');

const providers = {
    openai: require('./providers/openai'),
    anthropic: require('./providers/anthropic')
};

const DAY = 24 * 60 * 60 * 1000;
const compareVersions = (a, b) => a[0] - b[0] || a[1] - b[1];

function parseSlot(slot) {
    const [providerName, tier] = slot.split('/');
    return { provider: providers[providerName], tier };
}

async function getState(slot) {
    return await modelState.get(slot)
        || { slot, current: config.AI.initialModels[slot], previous: null, blocked: [], checked_at: null };
}

// Newer versions of the current model's tier, best first
function findUpgrades({ models, tier, current, blocked = [], now = new Date(), policy = config.MODEL_UPDATES }) {
    const currentModel = models.find(model => model.id === current);
    const soon = new Date(now.getTime() + policy.urgentBeforeShutdownDays * DAY);
    // Not listed any more, or about to be: anything that works is better
    const urgent = !currentModel || (currentModel.shutdownAt && currentModel.shutdownAt <= soon);

    return models
        .filter(model => model.tier === tier && model.id !== current && !blocked.includes(model.id))
        .filter(model => !currentModel || compareVersions(model.version, currentModel.version) > 0)
        .filter(model => !model.shutdownAt || model.shutdownAt > soon)
        .filter(model => urgent || now - model.releasedAt >= policy.minAgeDays * DAY)
        .sort((a, b) => compareVersions(b.version, a.version));
}

async function checkSlot(slot) {
    const { provider, tier } = parseSlot(slot);
    const state = await getState(slot);
    const models = await provider.listModels();
    const upgrades = findUpgrades({ models, tier, current: state.current, blocked: state.blocked });

    if (!models.some(model => model.id === state.current) && upgrades.length === 0) {
        logger.error(`${slot}: ${state.current} is gone and the tier has no replacement; choose a new tier in config.js`);
    }

    let next = state;
    for (const candidate of upgrades) {
        const failures = await acceptance.run(provider, candidate.id);
        if (failures.length === 0) {
            logger.info(`${slot}: switched from ${state.current} to ${candidate.id}`);
            next = { ...state, current: candidate.id, previous: state.current };
            break;
        }
        // Not blocked: the failure may be temporary, so it is tried again next time
        logger.warn(`${slot}: ${candidate.id} failed acceptance: ${failures.join('; ')}`);
    }
    await modelState.save({ ...next, checked_at: new Date().toISOString() });
    return next.current;
}

let running = null;

// Check the slots that are due, or all of them with force
function checkForUpdates({ force = false } = {}) {
    running ??= (async () => {
        for (const slot of [config.AI.primary, config.AI.fallback]) {
            try {
                const { checked_at: checkedAt } = await getState(slot);
                const due = !checkedAt || Date.now() - new Date(checkedAt) >= config.MODEL_UPDATES.checkIntervalDays * DAY;
                if (force || due) await checkSlot(slot);
            } catch (error) {
                logger.error(`${slot}: model check failed: ${error.message}`, error);
            }
        }
    })().finally(() => { running = null; });
    return running;
}

// Return to the previous model and never pick the current one again
async function rollback(slot) {
    const state = await getState(slot);
    if (!state.previous) throw new Error(`${slot} has no previous model`);
    await modelState.save({
        ...state,
        current: state.previous,
        previous: null,
        blocked: [...state.blocked, state.current]
    });
    return state.previous;
}

module.exports = { parseSlot, getState, findUpgrades, checkForUpdates, rollback };
