// utils/format.js
// Convert Markdown that models still produce to WhatsApp formatting

function toWhatsApp(text) {
    return text
        .split(/(```[\s\S]*?```)/)
        .map((part, index) => index % 2 ? part : part
            .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (match, label, url) =>
                label === url ? url : `${label}: ${url}`)
            .replace(/([?&])utm_source=openai\b(&?)/g, (match, start, more) => more ? start : '')
            .replace(/^#{1,6}\s+(.+?)\s*$/gm, (match, title) => `*${title.replace(/\*/g, '')}*`)
            .replace(/\*\*(.+?)\*\*/g, '*$1*'))
        .join('')
        .trim();
}

module.exports = { toWhatsApp };
