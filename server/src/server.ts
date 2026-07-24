import express, { type Request, type Response } from 'express';
import { execFile } from 'child_process';
import { mkdir, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { config } from './config.js';
import { authMiddleware } from './auth.js';
import { processScreenshots } from './screenshot-processor.js';
import { generatePrompt, generateAskPrompt, type ScreenshotPaths } from './prompt-generator.js';
import type { AnnotationSession } from './types.js';

const app = express();

app.use(express.json({ limit: '50mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', version: config.version });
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

  console.log(`[Goggles] Received annotations for session ${sessionId} (mode: ${mode}, workDir: ${workDir})`);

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

    const kimiArgs = buildKimiArgs(workDir, prompt, paths);
    console.log(`[Goggles] Spawning kimi ${kimiArgs.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`);

    const { stdout, stderr, exitCode } = await runKimi(kimiArgs);

    const output = stdout || stderr || '(no output)';

    res.json({
      sessionId,
      status: exitCode === 0 ? 'done' : 'error',
      exitCode,
      output,
      path: sessionDir,
    });
  } catch (error) {
    console.error('[Goggles] Error processing annotation:', error);
    res.status(500).json({ error: 'Failed to process annotation', message: (error as Error).message });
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
});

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

function buildKimiArgs(workDir: string, prompt: string, paths: ScreenshotPaths): string[] {
  const imagePaths = [
    paths.global,
    paths.overlay,
    ...paths.zones.map((z) => z.path),
  ].filter((p): p is string => typeof p === 'string');

  // Pass the prompt via a single --prompt argument. Kimi CLI supports image
  // paths as positional arguments or as file attachments; here we include the
  // screenshot paths after the prompt so the CLI can read them as context.
  const args = ['--work-dir', workDir, '--prompt', prompt];

  for (const imagePath of imagePaths) {
    args.push('--image', imagePath);
  }

  args.push('--yolo');
  args.push('--print');

  return args;
}

interface KimiResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

async function runKimi(args: string[]): Promise<KimiResult> {
  return new Promise((resolve, reject) => {
    const child = execFile('kimi', args, {
      maxBuffer: 1024 * 1024 * 50, // 50MB
      env: {
        ...process.env,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
    });

    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf-8');
    });

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (error) => {
      reject(error);
    });

    child.on('close', (exitCode) => {
      resolve({ stdout, stderr, exitCode: exitCode ?? -1 });
    });
  });
}

export { server };
