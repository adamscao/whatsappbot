#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DB_PATH="${PROJECT_ROOT}/database/whatsapp_bot.sqlite"
MODELS_JSON="${PROJECT_ROOT}/config/models.json"

TARGET_USER=""
TARGET_ENGINE="openai"
TARGET_MODEL="gpt-5-mini"

usage() {
    cat <<'EOF'
Usage:
  scripts/update-user-ai-preferences.sh [options]

Description:
  Update AI engine and model preferences in the user_preferences table.
  By default, all users are updated to:
    engine=openai
    model=gpt-5-mini

Options:
  -u, --user USER_ID     Update only the specified user
  -e, --engine ENGINE    Target engine (default: openai)
  -m, --model MODEL      Target model (default: gpt-5-mini)
  -h, --help             Show this help message

Examples:
  scripts/update-user-ai-preferences.sh
  scripts/update-user-ai-preferences.sh --user 108087717429375@lid
  scripts/update-user-ai-preferences.sh --engine openai --model gpt-5-chat-latest
  scripts/update-user-ai-preferences.sh -u 108087717429375@lid -e anthropic -m claude-sonnet-4-20250514
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        -u|--user)
            [[ $# -ge 2 ]] || { echo "Missing value for $1" >&2; usage; exit 1; }
            TARGET_USER="$2"
            shift 2
            ;;
        -e|--engine)
            [[ $# -ge 2 ]] || { echo "Missing value for $1" >&2; usage; exit 1; }
            TARGET_ENGINE="$2"
            shift 2
            ;;
        -m|--model)
            [[ $# -ge 2 ]] || { echo "Missing value for $1" >&2; usage; exit 1; }
            TARGET_MODEL="$2"
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            usage
            exit 1
            ;;
    esac
done

if [[ ! -f "${DB_PATH}" ]]; then
    echo "Database not found: ${DB_PATH}" >&2
    exit 1
fi

if [[ ! -f "${MODELS_JSON}" ]]; then
    echo "Model configuration not found: ${MODELS_JSON}" >&2
    exit 1
fi

if ! command -v sqlite3 >/dev/null 2>&1; then
    echo "sqlite3 is required but not installed." >&2
    exit 1
fi

if ! command -v node >/dev/null 2>&1; then
    echo "node is required but not installed." >&2
    exit 1
fi

if ! TARGET_ENGINE="${TARGET_ENGINE}" TARGET_MODEL="${TARGET_MODEL}" MODELS_JSON="${MODELS_JSON}" node <<'EOF'
const fs = require('fs');

const engine = process.env.TARGET_ENGINE;
const model = process.env.TARGET_MODEL;
const modelsPath = process.env.MODELS_JSON;

const config = JSON.parse(fs.readFileSync(modelsPath, 'utf8'));
const engineConfig = config[engine];

if (!engineConfig) {
    console.error(`Unknown engine: ${engine}`);
    process.exit(1);
}

const modelExists = engineConfig.models.some(item => item.id === model && item.enabled !== false);
if (!modelExists) {
    console.error(`Model ${model} is not enabled for engine ${engine}`);
    process.exit(1);
}
EOF
then
    exit 1
fi

sql_escape() {
    printf "%s" "$1" | sed "s/'/''/g"
}

escaped_engine="$(sql_escape "${TARGET_ENGINE}")"
escaped_model="$(sql_escape "${TARGET_MODEL}")"

if [[ -n "${TARGET_USER}" ]]; then
    escaped_user="$(sql_escape "${TARGET_USER}")"
    existing_user_count="$(sqlite3 "${DB_PATH}" "SELECT COUNT(*) FROM user_preferences WHERE user_id = '${escaped_user}';")"

    if [[ "${existing_user_count}" == "0" ]]; then
        echo "User not found in user_preferences: ${TARGET_USER}" >&2
        exit 1
    fi

    sqlite3 "${DB_PATH}" <<EOF
UPDATE user_preferences
SET engine = '${escaped_engine}',
    model = '${escaped_model}',
    updated_at = CURRENT_TIMESTAMP
WHERE user_id = '${escaped_user}';
EOF

    echo "Updated user ${TARGET_USER} to engine=${TARGET_ENGINE}, model=${TARGET_MODEL}"
    sqlite3 "${DB_PATH}" ".headers on" ".mode column" \
        "SELECT user_id, engine, model, updated_at FROM user_preferences WHERE user_id = '${escaped_user}';"
else
    sqlite3 "${DB_PATH}" <<EOF
UPDATE user_preferences
SET engine = '${escaped_engine}',
    model = '${escaped_model}',
    updated_at = CURRENT_TIMESTAMP;
EOF

    echo "Updated all users to engine=${TARGET_ENGINE}, model=${TARGET_MODEL}"
    sqlite3 "${DB_PATH}" ".headers on" ".mode column" \
        "SELECT engine, model, COUNT(*) AS user_count FROM user_preferences GROUP BY engine, model ORDER BY user_count DESC, engine, model;"
fi
