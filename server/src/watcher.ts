import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { appendFileSync } from 'fs';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { homedir } from 'os';
import { join, resolve } from 'path';
import { config } from './config.js';
import type { LatestSessionInfo } from './latest-session.js';

interface WatcherState {
  processedSessionIds: string[];
}

interface WatcherOptions {
  workDir: string;
  workspace: string;
  sessionId?: string;
  yolo: boolean;
  once: boolean;
  dryRun: boolean;
  pollIntervalMs: number;
  print: boolean;
  verbose: boolean;
  timeoutMs: number;
}

const DEFAULT_PROMPT =
  'New Goggles annotations are available. Use the get_latest_annotations MCP tool to retrieve the prompt and screenshots, then act on them according to the user\'s notes.';

// Strip ANSI escape sequences (colors, cursor movements, erase lines, etc.)
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*\x07)/g;

function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '');
}

// Kimi's --print mode emits Python-style repr event lines. Most are status
// noise; hide them unless --verbose is enabled. We track parenthesis depth
// (ignoring parens inside quoted strings) so multi-line events are skipped
// as a single block.
const NOISY_EVENT_PREFIXES = ['TurnBegin(', 'StepBegin(', 'StepEnd(', 'StatusUpdate(', 'ThinkPart('];
const NOISY_SINGLE_LINE_EVENTS = new Set(['MCPLoadingBegin()', 'MCPLoadingEnd()']);

function updateParenDepth(line: string, depth: number): number {
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let escaped = false;
  for (const char of line) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
    } else if (char === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
    } else if (!inSingleQuote && !inDoubleQuote) {
      if (char === '(') depth += 1;
      else if (char === ')') depth -= 1;
    }
  }
  return Math.max(0, depth);
}

function md5(value: string): string {
  return createHash('md5').update(value, 'utf8').digest('hex');
}

interface ContextEntry {
  role?: string;
  content?: Array<{ type: string; text?: string; think?: string }> | string;
}

async function extractFinalResponseFromContext(
  logContent: string,
  workDir: string,
): Promise<string | undefined> {
  const sessionMatch = logContent.match(/To resume this session: kimi -r ([a-f0-9-]+)/);
  if (!sessionMatch) return undefined;
  const sessionId = sessionMatch[1];

  const sessionDir = join(homedir(), '.kimi', 'sessions', md5(resolve(workDir)), sessionId);
  const contextPath = join(sessionDir, 'context.jsonl');

  try {
    const contextContent = await readFile(contextPath, 'utf-8');
    const lines = contextContent.trim().split('\n');
    let lastText: string | undefined;
    for (const line of lines) {
      const entry = JSON.parse(line) as ContextEntry;
      if (entry.role !== 'assistant' || !entry.content) continue;
      if (typeof entry.content === 'string') {
        lastText = entry.content;
        continue;
      }
      for (const part of entry.content) {
        if (part.type === 'text' && part.text) {
          lastText = part.text;
        }
      }
    }
    return lastText;
  } catch {
    return undefined;
  }
}

function findBlockEnd(content: string, startIdx: number): number {
  let parenDepth = 1;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let escaped = false;
  for (let i = startIdx; i < content.length; i++) {
    const char = content[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
    } else if (char === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
    } else if (!inSingleQuote && !inDoubleQuote) {
      if (char === '(') parenDepth += 1;
      else if (char === ')') {
        parenDepth -= 1;
        if (parenDepth === 0) return i + 1;
      }
    }
  }
  return content.length;
}

function parsePythonString(content: string, quoteIdx: number): { value: string; endIdx: number } | undefined {
  const quote = content[quoteIdx];
  if (quote !== "'" && quote !== '"') return undefined;

  let value = '';
  let escaped = false;
  for (let i = quoteIdx + 1; i < content.length; i++) {
    const char = content[i];
    if (escaped) {
      if (char === 'n') value += '\n';
      else if (char === 't') value += '\t';
      else if (char === 'r') value += '\r';
      else value += char;
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === quote) {
      return { value, endIdx: i };
    } else if (char === '\n' || char === '\r') {
      let j = i + 1;
      while (j < content.length && (content[j] === ' ' || content[j] === '\t')) {
        j++;
      }
      const prev = value[value.length - 1];
      const next = content[j];
      if (prev && next && /[a-zA-Z0-9]/.test(prev) && /[a-zA-Z0-9]/.test(next)) {
        value += ' ';
      }
      i = j - 1;
    } else {
      value += char;
    }
  }
  return undefined;
}

function extractLastTextPart(content: string): string | undefined {
  const marker = 'TextPart(';
  let idx = content.indexOf(marker);
  let lastText: string | undefined;

  while (idx !== -1) {
    const blockEnd = findBlockEnd(content, idx + marker.length);
    const block = content.slice(idx, blockEnd);

    if (/type=(['"])text\1/.test(block)) {
      const textMatch = block.match(/text=(['"])/);
      if (textMatch) {
        const textIdx = textMatch.index;
        if (textIdx !== undefined) {
          const parsed = parsePythonString(block, textIdx + 5);
          if (parsed) lastText = parsed.value;
        }
      }
    }

    idx = content.indexOf(marker, blockEnd);
  }

  return lastText;
}

function createOutputHandler(
  stream: 'stdout' | 'stderr',
  logger: Logger,
  fullLogPath: string,
  options: WatcherOptions,
) {
  let buffer = '';
  let parenDepth = 0;
  let skipping = false;

  function processLine(rawLine: string): void {
    const cleaned = stripAnsi(rawLine).trimEnd();
    if (!cleaned) return;

    // Always write the raw (but ANSI-stripped) line to the per-session log
    // so the full output is available for debugging without cluttering the
    // watcher console. Synchronous writes guarantee the file is flushed before
    // the watcher exits.
    try {
      appendFileSync(fullLogPath, `${cleaned}\n`);
    } catch {
      // ignore write failures
    }

    if (stream === 'stderr') {
      // Stderr is usually errors/exceptions; always surface it.
      logger.log(`[kimi stderr] ${cleaned}`);
      return;
    }

    if (!options.verbose) {
      // In normal mode the watcher console stays clean; details are in the
      // per-session log file.
      return;
    }

    // Verbose mode: mirror stdout to the console, filtering the noisiest
    // status events so the output stays somewhat readable.
    const trimmedStart = cleaned.trimStart();
    const indent = cleaned.length - trimmedStart.length;

    if (indent === 0 && parenDepth === 0) {
      const isEventStart = /^[A-Z][a-zA-Z0-9_]*\(/.test(trimmedStart);
      if (isEventStart) {
        skipping =
          NOISY_EVENT_PREFIXES.some((prefix) => trimmedStart.startsWith(prefix)) ||
          NOISY_SINGLE_LINE_EVENTS.has(trimmedStart);
      } else {
        skipping = false;
      }
    }

    parenDepth = updateParenDepth(cleaned, parenDepth);

    if (!skipping) {
      logger.log(`[kimi stdout] ${cleaned}`);
    }
  }

  function onData(chunk: Buffer): void {
    buffer += chunk.toString('utf-8');
    let newlineIndex: number;
    while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      processLine(line);
    }
  }

  function flush(): void {
    if (buffer.length > 0) {
      const line = buffer;
      buffer = '';
      processLine(line);
    }
  }

  return { onData, flush };
}

async function readLatestSessionInfo(workspace: string): Promise<LatestSessionInfo | undefined> {
  const latestPath = join(workspace, 'latest.json');
  try {
    const content = await readFile(latestPath, 'utf-8');
    const parsed = JSON.parse(content) as LatestSessionInfo | Record<string, never>;
    if (!parsed.sessionId) return undefined;
    return parsed as LatestSessionInfo;
  } catch {
    return undefined;
  }
}

async function loadState(workspace: string): Promise<WatcherState> {
  const statePath = join(workspace, 'watcher-state.json');
  try {
    const content = await readFile(statePath, 'utf-8');
    return JSON.parse(content) as WatcherState;
  } catch {
    return { processedSessionIds: [] };
  }
}

async function saveState(workspace: string, state: WatcherState): Promise<void> {
  const statePath = join(workspace, 'watcher-state.json');
  await writeFile(statePath, JSON.stringify(state, null, 2), 'utf-8');
}

class Logger {
  constructor(private logPath: string) {}

  log(message: string): void {
    const line = `[${new Date().toISOString()}] ${message}`;
    console.log(line);
    try {
      appendFileSync(this.logPath, `${line}\n`);
    } catch {
      // ignore write failures to avoid crashing the watcher
    }
  }

  error(message: string): void {
    this.log(`ERROR: ${message}`);
  }
}

function parseArgs(argv: string[]): WatcherOptions {
  const args = argv.slice(2);
  const options: WatcherOptions = {
    workDir: resolve(process.cwd(), '..'),
    workspace: config.workspace,
    yolo: true,
    once: false,
    dryRun: false,
    pollIntervalMs: 1000,
    print: true,
    verbose: false,
    timeoutMs: 300000,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case '--work-dir':
        options.workDir = resolve(args[++i] ?? options.workDir);
        break;
      case '--workspace':
        options.workspace = resolve(args[++i] ?? options.workspace);
        break;
      case '--session':
        options.sessionId = args[++i];
        break;
      case '--yolo':
        options.yolo = true;
        break;
      case '--no-yolo':
        options.yolo = false;
        break;
      case '--once':
        options.once = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--interval':
        options.pollIntervalMs = parseInt(args[++i] ?? '1000', 10);
        break;
      case '--interactive':
        options.print = false;
        break;
      case '--verbose':
        options.verbose = true;
        break;
      case '--timeout':
        options.timeoutMs = parseInt(args[++i] ?? '300000', 10);
        break;
      case '--help':
        printHelp();
        process.exit(0);
        break;
      default:
        // ignore unknown args
        break;
    }
  }

  return options;
}

function printHelp(): void {
  console.log(`Usage: tsx src/watcher.ts [options]

Options:
  --work-dir <path>     Project root used for Kimi session lookup (default: parent of cwd)
  --workspace <path>    Goggles workspace directory (default: GOGGLES_WORKSPACE or .atc)
  --session <uuid>      Resume a specific Kimi session; omit to start a fresh session per annotation batch
  --yolo                Auto-approve tool calls and edits (default: true)
  --no-yolo             Require manual approval for tool calls and edits
  --once                Process one batch and exit
  --dry-run             Detect new sessions but do not spawn Kimi
  --interval <ms>       Poll interval in milliseconds (default: 1000)
  --interactive         Spawn Kimi in interactive TUI mode (not recommended for background watcher)
  --verbose             Log all Kimi output without filtering noisy status events
  --timeout <ms>        Maximum time to wait for Kimi to finish (default: 300000)
  --help                Show this help message
`);
}

async function spawnKimi(
  kimiSessionId: string | undefined,
  gogglesSessionId: string,
  options: WatcherOptions,
  logger: Logger,
): Promise<number | null> {
  const args = ['--work-dir', resolve(options.workDir), '--prompt', DEFAULT_PROMPT];

  if (kimiSessionId) {
    args.push('--session', kimiSessionId);
  }

  if (options.yolo) {
    args.push('--yolo');
  }

  if (options.print) {
    args.push('--print');
  }

  logger.log(`Spawning: kimi ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`);
  logger.log(`Working directory for Kimi: ${resolve(options.workDir)}`);

  if (options.dryRun) {
    logger.log('Dry run: skipping spawn');
    return 0;
  }

  const fullLogPath = join(options.workspace, `kimi-${gogglesSessionId}.log`);
  logger.log(`Full Kimi output will be written to ${fullLogPath}`);

  return new Promise((resolve) => {
    const child = spawn('kimi', args, {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
      },
    });

    const stdoutHandler = createOutputHandler('stdout', logger, fullLogPath, options);
    const stderrHandler = createOutputHandler('stderr', logger, fullLogPath, options);

    child.stdout?.on('data', stdoutHandler.onData);
    child.stderr?.on('data', stderrHandler.onData);

    const timeout = setTimeout(() => {
      logger.error(`Kimi did not finish within ${options.timeoutMs}ms; killing process`);
      child.kill('SIGTERM');
      // Force kill if still alive after a grace period
      setTimeout(() => {
        if (!child.killed) {
          child.kill('SIGKILL');
        }
      }, 5000).unref?.();
    }, options.timeoutMs);

    child.on('error', (error) => {
      clearTimeout(timeout);
      logger.error(`Failed to spawn kimi: ${error.message}`);
      resolve(null);
    });

    child.on('close', async (code) => {
      clearTimeout(timeout);
      stdoutHandler.flush();
      stderrHandler.flush();
      logger.log(`Kimi process exited with code ${code ?? 'unknown'}`);

      if (code === 0) {
        try {
          const logContent = await readFile(fullLogPath, 'utf-8');
          const finalText =
            (await extractFinalResponseFromContext(logContent, options.workDir)) ??
            extractLastTextPart(logContent);
          if (finalText && finalText.trim()) {
            const responsePath = join(options.workspace, `response-${gogglesSessionId}.md`);
            await writeFile(responsePath, finalText.trim(), 'utf-8');
            logger.log(`Response written to ${responsePath}`);
          } else {
            logger.error(`Could not extract a final response for session ${gogglesSessionId}`);
          }
        } catch (error) {
          logger.error(`Failed to extract response for session ${gogglesSessionId}: ${(error as Error).message}`);
        }
      } else {
        logger.error(`Kimi exited with code ${code ?? 'unknown'} for session ${gogglesSessionId}; response not written`);
      }

      resolve(code);
    });
  });
}

async function runWatcher(options: WatcherOptions, logger: Logger): Promise<void> {
  await mkdir(options.workspace, { recursive: true });

  const state = await loadState(options.workspace);
  const processed = new Set(state.processedSessionIds);
  let isProcessing = false;

  logger.log(`Watcher started`);
  logger.log(`Work dir: ${resolve(options.workDir)}`);
  logger.log(`Workspace: ${options.workspace}`);
  logger.log(`YOLO mode: ${options.yolo}`);
  logger.log(`Print mode: ${options.print}`);
  logger.log(`Verbose logging: ${options.verbose}`);

  const check = async () => {
    if (isProcessing) return;

    const latest = await readLatestSessionInfo(options.workspace);
    if (!latest) return;

    if (processed.has(latest.sessionId)) return;

    isProcessing = true;
    logger.log(`New Goggles session detected: ${latest.sessionId}`);

    try {
      const sessionId = options.sessionId;
      if (sessionId) {
        logger.log(`Resuming Kimi session: ${sessionId}`);
      } else {
        logger.log('Starting a new Kimi session for this annotation batch');
      }

      const sessionOptions = latest.workDir
        ? { ...options, workDir: latest.workDir }
        : options;
      if (latest.workDir) {
        logger.log(`Using project directory: ${resolve(latest.workDir)}`);
      } else {
        logger.log('Using default project directory');
      }

      const exitCode = await spawnKimi(sessionId, latest.sessionId, sessionOptions, logger);

      if (exitCode === 0) {
        processed.add(latest.sessionId);
        state.processedSessionIds = Array.from(processed);
        await saveState(options.workspace, state);
        logger.log(`Marked Goggles session as processed: ${latest.sessionId}`);
      } else {
        logger.error(`Kimi exited with code ${exitCode ?? 'null'}; will retry`);
      }
    } catch (error) {
      logger.error(`Error during processing: ${(error as Error).message}`);
    } finally {
      isProcessing = false;
    }
  };

  await check();

  if (options.once) {
    logger.log('Once mode: exiting after initial check');
    return;
  }

  const interval = setInterval(check, options.pollIntervalMs);

  process.on('SIGINT', () => {
    logger.log('Shutting down watcher...');
    clearInterval(interval);
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    logger.log('Shutting down watcher...');
    clearInterval(interval);
    process.exit(0);
  });
}

const options = parseArgs(process.argv);
const logPath = join(options.workspace, 'watcher.log');
const logger = new Logger(logPath);
runWatcher(options, logger).catch((error) => {
  logger.error(`Fatal error: ${(error as Error).message}`);
  process.exit(1);
});
