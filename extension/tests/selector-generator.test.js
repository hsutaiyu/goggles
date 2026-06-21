import { describe, it, before } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const scriptPath = join(__dirname, '..', 'lib', 'selector-generator.js');
const scriptSource = readFileSync(scriptPath, 'utf-8');

describe('selector-generator', () => {
  let generateSelector;
  let generateXPath;

  before(() => {
    const dom = new JSDOM('<!DOCTYPE html><html><body><button id="btn" class="primary">Click</button></body></html>', {
      runScripts: 'outside-only',
    });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    dom.window.eval(scriptSource);

    ({ generateSelector, generateXPath } = dom.window.GogglesSelectorGenerator);
  });

  it('returns selector for an element with id', () => {
    const button = document.getElementById('btn');
    assert.equal(generateSelector(button), '#btn');
  });

  it('generates xpath for an element', () => {
    const button = document.getElementById('btn');
    assert.equal(generateXPath(button), '/html/body/button');
  });
});
