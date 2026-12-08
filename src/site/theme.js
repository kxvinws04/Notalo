/** Brand color and custom CSS, served as a stylesheet (inline styles are blocked by the CSP). */
export function renderTheme(site) {
  const hex = site.branding.accent;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  // Dark text on light colors, light text on dark colors
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? '#000000' : '#ffffff';
  // The custom CSS can't close this stylesheet or load scripts, it's plain CSS
  return `:root { --brand: ${hex}; --brand-rgb: ${r} ${g} ${b}; --brand-ink: ${ink}; }\n\n/* Custom CSS from the admin area */\n${site.branding.customCss}\n`;
}
