import type { AnnotationSession, Annotation } from './types.js';

export interface ScreenshotPaths {
  global?: string;
  overlay?: string;
  zones: Array<{ annotationId: string; filename: string; path: string }>;
}

function formatComputedStyles(styles: Record<string, string>): string {
  const entries = Object.entries(styles);
  if (entries.length === 0) return 'None captured.';

  return [
    '| Property | Value |',
    '|----------|-------|',
    ...entries.map(([key, value]) => `| ${key} | \`${value}\` |`),
  ].join('\n');
}

function formatAnnotation(annotation: Annotation, zoneFilename?: string): string {
  const el = annotation.element;
  const sourceMap = el.sourceMap
    ? `file: ${el.sourceMap.file ?? 'unknown'}, line: ${el.sourceMap.line ?? 'unknown'}, column: ${el.sourceMap.column ?? 'unknown'}`
    : 'Not available';

  return `## Annotation: ${el.tagName} — ${el.selector}

**Comment**: ${annotation.comment}
**Type**: ${annotation.type}

**Element Details**:
- Selector: \`${el.selector}\`
- XPath: \`${el.xpath}\`
- Text Content: "${el.textContent}"
- DOM Path: \`${el.domPath.join(' > ')}\`
- Source Map: ${sourceMap}

**Current Computed Styles**:
${formatComputedStyles(el.computedStyles)}

**Reference Screenshot**: ${zoneFilename ?? 'None'}
`;
}

export function generatePrompt(session: AnnotationSession, paths: ScreenshotPaths): string {
  const annotationSections = session.annotations
    .map((annotation) => {
      const zone = paths.zones.find((z) => z.annotationId === annotation.id);
      return formatAnnotation(annotation, zone?.filename);
    })
    .join('\n\n---\n\n');

  return `# Visual Context: ${session.pageTitle}

**Page URL**: ${session.pageUrl}
**Viewport**: ${session.viewport.width}x${session.viewport.height}
**Date**: ${session.timestamp}
**User Agent**: ${session.userAgent}

---

## Global Context

- Full-page screenshot: ${paths.global ? 'full-page.png' : 'Not captured'}
- Annotated overlay: ${paths.overlay ? 'page-with-pins.png' : 'Not captured'}

---

${annotationSections}

---

## Instructions

You are an AI assistant working with visual context from a webpage. Each annotation above includes a user note, element details, and a reference screenshot. Use this context to answer the user's question, explain the UI, or make the requested changes. If a selector is ambiguous, use the element text content, DOM path, XPath, and screenshot to identify the correct element. Keep changes minimal and verify they render correctly.
`;
}
