import express, { type Request, type Response } from 'express';
import { exec } from 'child_process';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { config } from './config.js';
import { authMiddleware } from './auth.js';
import { processScreenshots } from './screenshot-processor.js';
import { generatePrompt, type ScreenshotPaths } from './prompt-generator.js';
import * as sessionStore from './store.js';
import type { AnnotationSession } from './types.js';
import { readLatestSession, writeLatestSession, deleteSessionFolder, clearLatestSession } from './latest-session.js';

const app = express();

app.use(express.json({ limit: '50mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', version: config.version });
});

app.use('/api', authMiddleware);

app.post('/api/annotate', async (req: Request, res: Response) => {
  try {
    const payload = req.body as AnnotationSession;

    if (!payload.sessionId || !payload.pageUrl || !Array.isArray(payload.annotations)) {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }

    const sessionId = payload.sessionId;
    console.log(`[Goggles] Received annotations for session ${sessionId}${payload.workDir ? ` (workDir: ${payload.workDir})` : ''}`);

    const sessionDir = join(config.workspace, 'sessions', sessionId);
    await mkdir(sessionDir, { recursive: true });

    const imageWidth = payload.viewport.width;
    const imageHeight = payload.viewport.height;

    const { globalPath, overlayPath, zones } = await processScreenshots(
      sessionDir,
      payload.globalScreenshot,
      payload.annotatedOverlayScreenshot,
      payload.annotations,
      imageWidth,
      imageHeight
    );

    const paths: ScreenshotPaths = {
      global: globalPath,
      overlay: overlayPath,
      zones,
    };

    const prompt = generatePrompt(payload, paths);
    const promptPath = join(sessionDir, 'prompt.md');
    await writeFile(promptPath, prompt, 'utf-8');

    const storedSession = {
      session: payload,
      promptPath,
      globalScreenshotPath: globalPath,
      annotatedOverlayScreenshotPath: overlayPath,
      zoneScreenshotPaths: Object.fromEntries(zones.map((z) => [z.annotationId, z.path])),
      consumed: false,
    };
    sessionStore.saveSession(sessionId, storedSession);

    await writeLatestSession({
      sessionId,
      promptPath,
      globalScreenshotPath: globalPath,
      annotatedOverlayScreenshotPath: overlayPath,
      zoneScreenshotPaths: storedSession.zoneScreenshotPaths,
      workDir: payload.workDir,
      timestamp: payload.timestamp,
    });

    res.json({ sessionId, status: 'received', path: sessionDir });
  } catch (error) {
    console.error('Error processing annotation:', error);
    res.status(500).json({ error: 'Failed to process annotation' });
  }
});

app.post('/api/pick-directory', async (_req: Request, res: Response) => {
  const scriptLines = [
    'try',
    '  set chosenFolder to choose folder with prompt "Select the project directory for this annotation batch"',
    '  return POSIX path of chosenFolder',
    'on error',
    '  return "__CANCELLED__"',
    'end try',
  ];
  const args = scriptLines.map((line) => `-e ${JSON.stringify(line)}`).join(' ');

  exec(`osascript ${args}`, (error, stdout) => {
    if (error) {
      console.error('Folder picker failed:', error);
      res.status(500).json({ error: 'Failed to open folder picker' });
      return;
    }

    const trimmed = stdout.trim();
    if (trimmed === '__CANCELLED__') {
      res.json({ cancelled: true });
      return;
    }

    res.json({ path: resolve(trimmed) });
  });
});

app.post('/api/clear', async (_req: Request, res: Response) => {
  try {
    const latest = await readLatestSession();
    if (latest?.sessionId) {
      await deleteSessionFolder(latest.sessionId);
    }
    await clearLatestSession();
    res.json({ success: true });
  } catch (error) {
    console.error('Error clearing session:', error);
    res.status(500).json({ success: false, error: 'Failed to clear session files' });
  }
});

app.get('/api/response/:sessionId', async (req: Request, res: Response) => {
  try {
    const { sessionId } = req.params;
    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    const responsePath = join(config.workspace, `response-${sessionId}.md`);
    const content = await readFile(responsePath, 'utf-8');
    res.json({ sessionId, ready: true, content });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      res.json({ ready: false });
      return;
    }
    console.error('Error reading response:', error);
    res.status(500).json({ error: 'Failed to read response' });
  }
});

// HTTP MCP server is disabled in favor of stdio MCP. See mcp-stdio.ts.

app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  console.error('Express error handler:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

const server = app.listen(config.port, config.host, () => {
  console.log(`Goggles server running at http://${config.host}:${config.port}`);
  console.log(`Workspace: ${config.workspace}`);
  console.log(`Auth token: ${config.authToken}`);
});

process.on('SIGINT', () => {
  console.log('\n[Goggles] Shutting down server...');
  server.close(() => {
    process.exit(0);
  });
});

export { server };
