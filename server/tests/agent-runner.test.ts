import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  buildAgentInvocation,
  buildClaudeArgs,
  buildCodexArgs,
  buildCustomInvocation,
  buildKimiArgs,
  extractClaudeReply,
  extractKimiReply,
  resolveAgent,
  runAgent,
} from '../src/agent-runner.js';
import { tokensMatch } from '../src/auth.js';

describe('resolveAgent', () => {
  it('picks the first available CLI in auto mode', () => {
    assert.equal(resolveAgent('auto', '', (c) => c === 'codex'), 'codex');
    assert.equal(resolveAgent('auto', '', (c) => c === 'claude' || c === 'kimi'), 'claude');
    assert.equal(resolveAgent('auto', '', (c) => c === 'kimi'), 'kimi');
  });

  it('falls back to prompt-only when no CLI is installed', () => {
    assert.equal(resolveAgent('auto', '', () => false), 'prompt-only');
  });

  it('falls back to prompt-only when custom has no command configured', () => {
    assert.equal(resolveAgent('custom', ''), 'prompt-only');
    assert.equal(resolveAgent('custom', 'my-cli {prompt_file}'), 'custom');
  });
});

describe('buildKimiArgs', () => {
  it('uses -p prompt mode with stream-json and --add-dir for the session folder', () => {
    const args = buildKimiArgs('the prompt', '/abs/session-dir', '/abs/project');

    assert.deepEqual(args, ['-p', 'the prompt', '--output-format', 'stream-json', '--add-dir', '/abs/session-dir']);
  });

  it('omits --add-dir when the session dir is the working directory', () => {
    const args = buildKimiArgs('the prompt', '/abs/same', '/abs/same');

    assert.deepEqual(args, ['-p', 'the prompt', '--output-format', 'stream-json']);
  });

  it('never emits unsupported or forbidden print-mode flags', () => {
    const args = buildKimiArgs('the prompt', '/abs/session-dir', '/abs/project');

    for (const unsupported of ['--work-dir', '--image', '--print', '--yolo', '--auto']) {
      assert.ok(!args.includes(unsupported), `must not pass ${unsupported}`);
    }
  });
});

describe('buildClaudeArgs', () => {
  it('uses acceptEdits in project mode and plan in ask mode', () => {
    const projectArgs = buildClaudeArgs('fix header', '/abs/session', '/abs/project', 'project');
    assert.deepEqual(projectArgs, [
      '-p',
      'fix header',
      '--output-format',
      'json',
      '--no-session-persistence',
      '--permission-mode',
      'acceptEdits',
      '--add-dir',
      '/abs/session',
    ]);

    const askArgs = buildClaudeArgs('explain layout', '/abs/same', '/abs/same', 'ask');
    assert.deepEqual(askArgs, [
      '-p',
      'explain layout',
      '--output-format',
      'json',
      '--no-session-persistence',
      '--permission-mode',
      'plan',
    ]);
  });
});

describe('buildCodexArgs', () => {
  it('uses workspace-write in project mode and read-only in ask mode', () => {
    const projectArgs = buildCodexArgs('fix header', '/abs/session', '/abs/project', 'project');
    assert.deepEqual(projectArgs, [
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '--color',
      'never',
      '-C',
      '/abs/project',
      '-s',
      'workspace-write',
      '--add-dir',
      '/abs/session',
      'fix header',
    ]);

    const askArgs = buildCodexArgs('what is this?', '/abs/same', '/abs/same', 'ask');
    assert.deepEqual(askArgs, [
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '--color',
      'never',
      '-C',
      '/abs/same',
      '-s',
      'read-only',
      'what is this?',
    ]);
  });
});

describe('buildCustomInvocation', () => {
  it('interpolates template placeholders cleanly without shell splitting paths', () => {
    const inv = buildCustomInvocation('my-agent --file {prompt_file} --mode {mode} --dir "{work_dir}"', {
      promptFile: '/tmp/my session/prompt.md',
      sessionDir: '/tmp/my session',
      workDir: '/tmp/my project',
      mode: 'project',
    });

    assert.equal(inv.command, 'my-agent');
    assert.deepEqual(inv.args, [
      '--file',
      '/tmp/my session/prompt.md',
      '--mode',
      'project',
      '--dir',
      '/tmp/my project',
    ]);
  });
});

describe('reply extractors', () => {
  it('returns the last assistant message from kimi stream-json output', () => {
    const stdout = [
      '{"role":"assistant","content":"working on it"}',
      '{"role":"meta","type":"session.resume_hint","session_id":"s1"}',
      '{"role":"assistant","content":"all done"}',
      '',
    ].join('\n');

    assert.equal(extractKimiReply(stdout), 'all done');
  });

  it('handles kimi content arrays with text parts', () => {
    const stdout = '{"role":"assistant","content":[{"type":"text","text":"hello"},{"type":"text","text":" world"}]}';
    assert.equal(extractKimiReply(stdout), 'hello world');
  });

  it('extracts result from claude json output and falls back to plain text', () => {
    assert.equal(extractClaudeReply('{"type":"result","result":"Updated padding."}'), 'Updated padding.');
    assert.equal(extractClaudeReply('Plain text reply'), 'Plain text reply');
  });
});

describe('prompt-only and missing binary fallback', () => {
  it('returns saved prompt details immediately in prompt-only mode', async () => {
    assert.equal(
      buildAgentInvocation({
        preset: 'prompt-only',
        mode: 'project',
        prompt: '# Prompt',
        promptPath: '/tmp/s1/prompt.md',
        sessionDir: '/tmp/s1',
        workDir: '/tmp/proj',
      }),
      null
    );

    const res = await runAgent({
      preset: 'prompt-only',
      mode: 'ask',
      prompt: '# Ask prompt body',
      promptPath: '/tmp/s1/prompt.md',
      sessionDir: '/tmp/s1',
      workDir: '/tmp/proj',
    });

    assert.equal(res.agent, 'prompt-only');
    assert.equal(res.exitCode, 0);
    assert.ok(res.output.includes('/tmp/s1/prompt.md'));
    assert.ok(res.output.includes('# Ask prompt body'));
  });
});

describe('tokensMatch', () => {
  it('matches equal tokens and rejects mismatched lengths or values', () => {
    assert.equal(tokensMatch('secret-123', 'secret-123'), true);
    assert.equal(tokensMatch('secret-123', 'secret-124'), false);
    assert.equal(tokensMatch('short', 'much-longer-token'), false);
  });
});
