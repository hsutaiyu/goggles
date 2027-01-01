import express, { type Request, type Response } from 'express';
import { execFile } from 'child_process';
import { mkdir, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { config } from './config.js';
import { authMiddleware } from './auth.js';
import { processScreenshots } from './screenshot-processor.js';
import { generatePrompt, generateAskPrompt, type ScreenshotPaths } from './prompt-generator.js';
import { isBinaryAvailable, resolveAgent, runAgent } from './agent-runner.js';
import type { AnnotationSession } from './types.js';

const app = express();

app.use(express.json({ limit: '50mb' }));

const detectedAgent = resolveAgent(config.agent, config.agentCmd);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', version: config.version, agent: detectedAgent });
});

app.use('/api', authMiddleware);

app.post('/api/annotate', async (req: Request, res: Response) => {
  const payload = req.body as AnnotationSession;

  if (!payload.sessionId || !payload.pageUrl || !Array.isArray(payload.annotations)) {
    res.status(400).json({ error: 'Invalid payload' });
    return;
  }

  const sessionId = payload.sessionId;
  const mode = payload.mode === 'ask' ? 'ask' : 'project';
  // In ask mode there is no project: the agent runs in the goggles workspace
  // purely to answer questions about the screenshots, not to edit code.
  const workDir =
    mode === 'ask'
      ? config.workspace
      : payload.workDir
        ? resolve(payload.workDir)
        : resolve(process.cwd(), '..');

  console.log(`[Goggles] Received annotations for session ${sessionId} (mode: ${mode}, agent: ${detectedAgent}, workDir: ${workDir})`);

  try {
    const sessionDir = join(config.workspace, 'sessions', sessionId);
    await mkdir(sessionDir, { recursive: true });

    const { globalPath, overlayPath, zones } = await processScreenshots(
      sessionDir,
      payload.globalScreenshot,
      payload.annotatedOverlayScreenshot,
      payload.annotations,
      payload.viewport.width,
      payload.viewport.height
    );

    const paths: ScreenshotPaths = { global: globalPath, overlay: overlayPath, zones };

    const prompt = mode === 'ask' ? generateAskPrompt(payload, paths) : generatePrompt(payload, paths);
    const promptPath = join(sessionDir, 'prompt.md');
    await writeFile(promptPath, prompt, 'utf-8');

    console.log(`[Goggles] Saved session to ${sessionDir}`);

    const result = await runAgent({
      preset: config.agent,
      customCmd: config.agentCmd,
      mode,
      prompt,
      promptPath,
      sessionDir,
      workDir,
    });

    res.json({
      sessionId,
      agent: result.agent,
      status: result.exitCode === 0 ? 'done' : 'error',
      exitCode: result.exitCode,
      output: result.output,
      path: sessionDir,
      promptPath,
    });
  } catch (error) {
    console.error('[Goggles] Error processing annotation:', error);
    res.status(500).json({ error: 'Failed to process annotation', message: (error as Error).message });
  }
});

app.post('/api/pick-directory', (_req: Request, res: Response) => {
  if (process.platform === 'darwin') {
    const scriptLines = [
      'try',
      '  set chosenFolder to choose folder with prompt "Select the project directory for this annotation batch"',
      '  return POSIX path of chosenFolder',
      'on error',
      '  return "__CANCELLED__"',
      'end try',
    ];
    const args: string[] = [];
    for (const line of scriptLines) {
      args.push('-e', line);
    }

    execFile('osascript', args, (error, stdout) => {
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
    return;
  }

  if (process.platform === 'linux' && isBinaryAvailable('zenity')) {
    execFile(
      'zenity',
      ['--file-selection', '--directory', '--title=Select project directory'],
      (error, stdout) => {
        if (error) {
          res.json({ cancelled: true });
          return;
        }
        const trimmed = stdout.trim();
        res.json(trimmed ? { path: resolve(trimmed) } : { cancelled: true });
      }
    );
    return;
  }

  res.json({
    error: 'Native folder picker requires macOS or Linux with zenity. Type or paste the project path directly.',
  });
});

app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  console.error('Express error handler:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

const server = app.listen(config.port, config.host, () => {
  console.log(`Goggles server running at http://${config.host}:${config.port}`);
  console.log(`Agent: ${detectedAgent} (configured: ${config.agent})`);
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
