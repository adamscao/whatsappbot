// services/crypto/price_service.js
// Cryptocurrency price service for fetching and formatting crypto prices
//
// NOTE: CoinGecko's public /simple/price endpoint started returning 403 for
// this server's egress IP (their /coins/list endpoint still works fine, so
// it's specifically the price endpoint being blocked for datacenter IPs).
// Prices are now sourced from Binance's public market data API instead,
// which has no key requirement and is reachable from this host. The USD/CNY
// forex rate (Binance has no direct crypto/CNY pairs) comes from the
// Frankfurter API, a free, keyless forex rate service.

const axios = require('axios');
const logger = require('../../utils/logger');

const config = require('../../config/config');
const schedule = require('node-schedule');

const BINANCE_ALL_PRICES_URL = 'https://api.binance.com/api/v3/ticker/price';
const FX_RATE_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=CNY';
const FX_RATE_CACHE_MS = 60 * 60 * 1000; // 1 hour
const FALLBACK_USD_CNY_RATE = 7.1; // used only if the forex API is unreachable

// Store mapping of symbols (e.g. BTC) to Binance trading pair symbols (e.g. BTCUSDT)
let symbolToIdMap = {};
let idToSymbolMap = {};

// Cached USD->CNY forex rate, refreshed periodically
let cachedUsdCnyRate = null;
let cachedUsdCnyRateFetchedAt = 0;

// Fetch all USDT trading pairs from Binance to build a symbol to pair mapping
async function initCoinMappings() {
    try {
        logger.debug('Initializing cryptocurrency symbol mappings');

        const response = await axios.get(BINANCE_ALL_PRICES_URL, {
            timeout: 15000 // 15 seconds timeout
        });

        if (!response.data || !Array.isArray(response.data)) {
            throw new Error('Invalid response format from Binance API');
        }

        // Reset the mappings
        symbolToIdMap = {};
        idToSymbolMap = {};

        // Build mappings from every USDT trading pair (e.g. "BTCUSDT" -> base asset "BTC")
        for (const pair of response.data) {
            if (pair.symbol && pair.symbol.endsWith('USDT')) {
                const baseAsset = pair.symbol.slice(0, -('USDT'.length));
                if (!baseAsset) continue;

                symbolToIdMap[baseAsset] = pair.symbol;
                idToSymbolMap[pair.symbol] = baseAsset;
            }
        }

        logger.info(`Initialized mappings for ${Object.keys(symbolToIdMap).length} cryptocurrencies`);

        // Validate that all configured currencies can be mapped
        const configuredSymbols = config.CRYPTO_SCHEDULER.currencies;
        const unmappableSymbols = configuredSymbols.filter(sym => !symbolToIdMap[sym]);

        if (unmappableSymbols.length > 0) {
            logger.warn(`Could not map the following symbols to Binance trading pairs: ${unmappableSymbols.join(', ')}`);
        }

        return true;
    } catch (error) {
        logger.error(`Error initializing coin mappings: ${error.message}`, { error });

        // Set fallback mappings for common cryptocurrencies
        symbolToIdMap = {
            'BTC': 'BTCUSDT',
            'ETH': 'ETHUSDT',
            'LTC': 'LTCUSDT',
            'BCH': 'BCHUSDT'
        };

        idToSymbolMap = {
            'BTCUSDT': 'BTC',
            'ETHUSDT': 'ETH',
            'LTCUSDT': 'LTC',
            'BCHUSDT': 'BCH'
        };

        logger.warn('Using fallback cryptocurrency mappings');
        return false;
    }
}

// Get Binance trading pair symbol for a currency symbol
function getCoinId(symbol) {
    const upperSymbol = symbol.toUpperCase();
    return symbolToIdMap[upperSymbol] || `${upperSymbol}USDT`;
}

// Fetch (and cache) the current USD->CNY forex rate
async function getUsdCnyRate() {
    const now = Date.now();

    if (cachedUsdCnyRate && (now - cachedUsdCnyRateFetchedAt) < FX_RATE_CACHE_MS) {
        return cachedUsdCnyRate;
    }

    try {
        const response = await axios.get(FX_RATE_URL, {
            timeout: 10000
        });

        const rate = response.data && response.data.rates && response.data.rates.CNY;

        if (!rate) {
            throw new Error('Invalid response format from forex rate API');
        }

        cachedUsdCnyRate = rate;
        cachedUsdCnyRateFetchedAt = now;
        return rate;
    } catch (error) {
        logger.error(`Error fetching USD/CNY forex rate: ${error.message}`, { error });
        // Fall back to the last known good rate, or a static approximation
        return cachedUsdCnyRate || FALLBACK_USD_CNY_RATE;
    }
}

// Fetch cryptocurrency prices from API
async function getCryptoPrices(symbol = 'all') {
    try {
        // Ensure mappings are initialized
        if (Object.keys(symbolToIdMap).length === 0) {
            await initCoinMappings();
        }

        // Determine which currencies to fetch
        let requestedSymbols = [];

        if (symbol.toLowerCase() === 'all') {
            requestedSymbols = config.CRYPTO_SCHEDULER.currencies;
        } else {
            requestedSymbols = [symbol.toUpperCase()];
        }

        // Map to Binance trading pair symbols, dropping any pair Binance doesn't
        // actually list (a single unknown symbol would fail the whole batch request)
        const pairsToFetch = requestedSymbols
            .map(sym => getCoinId(sym))
            .filter(pair => idToSymbolMap[pair]);

        const unmappedSymbols = requestedSymbols.filter(sym => !idToSymbolMap[getCoinId(sym)]);
        if (unmappedSymbols.length > 0) {
            logger.warn(`Skipping symbols with no Binance USDT pair: ${unmappedSymbols.join(', ')}`);
        }

        if (pairsToFetch.length === 0) {
            return `No price data available for ${requestedSymbols.join(',')}`;
        }

        // Build API URL - Binance expects a JSON array for the `symbols` param
        const url = `${config.CRYPTO_SCHEDULER.apiEndpoint}?symbols=${encodeURIComponent(JSON.stringify(pairsToFetch))}`;

        logger.debug(`Fetching cryptocurrency prices from: ${url}`);

        const [response, usdCnyRate] = await Promise.all([
            axios.get(url, { timeout: 10000 }),
            getUsdCnyRate()
        ]);

        const tickers = Array.isArray(response.data) ? response.data : [response.data];

        if (!tickers || tickers.length === 0) {
            return `No price data available for ${pairsToFetch.join(',')}`;
        }

        // Format the response
        const formattedData = {};

        for (const ticker of tickers) {
            // Convert back to symbol (like BTC) if available, or use the pair
            const coinSymbol = idToSymbolMap[ticker.symbol] || ticker.symbol.toUpperCase();

            const usdPrice = parseFloat(ticker.lastPrice) || 0;
            const usdChange = parseFloat(ticker.priceChangePercent) || 0;

            formattedData[coinSymbol] = {
                usd: usdPrice,
                cny: usdPrice * usdCnyRate,
                usd_24h_change: usdChange,
                // Binance has no crypto/CNY pairs; approximate the CNY change
                // with the USD change since forex movement is negligible next
                // to crypto volatility over a 24h window
                cny_24h_change: usdChange
            };
        }

        logger.debug(`Fetched prices for ${Object.keys(formattedData).length} cryptocurrencies`);
        return formattedData;
    } catch (error) {
        logger.error(`Error fetching cryptocurrency prices: ${error.message}`, { error });
        return `Error fetching cryptocurrency prices: ${error.message}`;
    }
}

// Format cryptocurrency prices for display
function formatCryptoPrices(priceData) {
    if (typeof priceData === 'string') {
        // Error message
        return priceData;
    }
    
    try {
        let formattedText = "*Cryptocurrency Prices*\n\n";
        formattedText += "====================\n";
        formattedText += "货币   USD     CNY     涨跌幅\n";
        formattedText += "====================\n";
        
        for (const [coin, data] of Object.entries(priceData)) {
            // Format USD price
            const usdPrice = data.usd.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: data.usd < 1 ? 4 : 2
            });
            
            // Format CNY price
            const cnyPrice = data.cny.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: data.cny < 1 ? 4 : 2
            });
            
            // Format 24h change
            const change = data.usd_24h_change.toFixed(2);
            const changeSign = data.usd_24h_change >= 0 ? '+' : '';
            
            formattedText += `${coin} : $ ${usdPrice.padStart(6)} ¥ ${cnyPrice.padStart(6)}    ${changeSign}${change}%\n`;
        }
        
        return formattedText;
    } catch (error) {
        logger.error(`Error formatting cryptocurrency prices: ${error.message}`, { error });
        return "Error formatting cryptocurrency prices.";
    }
}

// Send cryptocurrency prices to specified chats
async function sendCryptoPrices(client, chatIds = []) {
    try {
        const priceData = await getCryptoPrices('all');
        const formattedPrices = formatCryptoPrices(priceData);
        
        if (!chatIds || chatIds.length === 0) {
            logger.debug('No chat IDs provided for sending cryptocurrency prices');
            return;
        }
        
        // Send prices to each chat
        for (const chatId of chatIds) {
            try {
                await client.sendMessage(chatId, formattedPrices);
                logger.debug(`Sent cryptocurrency prices to ${chatId}`);
            } catch (error) {
                logger.error(`Error sending prices to chat ${chatId}: ${error.message}`, { error });
            }
        }
    } catch (error) {
        logger.error(`Error in sendCryptoPrices: ${error.message}`, { error });
    }
}

// Schedule regular cryptocurrency price updates
function scheduleCryptoPriceUpdates(client, scheduler, chatIds = []) {
    try {
        if (!client || !scheduler) {
            logger.error('Invalid parameters for scheduling crypto price updates');
            return false;
        }
        
        const targetChats = chatIds.length > 0 ? chatIds : config.CRYPTO_SCHEDULER.targetGroups;
        
        if (!targetChats || targetChats.length === 0) {
            logger.debug('No target chats for cryptocurrency price updates');
            return false;
        }
        
        // Initialize coin mappings
        initCoinMappings();
        
        // Create a recurring rule based on the interval in config
        const interval = config.CRYPTO_SCHEDULER.intervalHours || 4;
        const rule = new schedule.RecurrenceRule();
        rule.hour = new schedule.Range(0, 23, interval);
        rule.minute = 0;
        
        // Schedule the job
        scheduler.scheduleRecurringJob('crypto_price_updates', rule, async () => {
            await sendCryptoPrices(client, targetChats);
        });
        
        logger.info(`Scheduled cryptocurrency price updates every ${interval} hours`);
        return true;
    } catch (error) {
        logger.error(`Error scheduling cryptocurrency updates: ${error.message}`, { error });
        return false;
    }
}

module.exports = {
    initCoinMappings,
    getCryptoPrices,
    formatCryptoPrices,
    sendCryptoPrices,
    scheduleCryptoPriceUpdates
};