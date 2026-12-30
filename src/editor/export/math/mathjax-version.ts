/**
 * MathJax reads its version with `eval("require")` unless this global exists,
 * which throws in browsers. Import this before any `mathjax-full` module.
 */
const scope = globalThis as { PACKAGE_VERSION?: string };
scope.PACKAGE_VERSION ??= '3.2.1';

export {};
