import { Hono } from 'hono';
import { health } from './routes/health';

export const app = new Hono().route('/health', health);

// Imported by the apps for Hono's typed client (`hc<AppType>`).
export type AppType = typeof app;
