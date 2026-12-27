import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../src/auth/AuthContext';
import ProductionShell from '../src/shell/ProductionShell';
import { createTestMe } from './helpers/auth';

describe('application render smoke', () => {
  it('renders the authenticated server-backed shell', () => {
    const html = renderToString(
      createElement(AuthProvider, {
        initialMe: createTestMe(),
        children: createElement(MemoryRouter, { initialEntries: ['/app'] }, createElement(ProductionShell)),
      }),
    );
    expect(html).toContain('Command Center');
    expect(html).toContain('People &amp; Reports');
    expect(html).not.toContain('>undefined<');
  });
});
