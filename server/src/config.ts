import 'dotenv/config';
import { randomBytes } from 'crypto';
import { resolve } from 'path';

export interface GogglesConfig {
  port: number;
  host: string;
  workspace: string;
  authToken: string;
  version: string;
}

function getEnvInt(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed)) return fallback;
  return parsed;
}

function getEnvString(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config: GogglesConfig = {
  port: getEnvInt('GOGGLES_PORT', 8765),
  host: '127.0.0.1',
  workspace: resolve(getEnvString('GOGGLES_WORKSPACE', '.atc')),
  authToken: getEnvString('GOGGLES_AUTH_TOKEN', randomBytes(32).toString('hex')),
  version: '1.5.0',
};
