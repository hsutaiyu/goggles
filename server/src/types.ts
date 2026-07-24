export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface ElementContext {
  selector: string;
  xpath: string;
  tagName: string;
  textContent: string;
  attributes: Record<string, string>;
  computedStyles: Record<string, string>;
  boundingBox: BoundingBox;
  domPath: string[];
}

export interface Annotation {
  id: string;
  comment: string;
  type: 'style' | 'content' | 'layout' | 'interaction' | 'other';
  element: ElementContext;
  screenshotFile?: string;
  position: { x: number; y: number };
}

export interface AnnotationSession {
  sessionId: string;
  timestamp: string;
  pageUrl: string;
  pageTitle: string;
  viewport: Viewport;
  userAgent: string;
  annotations: Annotation[];
  workDir?: string;
  mode?: 'project' | 'ask'; // default: 'project'
  globalScreenshot?: string; // base64
  annotatedOverlayScreenshot?: string; // base64
}
