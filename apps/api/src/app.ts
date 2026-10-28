import { Hono } from 'hono';
import { health } from './routes/health';
import { scans } from './routes/scans';

export const app = new Hono();

app.route('/health', health).route('/scans', scans);

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = typeof app;
