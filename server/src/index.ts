import http from 'http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { loadEnv } from './config/env';
import { broadcastBall, createSocketServer } from './socket';
import {
  setBallBroadcaster,
  startBallSimulator,
  stopBallSimulator,
} from './services/simulator.service';

async function bootstrap(): Promise<void> {
  const env = loadEnv();

  await connectDatabase(env.mongodbUri);

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer);

  setBallBroadcaster(broadcastBall);

  httpServer.listen(env.port, () => {
    console.log(
      `Krikbuzz Live server running in ${env.nodeEnv} mode on http://localhost:${env.port}`
    );
    void startBallSimulator();
  });

  const shutdown = async (signal: string) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    await stopBallSimulator();
    setBallBroadcaster(null);
    io.close();
    httpServer.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to start server: ${message}`);
  process.exit(1);
});
