import { Hono } from 'hono';
import { health } from './routes/health';
import { stores } from './routes/stores';

export const app = new Hono();

app.route('/health', health).route('/stores', stores);

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = typeof app;
