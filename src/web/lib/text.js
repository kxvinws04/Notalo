import { fill } from '../../site/content.js';

/** Escapes text for HTML (also safe inside attribute values). */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Text helpers for one page: placeholders filled, `code` and **bold** turned into HTML. */
export function texts(site, limit) {
  const name = site.branding.name || 'Notalo';
  const t = (s) => fill(s, { limit, name });
  return {
    name,
    t,
    // Escaped HTML, safe for set:html
    rich: (s) => esc(t(s)).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'),
  };
}

export const isExternal = (u) => /^https?:\/\//i.test(u);
/** target/rel for links that leave the site */
export const linkProps = (u) => (isExternal(u) ? { href: u, target: '_blank', rel: 'noopener' } : { href: u });

export const NAV_LABELS = { commands: 'Commands', features: 'Features', how: 'How it works', faq: 'Questions' };
