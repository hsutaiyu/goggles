import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildKimiArgs, extractFinalReply } from '../src/kimi-args.js';

describe('buildKimiArgs', () => {
  it('uses -p prompt mode with stream-json and --add-dir for the session folder', () => {
    const args = buildKimiArgs('the prompt', '/abs/session-dir', '/abs/project');

    assert.deepEqual(args, ['-p', 'the prompt', '--output-format', 'stream-json', '--add-dir', '/abs/session-dir']);
  });

  it('omits --add-dir when the session dir is the working directory', () => {
    const args = buildKimiArgs('the prompt', '/abs/same', '/abs/same');

    assert.deepEqual(args, ['-p', 'the prompt', '--output-format', 'stream-json']);
  });

  it('never emits flags the installed CLI does not support or forbids in print mode', () => {
    const args = buildKimiArgs('the prompt', '/abs/session-dir', '/abs/project');

    for (const unsupported of ['--work-dir', '--image', '--print', '--yolo', '--auto']) {
      assert.ok(!args.includes(unsupported), `must not pass ${unsupported}`);
    }
  });
});

describe('extractFinalReply', () => {
  it('returns the last assistant message from stream-json output', () => {
    const stdout = [
      '{"role":"assistant","content":"working on it"}',
      '{"role":"meta","type":"session.resume_hint","session_id":"s1"}',
      '{"role":"assistant","content":"all done"}',
      '',
    ].join('\n');

    assert.equal(extractFinalReply(stdout), 'all done');
  });

  it('handles content arrays with text parts', () => {
    const stdout = '{"role":"assistant","content":[{"type":"text","text":"hello"},{"type":"text","text":" world"}]}';

    assert.equal(extractFinalReply(stdout), 'hello world');
  });

  it('returns empty string when nothing parses', () => {
    assert.equal(extractFinalReply('not json\n• bullets'), '');
  });
});
