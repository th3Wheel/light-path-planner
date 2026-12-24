import page from '../../index.html?raw';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface FakeHost {
  saved: { filename: string; data: Blob }[];
  prompts: string[];
  reply: unknown;
}

export function installHost(reply: unknown, jsonFails = false): FakeHost {
  const fake: FakeHost = { saved: [], prompts: [], reply };
  const sampler = Object.assign(
    (prompt: string): Promise<{ text: string }> => {
      fake.prompts.push(prompt);
      return Promise.resolve({
        text:
          typeof fake.reply === 'string'
            ? fake.reply
            : 'noise ' + JSON.stringify(fake.reply) + ' noise',
      });
    },
    {
      json: (prompt: string): Promise<unknown> => {
        fake.prompts.push(prompt);
        return jsonFails ? Promise.reject(new Error('not json')) : Promise.resolve(fake.reply);
      },
      limits: () => Promise.resolve({ images: true }),
    },
  );
  const services: Record<string, unknown> = {
    downloads: {
      save: (f: { filename: string; data: Blob }) => {
        fake.saved.push(f);
        return Promise.resolve();
      },
    },
    sample: sampler,
  };
  window.claude = {
    use: (name: string) =>
      name in services ? Promise.resolve(services[name]) : Promise.reject(new Error('no ' + name)),
  };
  return fake;
}

export async function boot(): Promise<void> {
  const parsed = new DOMParser().parseFromString(page, 'text/html');
  parsed.querySelectorAll('script').forEach((el) => el.remove());
  document.body.replaceChildren(...parsed.body.childNodes);
  // Synthetic pointer events have no active pointer for the browser to capture.
  HTMLElement.prototype.setPointerCapture = () => undefined;
  HTMLElement.prototype.releasePointerCapture = () => undefined;
  await import('../../src/main.ts');
  await sleep(400);
}

export const q = <T extends Element = HTMLElement>(s: string): T => {
  const el = document.querySelector<T>(s);
  if (!el) throw new Error('missing ' + s);
  return el;
};

export const all = <T extends Element = HTMLElement>(s: string): T[] => [
  ...document.querySelectorAll<T>(s),
];

export function key(k: string, init: KeyboardEventInit = {}): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
  document.body.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, ...init }));
}

export function ptr(type: string, x: number, y: number, id = 1): void {
  const cv = q<HTMLCanvasElement>('#cv');
  const r = cv.getBoundingClientRect();
  cv.dispatchEvent(
    new PointerEvent(type, {
      pointerId: id,
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
      isPrimary: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
    }),
  );
}

export async function tapAt(x: number, y: number): Promise<void> {
  ptr('pointerdown', x, y);
  ptr('pointerup', x, y);
  await sleep(20);
}
