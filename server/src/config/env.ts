import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_PORT = 5000;
const DEFAULT_CLIENT_URL = 'http://localhost:5173';
const DEFAULT_JWT_EXPIRES_IN = '7d';

export interface EnvConfig {
  port: number;
  nodeEnv: string;
  mongodbUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  clientUrl: string;
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parsePort(rawPort: string | undefined): number {
  if (!rawPort) return DEFAULT_PORT;
  const parsed = Number.parseInt(rawPort, 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT environment variable: ${rawPort}`);
  }
  return parsed;
}

export function loadEnv(): EnvConfig {
  const jwtSecret = getRequiredEnv('JWT_SECRET');
  if (jwtSecret.length < 32) {
    console.warn(
      'Warning: JWT_SECRET is shorter than 32 characters. Use a stronger secret in production.'
    );
  }

  return {
    port: parsePort(process.env.PORT),
    nodeEnv: process.env.NODE_ENV?.trim() || 'development',
    mongodbUri: getRequiredEnv('MONGODB_URI'),
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || DEFAULT_JWT_EXPIRES_IN,
    clientUrl: process.env.CLIENT_URL?.trim() || DEFAULT_CLIENT_URL,
  };
}

export function getJwtConfig(): { secret: string; expiresIn: string } {
  const secret = getRequiredEnv('JWT_SECRET');
  return {
    secret,
    expiresIn: process.env.JWT_EXPIRES_IN?.trim() || DEFAULT_JWT_EXPIRES_IN,
  };
}

export function getClientUrl(): string {
  return process.env.CLIENT_URL?.trim() || DEFAULT_CLIENT_URL;
}
