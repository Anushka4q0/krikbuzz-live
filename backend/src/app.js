import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { isOriginAllowed } from './lib/cors.js';
import authRoutes from './routes/auth.js';
import matchesRoutes from './routes/matches.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin(origin, callback) {
        if (isOriginAllowed(origin, config.corsOrigins)) {
          return callback(null, true);
        }
        const err = new Error(`Origin ${origin} not allowed by CORS`);
        err.statusCode = 403;
        return callback(err);
      },
      credentials: true
    })
  );

  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchesRoutes);

  app.use((err, _req, res, _next) => {
    console.error('[API Error]', err);
    const status = err.statusCode || 500;
    res.status(status).json({
      error: status >= 500 && config.nodeEnv === 'production' ? 'Internal server error' : err.message || 'Internal server error'
    });
  });

  return app;
}
