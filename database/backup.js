// database/backup.js
// Daily database backups

const fs = require('fs');
const path = require('path');
const db = require('./db');
const { today } = require('./models/usage');
const config = require('../config/config');
const logger = require('../utils/logger');

const NAME = /^daily-\d{4}-\d{2}-\d{2}\.sqlite$/;

async function backupDatabase() {
    try {
        const { backupDir, backupsToKeep } = config.DATABASE;
        fs.mkdirSync(backupDir, { recursive: true });
        const file = path.join(backupDir, `daily-${today()}.sqlite`);
        if (fs.existsSync(file)) return;

        await db.getConnection().run('VACUUM INTO ?', [file]);
        const old = fs.readdirSync(backupDir).filter(name => NAME.test(name)).sort().slice(0, -backupsToKeep);
        for (const name of old) fs.unlinkSync(path.join(backupDir, name));
        logger.info(`Database backed up to ${file}`);
    } catch (error) {
        logger.error(`Database backup failed: ${error.message}`, error);
    }
}

module.exports = { backupDatabase };
