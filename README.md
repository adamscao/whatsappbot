# WhatsApp AI Bot

A WhatsApp bot built with whatsapp-web.js. People talk to it in plain language,
by text or voice; it answers with AI, searches the web, reads pictures and PDFs,
sets reminders and reports cryptocurrency prices.

## How it works

1. `app.js` connects to WhatsApp, restarts on connection loss and every
   Monday at 04:30, and runs the daily maintenance.
2. `controllers/message_router.js` picks the messages to react to: private chats, and
   groups where the bot is mentioned. Channels, broadcasts and stickers are ignored.
3. `controllers/command_controller.js` handles shortcuts such as `$price` (`$help` lists them).
4. `controllers/message_controller.js` checks the daily limit, reads attachments and
   quoted messages, and asks the AI.
5. `services/ai/assistant.js` uses the primary model and falls back to the other provider
   when it fails. The AI acts through the functions in `services/ai/tools.js`.

Settings are in `config/config.js`. Times and daily limits use Beijing time.

## Models

The configuration names a provider and tier (`openai/sol`, `anthropic/sonnet`), not a model.
`services/ai/model_registry.js` checks weekly for a newer version of the tier. It switches
when the version has been out for 14 days and passes `services/ai/acceptance.js`: context,
setting a reminder, web search and reading a picture. If the current model is about to be
shut down it does not wait. Prices are not checked, and a renamed tier has to be changed
in `config/config.js`.

```
npm run models                             # current models
npm run models -- check                    # look for newer ones now
npm run models -- rollback openai/sol      # previous model; never use the current one again
```

## Development

On NixOS, enter the environment with `nix-shell` and run `npm ci`. Put the keys in `.env`:

```
OPENAI_API_KEY=...
ANTHROPIC_API_KEY=...
NODE_ENV=development
```

`npm test` runs the tests, without network access.

`npm run sim` talks to the bot from the terminal without connecting to WhatsApp. It uses the
same code as production from the router on, with its own database, `database/sim.sqlite`.
AI and price requests are real API calls.

```
npm run sim                                # interactive, :help lists simulator commands
npm run sim -- '$price BTC'                # send one message and exit
npm run sim -- --file photo.jpg 'What is this?'
npm run sim -- --group '@bot hello'
npm run sim -- --verbose
```

### Optional environment variables

- `DAILY_LIMIT_PER_USER`, `DAILY_LIMIT_TOTAL`: AI replies per day (default 30 and 300)
- `CHROMIUM_PATH`: browser for whatsapp-web.js (default `/usr/bin/chromium-browser`)
- `DATABASE_PATH`: SQLite file (default `./database/whatsapp_bot.sqlite`)
- `BACKUP_DIR`: daily database backups, 14 are kept (default `./backups`)
- `CRYPTO_PUSH_ENABLED`: `true`/`false`, scheduled price pushes to groups (default: only when `NODE_ENV=production`)
- `LOG_LEVEL`, and `LOG_CONSOLE=false` to stop console logging outside production

## Deployment

`scripts/deploy.sh` runs the tests and deploys the pushed `main` branch to production: it
backs up the database, updates the code, restarts the service and waits until WhatsApp is
connected. If that fails it rolls back to the previous version.

## License

MIT
