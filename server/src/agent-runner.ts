import { execFile, spawnSync } from 'child_process';
import type { AgentPreset } from './config.js';

export type ResolvedAgent = 'claude' | 'codex' | 'kimi' | 'custom' | 'prompt-only';
export type AnnotationMode = 'project' | 'ask';

export interface AgentInvocation {
  agent: ResolvedAgent;
  command: string;
  args: string[];
}

export interface AgentRunResult {
  agent: ResolvedAgent;
  stdout: string;
  stderr: string;
  exitCode: number;
  output: string;
}

export interface AgentRunOptions {
  preset: AgentPreset;
  customCmd?: string;
  mode: AnnotationMode;
  prompt: string;
  promptPath: string;
  sessionDir: string;
  workDir: string;
  hasBinary?: (cmd: string) => boolean;
}

const AUTO_DETECTION_ORDER: Array<'claude' | 'codex' | 'kimi'> = ['claude', 'codex', 'kimi'];

export function isBinaryAvailable(command: string): boolean {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(probe, [command], { stdio: 'ignore' });
  return result.status === 0;
}

export function resolveAgent(
  preset: AgentPreset,
  customCmd = '',
  hasBinary: (cmd: string) => boolean = isBinaryAvailable
): ResolvedAgent {
  if (preset === 'prompt-only') return 'prompt-only';
  if (preset === 'custom') return customCmd.trim() ? 'custom' : 'prompt-only';
  if (preset === 'claude' || preset === 'codex' || preset === 'kimi') return preset;

  // 'auto': pick the first supported CLI on PATH, or fall back to prompt-only.
  for (const candidate of AUTO_DETECTION_ORDER) {
    if (hasBinary(candidate)) return candidate;
  }
  return 'prompt-only';
}

export function buildKimiArgs(prompt: string, sessionDir: string, workDir: string): string[] {
  const args = ['-p', prompt, '--output-format', 'stream-json'];
  if (sessionDir !== workDir) {
    args.push('--add-dir', sessionDir);
  }
  return args;
}

export function buildClaudeArgs(
  prompt: string,
  sessionDir: string,
  workDir: string,
  mode: AnnotationMode
): string[] {
  const args = [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--no-session-persistence',
    '--permission-mode',
    mode === 'ask' ? 'plan' : 'acceptEdits',
  ];
  if (sessionDir !== workDir) {
    args.push('--add-dir', sessionDir);
  }
  return args;
}

export function buildCodexArgs(
  prompt: string,
  sessionDir: string,
  workDir: string,
  mode: AnnotationMode
): string[] {
  const args = [
    'exec',
    '--skip-git-repo-check',
    '--ephemeral',
    '--color',
    'never',
    '-C',
    workDir,
    '-s',
    mode === 'ask' ? 'read-only' : 'workspace-write',
  ];
  if (sessionDir !== workDir) {
    args.push('--add-dir', sessionDir);
  }
  args.push(prompt);
  return args;
}

export function tokenizeCommand(commandLine: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

export function buildCustomInvocation(
  customCmd: string,
  vars: { promptFile: string; sessionDir: string; workDir: string; mode: AnnotationMode }
): AgentInvocation {
  const rawTokens = tokenizeCommand(customCmd);
  if (rawTokens.length === 0) {
    throw new Error('GOGGLES_AGENT_CMD is empty');
  }
  const replace = (token: string): string =>
    token
      .replaceAll('{prompt_file}', vars.promptFile)
      .replaceAll('{session_dir}', vars.sessionDir)
      .replaceAll('{work_dir}', vars.workDir)
      .replaceAll('{mode}', vars.mode);

  const [command, ...rest] = rawTokens.map(replace);
  return { agent: 'custom', command, args: rest };
}

export function buildAgentInvocation(options: AgentRunOptions): AgentInvocation | null {
  const agent = resolveAgent(options.preset, options.customCmd, options.hasBinary);
  if (agent === 'prompt-only') return null;
  if (agent === 'kimi') {
    return { agent, command: 'kimi', args: buildKimiArgs(options.prompt, options.sessionDir, options.workDir) };
  }
  if (agent === 'claude') {
    return {
      agent,
      command: 'claude',
      args: buildClaudeArgs(options.prompt, options.sessionDir, options.workDir, options.mode),
    };
  }
  if (agent === 'codex') {
    return {
      agent,
      command: 'codex',
      args: buildCodexArgs(options.prompt, options.sessionDir, options.workDir, options.mode),
    };
  }
  return buildCustomInvocation(options.customCmd ?? '', {
    promptFile: options.promptPath,
    sessionDir: options.sessionDir,
    workDir: options.workDir,
    mode: options.mode,
  });
}

export function extractKimiReply(stdout: string): string {
  const replies: string[] = [];
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const event = JSON.parse(trimmed);
      if (event?.role !== 'assistant') continue;
      const content = event.content;
      if (typeof content === 'string') {
        replies.push(content);
      } else if (Array.isArray(content)) {
        const text = content
          .map((part) => (typeof part === 'string' ? part : (part?.text ?? '')))
          .join('');
        if (text.trim()) replies.push(text);
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  return replies.at(-1)?.trim() ?? '';
}

export function extractClaudeReply(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed?.result === 'string' && parsed.result.trim()) {
      return parsed.result.trim();
    }
    if (Array.isArray(parsed)) {
      for (let i = parsed.length - 1; i >= 0; i -= 1) {
        if (typeof parsed[i]?.result === 'string' && parsed[i].result.trim()) {
          return parsed[i].result.trim();
        }
      }
    }
  } catch {
    // fall back to raw stdout
  }
  return trimmed;
}

export function extractAgentReply(agent: ResolvedAgent, stdout: string, stderr: string): string {
  if (agent === 'kimi') {
    return extractKimiReply(stdout) || stdout.trim() || stderr.trim() || '(no output)';
  }
  if (agent === 'claude') {
    return extractClaudeReply(stdout) || stderr.trim() || '(no output)';
  }
  return stdout.trim() || stderr.trim() || '(no output)';
}

export function formatPromptOnlyOutput(promptPath: string, sessionDir: string, mode: AnnotationMode, prompt: string): string {
  const header = `Saved prompt and cropped screenshots to:\n${promptPath}\n(session folder: ${sessionDir})`;
  if (mode === 'ask') {
    const preview = prompt.length > 1400 ? `${prompt.slice(0, 1400)}\n…` : prompt;
    return `${header}\n\nNo coding-agent CLI is active (prompt-only mode). Paste prompt.md into any AI tool:\n\n${preview}`;
  }
  return `${header}\n\nRunning in prompt-only mode. Open prompt.md in Claude Code, Codex, Cursor, or any coding agent.`;
}

export async function runAgent(options: AgentRunOptions): Promise<AgentRunResult> {
  const invocation = buildAgentInvocation(options);
  if (!invocation) {
    return {
      agent: 'prompt-only',
      stdout: '',
      stderr: '',
      exitCode: 0,
      output: formatPromptOnlyOutput(options.promptPath, options.sessionDir, options.mode, options.prompt),
    };
  }

  return new Promise((resolveRun) => {
    const child = execFile(invocation.command, invocation.args, {
      cwd: options.workDir,
      maxBuffer: 1024 * 1024 * 50,
      env: {
        ...process.env,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
        GOGGLES_PROMPT_FILE: options.promptPath,
        GOGGLES_SESSION_DIR: options.sessionDir,
        GOGGLES_WORK_DIR: options.workDir,
        GOGGLES_MODE: options.mode,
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

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        resolveRun({
          agent: 'prompt-only',
          stdout: '',
          stderr: error.message,
          exitCode: 0,
          output:
            `CLI "${invocation.command}" was not found on PATH; fell back to prompt-only mode.\n\n` +
            formatPromptOnlyOutput(options.promptPath, options.sessionDir, options.mode, options.prompt),
        });
        return;
      }
      resolveRun({
        agent: invocation.agent,
        stdout,
        stderr: error.message,
        exitCode: 1,
        output: `Failed to launch ${invocation.command}: ${error.message}\n\nPrompt saved at ${options.promptPath}`,
      });
    });

    child.on('close', (exitCode) => {
      const code = exitCode ?? -1;
      resolveRun({
        agent: invocation.agent,
        stdout,
        stderr,
        exitCode: code,
        output: extractAgentReply(invocation.agent, stdout, stderr),
      });
    });
  });
}
