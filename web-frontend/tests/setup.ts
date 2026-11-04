/**
 * Vitest global test setup.
 *
 * Runs before each test file. Imports @testing-library/jest-dom to extend
 * Vitest's expect() with DOM-specific matchers like toBeInTheDocument(),
 * toHaveClass(), toBeVisible(), etc.
 */
import '@testing-library/jest-dom';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  }),
});
