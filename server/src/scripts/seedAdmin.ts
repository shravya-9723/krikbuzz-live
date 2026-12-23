import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { User } from '../models/User';
import { isStrongPassword } from '../validators/auth.validator';

dotenv.config();

const BCRYPT_SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable for admin seed: ${name}`);
  }
  return value;
}

async function seedAdmin(): Promise<void> {
  const mongodbUri = requireEnv('MONGODB_URI');
  const adminName = requireEnv('ADMIN_NAME');
  const adminEmail = requireEnv('ADMIN_EMAIL').toLowerCase();
  const adminPassword = requireEnv('ADMIN_PASSWORD');

  if (adminName.length < 2 || adminName.length > 80) {
    throw new Error('ADMIN_NAME must be between 2 and 80 characters.');
  }

  if (!EMAIL_REGEX.test(adminEmail)) {
    throw new Error('ADMIN_EMAIL must be a valid email address.');
  }

  if (!isStrongPassword(adminPassword)) {
    throw new Error(
      'ADMIN_PASSWORD must be 8-128 characters and include uppercase, lowercase, number, and special character.'
    );
  }

  await connectDatabase(mongodbUri);

  try {
    const existing = await User.findOne({ email: adminEmail });
    if (existing) {
      if (existing.role === 'admin') {
        console.log(`Admin account already exists for ${adminEmail}. Skipping seed.`);
        return;
      }

      throw new Error(
        `A non-admin account already exists for ${adminEmail}. Refusing to overwrite role automatically.`
      );
    }

    const passwordHash = await bcrypt.hash(adminPassword, BCRYPT_SALT_ROUNDS);

    const admin = await User.create({
      name: adminName,
      email: adminEmail,
      passwordHash,
      role: 'admin',
    });

    console.log(`Seeded admin account successfully: ${admin.email} (id: ${admin._id})`);
  } finally {
    await disconnectDatabase();
  }
}

seedAdmin().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Admin seed failed: ${message}`);
  process.exit(1);
});
