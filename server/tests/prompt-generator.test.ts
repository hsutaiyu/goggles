import { describe, it } from 'node:test';
import assert from 'node:assert';
import { generatePrompt } from '../src/prompt-generator.js';
import type { AnnotationSession, Annotation } from '../src/types.js';

describe('generatePrompt', () => {
  it('includes page metadata and annotation details', () => {
    const session: AnnotationSession = {
      sessionId: 'test-session',
      timestamp: '2026-06-21T12:00:00Z',
      pageUrl: 'http://localhost:3000',
      pageTitle: 'Test Page',
      viewport: { width: 1920, height: 1080 },
      userAgent: 'test-agent',
      annotations: [
        {
          id: 'pin-1',
          comment: 'Make this button blue',
          type: 'style',
          element: {
            selector: 'button.primary',
            xpath: '/html/body/button',
            tagName: 'BUTTON',
            textContent: 'Submit',
            attributes: { class: 'primary' },
            computedStyles: { color: 'rgb(0, 0, 0)', 'background-color': 'rgb(255, 255, 255)' },
            boundingBox: { x: 10, y: 20, width: 100, height: 40 },
            domPath: ['body', 'button.primary'],
          },
          position: { x: 10, y: 20 },
        } satisfies Annotation,
      ],
    };

    const paths = {
      global: '/tmp/full-page.png',
      overlay: '/tmp/page-with-pins.png',
      zones: [{ annotationId: 'pin-1', filename: 'pin-1-zone.png', path: '/tmp/pin-1-zone.png' }],
    };

    const prompt = generatePrompt(session, paths);

    assert.ok(prompt.includes('Test Page'));
    assert.ok(prompt.includes('http://localhost:3000'));
    assert.ok(prompt.includes('Make this button blue'));
    assert.ok(prompt.includes('button.primary'));
    assert.ok(prompt.includes('pin-1-zone.png'));
  });
});
