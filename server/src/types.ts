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
  sourceMap?: {
    file?: string;
    line?: number;
    column?: number;
    sourceMapUrl?: string;
  };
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
  globalScreenshot?: string; // base64
  annotatedOverlayScreenshot?: string; // base64
}

export interface StoredSession {
  session: AnnotationSession;
  promptPath: string;
  globalScreenshotPath?: string;
  annotatedOverlayScreenshotPath?: string;
  zoneScreenshotPaths: Record<string, string>;
  consumed: boolean;
}
