// Argument construction for invoking the Kimi Code CLI.
// - The CLI has no --work-dir or --image flags: the workspace is the child
//   process cwd (set where the process is spawned), and --add-dir grants the
//   agent read access to the session folder with screenshots and prompt.md.
// - Print mode (-p) cannot be combined with --yolo/--auto (the CLI rejects
//   them), but it runs tool calls without interactive approval on its own.
// - stream-json output lets the server extract the final assistant reply
//   instead of the noisy human-readable bullet stream.
export function buildKimiArgs(prompt: string, sessionDir: string, workDir: string): string[] {
  const args = ['-p', prompt, '--output-format', 'stream-json'];
  if (sessionDir !== workDir) {
    args.push('--add-dir', sessionDir);
  }
  return args;
}

// Pull the final assistant reply out of kimi's --output-format stream-json
// stdout. Falls back to the empty string if nothing parses.
export function extractFinalReply(stdout: string): string {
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
      // not a JSON line — ignore
    }
  }
  return replies.at(-1)?.trim() ?? '';
}
