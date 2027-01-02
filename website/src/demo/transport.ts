const KEY = 'africore.demo.v1';
const ACTIVE = 'africore.demo.active';

export const isDemo = () =>
  typeof localStorage !== 'undefined' && localStorage.getItem(ACTIVE) === 'yes';

export function startDemo(reset = false) {
  if (typeof localStorage === 'undefined') return;
  if (reset) localStorage.removeItem(KEY);
  localStorage.setItem(ACTIVE, 'yes');
}

export function exitDemo() {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(ACTIVE);
}

let demoEnginePromise: Promise<typeof import('./engine')> | null = null;

export async function transport(path: string, options: RequestInit = {}): Promise<Response> {
  if (!isDemo()) return fetch(path, options);
  demoEnginePromise ||= import('./engine');
  const mod = await demoEnginePromise;
  return mod.transport(path, options);
}
