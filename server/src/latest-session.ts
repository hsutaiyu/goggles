import { readFile, writeFile, rm } from 'fs/promises';
import { join } from 'path';
import { config } from './config.js';

export interface LatestSessionInfo {
  sessionId: string;
  promptPath: string;
  globalScreenshotPath?: string;
  annotatedOverlayScreenshotPath?: string;
  zoneScreenshotPaths: Record<string, string>;
  workDir?: string;
  timestamp: string;
}

const latestPath = join(config.workspace, 'latest.json');

export async function writeLatestSession(info: LatestSessionInfo): Promise<void> {
  await writeFile(latestPath, JSON.stringify(info, null, 2), 'utf-8');
}

export async function readLatestSession(): Promise<LatestSessionInfo | undefined> {
  try {
    const content = await readFile(latestPath, 'utf-8');
    return JSON.parse(content) as LatestSessionInfo;
  } catch {
    return undefined;
  }
}

export async function clearLatestSession(): Promise<void> {
  await writeFile(latestPath, JSON.stringify({}), 'utf-8');
}

export async function deleteSessionFolder(sessionId: string): Promise<void> {
  const sessionDir = join(config.workspace, 'sessions', sessionId);
  await rm(sessionDir, { recursive: true, force: true });
}
