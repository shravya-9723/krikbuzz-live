import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { getClientUrl } from './config/env';
import healthRouter from './routes/health.routes';
import authRouter from './routes/auth.routes';
import testRouter from './routes/test.routes';
import matchRouter from './routes/match.routes';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';

export function createApp() {
  const app = express();

  // Security headers
  app.use(helmet());

  // Cross-origin configuration
  app.use(
    cors({
      origin: getClientUrl(),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // Body parsing with conservative size limit
  app.use(express.json({ limit: '100kb' }));

  // API routes
  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/test', testRouter);
  app.use('/api/matches', matchRouter);

  // 404 & centralized error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
