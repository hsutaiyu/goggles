#!/usr/bin/env node
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
if (!process.env.GOGGLES_WORKSPACE) {
  process.env.GOGGLES_WORKSPACE = resolve(__dirname, '..', '.atc');
}

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { readFile } from 'fs/promises';
import { pathToFileURL } from 'url';
import { config } from './config.js';
import { readLatestSession, clearLatestSession } from './latest-session.js';

const mcpServer = new McpServer(
  { name: 'goggles', version: config.version },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
    instructions:
      'Goggles provides visual webpage annotations. Use get_latest_annotations to retrieve the most recent feedback session.',
  }
);

mcpServer.registerTool(
  'get_latest_annotations',
  {
    title: 'Get Latest Annotations',
    description: 'Returns the most recent Goggles annotation session, including the prompt and screenshot file URIs. The session files remain available until the next annotation arrives.',
  },
  async () => {
    const info = await readLatestSession();
    if (!info?.sessionId) {
      return {
        content: [{ type: 'text', text: 'No annotation sessions available.' }],
      };
    }

    const prompt = await readFile(info.promptPath, 'utf-8');
    const resources: string[] = [];
    if (info.globalScreenshotPath) resources.push(pathToFileURL(info.globalScreenshotPath).href);
    if (info.annotatedOverlayScreenshotPath) resources.push(pathToFileURL(info.annotatedOverlayScreenshotPath).href);
    for (const path of Object.values(info.zoneScreenshotPaths)) {
      resources.push(pathToFileURL(path).href);
    }

    const responseText = [
      '# Goggles Annotation Session',
      '',
      `Session ID: ${info.sessionId}`,
      '',
      '## Prompt',
      '',
      prompt,
      '',
      '## Screenshots',
      '',
      ...resources.map((uri) => `- ${uri}`),
    ].join('\n');

    await clearLatestSession();

    return {
      content: [{ type: 'text', text: responseText }],
    };
  }
);

mcpServer.registerTool(
  'list_annotation_sessions',
  {
    title: 'List Annotation Sessions',
    description: 'Lists all available Goggles annotation sessions.',
  },
  async () => {
    const info = await readLatestSession();
    return {
      content: [{ type: 'text', text: JSON.stringify(info ?? {}, null, 2) }],
    };
  }
);

mcpServer.registerResource(
  'screenshot',
  'file:///goggles/{path}',
  { mimeType: 'image/png' },
  async (uri: URL) => {
    const filePath = decodeURIComponent(uri.pathname);
    const data = await readFile(filePath);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: 'image/png',
          blob: data.toString('base64'),
        },
      ],
    };
  }
);

const transport = new StdioServerTransport();
void mcpServer.connect(transport);
