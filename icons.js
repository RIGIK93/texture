// Lucide icons: one helper for the whole interface, so no file keeps raw SVG icon paths of its own.
// The icon name may be either kebab-case ("chevron-right") or PascalCase ("ChevronRight").
(() => {
  'use strict';
  const pascal = name => String(name).replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
  const definition = name => {
    const icons = window.lucide?.icons;
    return icons?.[pascal(name)] ?? icons?.[name] ?? null;
  };
  window.textureIcon = (name, attrs = {}) => {
    const def = definition(name);
    if (!def || !window.lucide?.createElement) return document.createElement('span');
    const clean = { ...attrs };
    if (!('aria-hidden' in clean) && !('role' in clean) && !('aria-label' in clean)) clean['aria-hidden'] = 'true';
    return window.lucide.createElement(def, clean);
  };
  window.textureIconHTML = (name, attrs = {}) => window.textureIcon(name, attrs).outerHTML;
})();
