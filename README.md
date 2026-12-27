# WhatsApp AI Chatbot

A WhatsApp chatbot built with whatsapp-web.js that supports multiple AI engines, cryptocurrency price tracking, and reminder functionality.

## Features

- Multiple AI engine support (OpenAI, Anthropic, Gemini, DeepSeek)
- User-specific AI engine and model preferences
- Cryptocurrency price tracking and automatic updates
- Natural language reminder system
- Message history for context-aware conversations
- External search capabilities for up-to-date information

## Project Architecture

The project follows a modular architecture:

### Core Components

- **app.js**: Main application entry point
- **config/**: Configuration files
- **database/**: Database models and migrations
- **services/**: AI, crypto, reminder, and search services
- **controllers/**: Command and message processing
- **utils/**: Helper utilities

### Data Flow

1. Incoming messages are processed in `message_controller.js`
2. Commands are identified and routed in `command_controller.js`
3. AI responses are generated via the appropriate engine in `ai_service.js`
4. Reminders are scheduled and managed in `reminder_service.js`
5. Cryptocurrency updates are handled by `price_service.js`

### Database Structure

The application uses SQLite3 with three main tables:
- **messages**: Stores all chat messages
- **user_preferences**: Stores user AI engine and model preferences
- **reminders**: Stores scheduled reminders

## Commands

- `$help`: Display help information
- `$list`: Show available AI engines
- `$use [AI Engine]`: Switch AI engine
- `$model [AI Model]`: Switch AI model
- `$clear`: Clear conversation history
- `$price`: Show cryptocurrency prices
- `$reminder [text]`: Set a reminder
- `$listrem`: List active reminders
- `$rmrem [ID]`: Remove a specific reminder

## Setup

1. Install dependencies: `npm install`
2. Set up environment variables:
   ```
   OPENAI_API_KEY=your_openai_key
   ANTHROPIC_API_KEY=your_anthropic_key
   GEMINI_API_KEY=your_gemini_key
   DEEPSEEK_API_KEY=your_deepseek_key
   GOOGLE_API_KEY=your_google_search_key
   GOOGLE_SEARCH_ENGINE_ID=your_search_engine_id
   ```
3. Start the application: `npm start`

## Development

On NixOS, enter the environment with `nix-shell` and run `npm ci`.

### Simulator

`npm run sim` talks to the bot from the terminal without connecting to WhatsApp.
Messages go through the same routing, commands, AI services and reminders as in
production. It uses its own database, `database/sim.sqlite`. AI and price
requests are real API calls.

```
npm run sim                              # interactive, :help lists simulator commands
npm run sim -- '$price BTC'              # send one message and exit
npm run sim -- --group '@bot hello'      # send it in a simulated group
npm run sim -- --verbose                 # also print debug logs
```

### Deployment

`scripts/deploy.sh` deploys the pushed `main` branch to production: it backs up
the database, updates the code, restarts the service and waits until WhatsApp is
connected. If that fails it rolls back to the previous version.

### Optional environment variables

- `CHROMIUM_PATH`: browser for whatsapp-web.js (default `/usr/bin/chromium-browser`)
- `DATABASE_PATH`: SQLite file (default `./database/whatsapp_bot.sqlite`)
- `CRYPTO_PUSH_ENABLED`: `true`/`false`, scheduled price pushes to groups (default: only when `NODE_ENV=production`)
- `LOG_CONSOLE`: `false` stops console logging outside production

### Extending

The project framework is designed for extensibility:
- Add new AI engines by creating a new service in `services/ai/`
- Add new commands by extending the command controller
- Add new features by creating new service modules

## License

MIT