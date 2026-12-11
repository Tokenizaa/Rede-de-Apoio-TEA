import { createApp } from '../server/app.ts';

// Vercel routes /api/* requests through this Express function.
// Keep the existing Express route paths unchanged.
const app = createApp();

export default app;
