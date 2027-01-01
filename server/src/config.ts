import 'dotenv/config';
import { randomBytes } from 'crypto';
import { resolve } from 'path';

export type AgentPreset = 'auto' | 'claude' | 'codex' | 'kimi' | 'custom' | 'prompt-only';

export interface GogglesConfig {
  port: number;
  host: string;
  workspace: string;
  authToken: string;
  agent: AgentPreset;
  agentCmd: string;
  version: string;
}

const VALID_AGENTS = new Set<AgentPreset>(['auto', 'claude', 'codex', 'kimi', 'custom', 'prompt-only']);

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

function getEnvAgent(fallback: AgentPreset): AgentPreset {
  const raw = (process.env.GOGGLES_AGENT ?? fallback).trim().toLowerCase() as AgentPreset;
  return VALID_AGENTS.has(raw) ? raw : fallback;
}

export const config: GogglesConfig = {
  port: getEnvInt('GOGGLES_PORT', 8766),
  host: '127.0.0.1',
  workspace: resolve(getEnvString('GOGGLES_WORKSPACE', '.atc')),
  authToken: getEnvString('GOGGLES_AUTH_TOKEN', randomBytes(32).toString('hex')),
  agent: getEnvAgent('auto'),
  agentCmd: getEnvString('GOGGLES_AGENT_CMD', '').trim(),
  version: '1.6.0',
};
