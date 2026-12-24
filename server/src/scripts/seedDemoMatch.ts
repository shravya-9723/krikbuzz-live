import dotenv from 'dotenv';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { seedDemoMatch } from '../services/match.service';

dotenv.config();

async function run(): Promise<void> {
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  await connectDatabase(mongodbUri);

  try {
    const match = await seedDemoMatch();
    console.log(
      `Demo match ready: matchId="${match.matchId}" (${match.teamA.name} vs ${match.teamB.name}, status=${match.status}, innings=${match.currentInnings})`
    );
  } finally {
    await disconnectDatabase();
  }
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Demo match seed failed: ${message}`);
  process.exit(1);
});
