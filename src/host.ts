/* The claude.ai page host API (`window.claude`). It exists only inside claude.ai; outside it the
   page falls back to IndexedDB with no downloads and no Claude suggestions. The shapes below are the
   parts this page uses; the host is outside our control, so every use is guarded. */

export interface HostDoc {
  set(value: Record<string, unknown>): Promise<unknown>;
  delete(): Promise<unknown>;
}

export interface HostDb {
  doc(path: string): HostDoc;
  collection(path: string): { get(): Promise<{ docs: { data(): unknown }[] }> };
}

export interface HostUser {
  id(): Promise<string | null | undefined>;
}

export interface HostAssets {
  upload(blob: Blob): Promise<{ id: string }>;
}

export interface SampleOptions {
  images: Blob[];
  modelTier: 'complex';
}

export interface HostSampler {
  (prompt: string, options: SampleOptions): Promise<{ text: string }>;
  json(prompt: string, options: SampleOptions): Promise<unknown>;
  limits(): Promise<{ images?: unknown } | null | undefined>;
}

export interface HostDownloads {
  save(file: { filename: string; data: Blob }): Promise<unknown>;
}

export interface ClaudeHost {
  use(name: string): Promise<unknown>;
}

declare global {
  interface Window {
    claude?: ClaudeHost;
  }
}
