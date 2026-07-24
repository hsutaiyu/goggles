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

  return `## Annotation: ${el.tagName} — ${el.selector}

**Comment**: ${annotation.comment}
**Type**: ${annotation.type}

**Element Details**:
- Selector: \`${el.selector}\`
- XPath: \`${el.xpath}\`
- Text Content: "${el.textContent}"
- DOM Path: \`${el.domPath.join(' > ')}\`

**Current Computed Styles**:
${formatComputedStyles(el.computedStyles)}

**Reference Screenshot**: ${zoneFilename ?? 'None'}
`;
}

function formatAskAnnotation(annotation: Annotation, zoneFilename?: string): string {
  const el = annotation.element;

  return `## Note: ${el.tagName} — ${el.selector}

**What I said**: ${annotation.comment}

**Element Details**:
- Selector: \`${el.selector}\`
- XPath: \`${el.xpath}\`
- Text Content: "${el.textContent}"
- DOM Path: \`${el.domPath.join(' > ')}\`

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

  return `# What I'm looking at: ${session.pageTitle}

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

## Your move

Here's what I noticed on the page. Each note has a screenshot and element details. Make the changes I asked for, or answer my question. If a selector looks ambiguous, use the text, DOM path, XPath, or screenshot to pin down the right element.${session.workDir ? `\n\n**Scope:** Only read and modify files inside the project directory: \`${session.workDir}\`. Do not create, edit, or delete files outside this directory.` : ''}
`;
}

export function generateAskPrompt(session: AnnotationSession, paths: ScreenshotPaths): string {
  const annotationSections = session.annotations
    .map((annotation) => {
      const zone = paths.zones.find((z) => z.annotationId === annotation.id);
      return formatAskAnnotation(annotation, zone?.filename);
    })
    .join('\n\n---\n\n');

  return `# What's on my screen: ${session.pageTitle}

**Page URL**: ${session.pageUrl}
**Viewport**: ${session.viewport.width}x${session.viewport.height}
**Date**: ${session.timestamp}

---

## Global Context

- Full-page screenshot: ${paths.global ? 'full-page.png' : 'Not captured'}
- Annotated overlay: ${paths.overlay ? 'page-with-pins.png' : 'Not captured'}

---

${annotationSections}

---

## Your move

I'm sharing what's on my screen and asking about it directly. Answer each note as a conversation — explain, suggest, or point things out. If a selector looks ambiguous, use the text, DOM path, XPath, or screenshot to pin down the right element. Do NOT create, edit, or delete any files — this is a conversation, not a coding task. Keep it concise.
`;
}
