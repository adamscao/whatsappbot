// utils/time.js

const config = require('../config/config');

// 2026/12/28 星期一 15:00
function formatTime(date) {
    return date.toLocaleString('zh-CN', {
        timeZone: config.TIME_ZONE,
        year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long',
        hour: '2-digit', minute: '2-digit', hour12: false
    });
}

module.exports = { formatTime };
