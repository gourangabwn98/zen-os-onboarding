/**
 * Loads ./.env for local development. Values already set by the host always win, and nothing is loaded while tests run
 * (tests must never see real credentials). On Render there is no .env file, so this does nothing there.
 */
import { existsSync } from 'node:fs';
if (process.env.NODE_ENV !== 'test' && process.env.NO_DOTENV !== 'true' && existsSync('.env')) process.loadEnvFile('.env');
