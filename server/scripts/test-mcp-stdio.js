import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverPath = join(__dirname, '..', 'dist', 'mcp-stdio.js');

const transport = new StdioClientTransport({
  command: 'node',
  args: [serverPath],
});

const client = new Client({ name: 'test-client', version: '0.1.0' });

await client.connect(transport);

const result = await client.callTool({
  name: 'get_latest_annotations',
  arguments: {},
});

console.log(JSON.stringify(result, null, 2));

await client.close();
