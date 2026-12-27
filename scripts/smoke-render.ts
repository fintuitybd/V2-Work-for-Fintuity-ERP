import { createTestMe } from '../tests/helpers/auth';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createElement, type ReactElement } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import MarketingApp from '../src/marketing/MarketingApp';
import { appQueryClient } from '../src/query/queryClient';
import ProductionShell from '../src/shell/ProductionShell';

function render(element: ReactElement): Promise<string> {
  return new Promise((resolve, reject) => {
    const output = new PassThrough();
    let html = '';
    output.setEncoding('utf8');
    output.on('data', (chunk) => (html += chunk));
    output.on('end', () => resolve(html));
    output.on('error', reject);
    // Wait for lazy route components instead of accepting a Suspense loading fallback.
    const stream = renderToPipeableStream(element, {
      onAllReady: () => stream.pipe(output),
      onError: reject,
    });
    const deadline = setTimeout(() => stream.abort(new Error('SSR render timed out')), 10_000);
    output.on('end', () => clearTimeout(deadline));
    output.on('error', () => clearTimeout(deadline));
  });
}

async function renderBrowserEntry(pathname: string, element: ReactElement): Promise<string> {
  // BrowserRouter only reads location and history during SSR. Leave window undefined so
  // components still execute their server rendering paths.
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      defaultView: {
        location: new URL(pathname, 'http://localhost:3000'),
        history: { state: { idx: 0 } },
      },
    },
  });
  try {
    return await render(element);
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
}

const views = [
  {
    name: 'sign-in entry',
    render: () => renderBrowserEntry('/login', createElement(App)),
    copy: ['Welcome back to Fintuity', 'Sign in with your work email'],
  },
  {
    name: 'protected app entry',
    render: () => renderBrowserEntry('/app/home', createElement(App)),
    copy: ['Checking your session…'],
  },
  {
    name: 'marketing landing',
    render: () => renderBrowserEntry('/', createElement(MarketingApp)),
    copy: ['Close the month without rebuilding it.', 'VAT and tax forms'],
  },
  {
    name: 'authenticated shell',
    render: () =>
      render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/app/home'] },
          createElement(AuthProvider, {
            initialMe: createTestMe(),
            children: createElement(ProductionShell),
          }),
        ),
      ),
    copy: ['Command Center', 'People &amp; Reports', 'ql-theme ql-app'],
  },
];

for (const view of views) {
  try {
    const html = await view.render();
    for (const copy of view.copy) assert.ok(html.includes(copy), `expected to render "${copy}"`);
    assert.ok(!html.includes('>undefined<'), 'undefined leaked into visible text');
    console.log(`PASS ${view.name} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
  } catch (error) {
    console.error(`FAIL ${view.name}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
appQueryClient.clear();
