import { fill } from '../../site/content.js';

const $ = (id) => document.getElementById(id);

const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
};
function svg(name, cls = 'ic ic-sm') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/icons.svg#i-${name}`);
  s.append(use);
  return s;
}
const clone = (v) => structuredClone(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let toastTimer = null;
function toast(text, isError = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (res.status === 401) {
    location.href = '/login';
    throw new Error('Logged out');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

function confirmDialog({ title, text, ok }) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = ok;
  $('confirm').showModal();
  return new Promise((resolve) => {
    const done = (value) => {
      $('confirm').close();
      $('confirm-ok').onclick = $('confirm-cancel').onclick = null;
      resolve(value);
    };
    $('confirm-ok').onclick = () => done(true);
    $('confirm-cancel').onclick = () => done(false);
    $('confirm').onclose = () => resolve(false);
  });
}

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const date = (v) => (v ? dateFmt.format(new Date(v)) : '–');
const dateTime = (v) => (v ? timeFmt.format(new Date(v)) : '–');
function ago(v) {
  if (!v) return 'never';
  const s = Math.round((Date.now() - v) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return date(v);
}
function duration(sec) {
  const d = Math.floor(sec / 86400), hr = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${hr}h`;
  if (hr) return `${hr}h ${m}m`;
  return `${m}m`;
}
const mb = (bytes) => `${Math.round(bytes / 1024 / 1024)} MB`;

// ---------- state ----------
const TABS = ['overview', 'page', 'brand', 'notice', 'users', 'bots', 'updates'];
let tab = 'overview';
let schema = null;
let envLimit = 0;
let saved = null; // site settings as stored on the server
let draft = null; // what the forms show, maybe unsaved
let users = [];
let botsList = [];
let overviewTimer = null;

// ---------- labels for the generated forms ----------
const SECTION_NAMES = { commands: 'Commands', features: 'Features', how: 'How it works', plan: 'Free plan', faq: 'Questions', cta: 'Last call' };
const FEATURE_NAMES = { autodj: 'Auto DJ', player: 'Web player', sound: 'Sound', status: 'Discord status', always: '24/7 mode' };
const LABELS = {
  'branding.name': 'Site name',
  'branding.accent': 'Accent color',
  'branding.logoUrl': ['Logo URL', 'Square picture shown next to the name. Leave empty for the default mark.'],
  'branding.faviconUrl': ['Favicon URL', 'The small icon in the browser tab.'],
  'branding.customCss': ['Custom CSS', 'Added to every page after the built-in styles. For full control over the look.'],
  'seo.title': ['Page title', 'Shown in the browser tab and in search results.'],
  'seo.description': ['Description', 'Shown below the title in search results and link previews.'],
  'seo.imageUrl': ['Share image URL', 'Shown when the link is shared on Discord, X and others. 1200 × 630 works best.'],
  'announcement.enabled': ['Show the banner', 'On the start page and at the top of every dashboard.'],
  'announcement.tone': 'Color',
  'announcement.text': 'Text',
  'announcement.linkText': 'Link text',
  'announcement.linkUrl': 'Link URL',
  'maintenance.signupsClosed': ['Close sign-ups', 'Only people who already have an account can log in.'],
  'maintenance.siteClosed': ['Maintenance mode', 'Everyone except admins sees the maintenance page. Hosted bots keep running.'],
  'maintenance.message': ['Maintenance message', 'Shown on the maintenance page.'],
  'limits.freeBots': ['Free bots per account', 'Leave empty to use FREE_BOT_LIMIT from .env. Single users can get their own limit on the Users page.'],
  'nav.visible': ['Show the top menu', 'The links to Features, How it works and Questions.'],
  'hero.titleTop': 'Headline, first line',
  'hero.titleBottom': 'Headline, second line',
  'hero.lede': 'Intro text',
  'hero.primary': 'Main button',
  'hero.secondary': 'Second button',
  'hero.note': 'Small print under the buttons',
  'hero.demoName': ['Demo bot name', 'The animated Discord window on the right.'],
  'hero.demoQuery': 'Demo search',
  'hero.demoSong': 'Demo song',
  'hero.demoArtist': 'Demo artist',
  'plan.eyebrow': 'Small heading',
  'plan.items': 'Included',
  'plan.stats': 'Numbers',
  'faq.linkText': 'Link text',
  'faq.linkUrl': 'Link URL',
  'faq.items': 'Questions',
  'cta.button': 'Button',
  'footer.tagline': 'Tagline',
  'footer.disclaimer': 'Disclaimer',
  'footer.copyright': 'Copyright',
  'footer.links': 'Links',
  items: 'Items',
  title: 'Title',
  text: 'Text',
  command: 'Command',
  question: 'Question',
  answer: 'Answer',
  label: 'Label',
  value: 'Value',
  url: 'URL',
  kind: 'Card',
  visible: 'Visible',
};
const ITEM_NAMES = { 'commands.items': 'Command', 'features.items': 'Card', 'how.items': 'Step', 'plan.items': 'Line', 'plan.stats': 'Number', 'faq.items': 'Question', 'footer.links': 'Link' };
const TONE_NAMES = { info: 'Blue', good: 'Green', warn: 'Yellow', bad: 'Red' };

const humanize = (key) => key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
function labelFor(path) {
  const full = path.join('.');
  const generic = path.filter((p) => typeof p === 'string');
  const entry = LABELS[full] ?? LABELS[generic.join('.')] ?? LABELS[generic.at(-1)] ?? humanize(String(generic.at(-1)));
  return Array.isArray(entry) ? entry : [entry, null];
}

// ---------- reading and writing the draft ----------
const getAt = (path) => path.reduce((o, k) => o?.[k], draft);
function setAt(path, value) {
  const parent = getAt(path.slice(0, -1));
  parent[path.at(-1)] = value;
  changed();
}
const schemaAt = (path) => path.reduce((s, k) => (s.type === 'obj' ? s.fields[k] : s.type === 'list' ? s.item : s), schema);

function changed() {
  const dirty = !same(draft, saved);
  $('savebar').hidden = !dirty;
  document.body.classList.toggle('has-savebar', dirty);
  schedulePreview();
}

// ---------- generated form fields ----------
let fieldSeq = 0;
function control(path, s, { compact = false } = {}) {
  const id = `f${++fieldSeq}`;
  const value = getAt(path);
  const [label, hint] = labelFor(path);

  if (s.type === 'bool') {
    const sw = h('button', { type: 'button', className: 'switch', role: 'switch', id });
    sw.setAttribute('aria-checked', String(!!value));
    sw.setAttribute('aria-label', label);
    sw.onclick = () => {
      const next = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(next));
      setAt(path, next);
    };
    if (compact) return sw;
    return h('div', { className: 'switch-row ed-switch' },
      h('div', {}, h('p', { className: 'switch-title', textContent: label }), hint && h('p', { className: 'switch-text', textContent: hint })),
      sw);
  }

  let input;
  if (s.type === 'enum' && path.at(-1) !== 'kind' && s.values.length <= 5) {
    const names = path.at(-1) === 'tone' ? TONE_NAMES : {};
    input = h('div', { className: 'segmented', role: 'radiogroup', id });
    input.setAttribute('aria-label', label);
    const buttons = s.values.map((v) => {
      const b = h('button', { type: 'button', className: `seg${path.at(-1) === 'tone' ? ` seg-tone tone-${v}` : ''}`, role: 'radio' },
        path.at(-1) === 'tone' && h('span', { className: 'swatch' }), names[v] ?? humanize(v));
      b.setAttribute('aria-checked', String(v === value));
      b.onclick = () => {
        for (const x of buttons) x.setAttribute('aria-checked', String(x === b));
        setAt(path, v);
      };
      return b;
    });
    input.append(...buttons);
  } else if (s.type === 'enum') {
    input = h('select', { className: 'field', id });
    const names = path.at(-1) === 'tone' ? TONE_NAMES : path.at(-1) === 'kind' ? FEATURE_NAMES : {};
    for (const v of s.values) input.append(h('option', { value: v, textContent: names[v] ?? humanize(v), selected: v === value }));
    input.onchange = () => setAt(path, input.value);
  } else if (s.type === 'color') {
    const picker = h('input', { type: 'color', value: value || '#ffffff', className: 'color-swatch', ariaLabel: label });
    const text = h('input', { className: 'field', id, value: value || '', maxLength: 7, spellcheck: false });
    picker.oninput = () => { text.value = picker.value; setAt(path, picker.value); };
    text.oninput = () => {
      if (/^#[0-9a-f]{6}$/i.test(text.value)) { picker.value = text.value; setAt(path, text.value.toLowerCase()); }
    };
    input = h('div', { className: 'color-field' }, picker, text);
  } else if (s.type === 'num') {
    input = h('input', { className: 'field', id, type: 'number', min: s.min, max: s.max, step: 1, value: value ?? '', placeholder: path.join('.') === 'limits.freeBots' ? `${envLimit} (from .env)` : '' });
    input.oninput = () => {
      if (input.value === '') return setAt(path, null);
      const n = Number(input.value);
      if (Number.isInteger(n) && n >= s.min && n <= s.max) setAt(path, n);
    };
  } else {
    const long = s.type === 'str' && s.max > 160;
    const code = path.at(-1) === 'customCss';
    input = h(long ? 'textarea' : 'input', { className: `field${code ? ' field-code' : ''}`, id, value: value ?? '', maxLength: s.max ?? 500, spellcheck: !code && s.type !== 'url' });
    if (long) input.rows = code ? 10 : Math.min(6, Math.max(2, Math.ceil((s.max ?? 200) / 200)));
    if (s.type === 'url') { input.type = 'url'; input.placeholder = 'https://…'; }
    input.oninput = () => setAt(path, input.value);
  }
  if (compact) {
    if (input.tagName !== 'DIV') input.setAttribute('aria-label', label);
    return h('label', { className: 'ed-field' }, h('span', { className: 'ed-label', textContent: label }), input);
  }
  return h('div', { className: 'ed-field' },
    h(input.classList.contains('segmented') ? 'span' : 'label', { className: 'ed-label', htmlFor: id, textContent: label }),
    input,
    hint && h('p', { className: 'ed-hint', textContent: hint }));
}

// A list of items with add, remove and reorder
function listEditor(path, s) {
  const box = h('div', { className: 'ed-list' });
  const [label] = labelFor(path);
  const itemName = ITEM_NAMES[path.join('.')] ?? 'Item';
  const fixedKinds = path.join('.') === 'features.items';

  function render() {
    const items = getAt(path);
    box.replaceChildren(h('div', { className: 'ed-list-head' }, h('span', { className: 'ed-label', textContent: label }), h('span', { className: 'count-pill', textContent: `${items.length} / ${s.max}` })));
    items.forEach((item, i) => {
      const move = (d) => {
        const list = getAt(path);
        [list[i], list[i + d]] = [list[i + d], list[i]];
        changed();
        render();
      };
      const tools = h('div', { className: 'ed-item-tools' },
        h('button', { type: 'button', className: 'icon-btn', title: 'Move up', ariaLabel: 'Move up', disabled: i === 0, onclick: () => move(-1) }, svg('chevron', 'ic ic-sm flip')),
        h('button', { type: 'button', className: 'icon-btn', title: 'Move down', ariaLabel: 'Move down', disabled: i === items.length - 1, onclick: () => move(1) }, svg('chevron')),
        !fixedKinds && h('button', {
          type: 'button', className: 'icon-btn icon-btn-danger', title: `Remove ${itemName.toLowerCase()}`, ariaLabel: `Remove ${itemName.toLowerCase()}`,
          onclick: () => { getAt(path).splice(i, 1); changed(); render(); },
        }, svg('trash')));

      let body;
      if (s.item.type === 'obj') {
        const keys = Object.keys(s.item.fields).filter((k) => !(fixedKinds && k === 'kind'));
        body = h('div', { className: 'ed-item-fields' }, keys.map((k) => control([...path, i, k], s.item.fields[k], { compact: true })));
      } else {
        body = h('div', { className: 'ed-item-fields' }, control([...path, i], s.item, { compact: true }));
      }
      const title = fixedKinds ? FEATURE_NAMES[item.kind] : `${itemName} ${i + 1}`;
      box.append(h('div', { className: 'ed-item' }, h('div', { className: 'ed-item-head' }, h('b', { textContent: title }), tools), body));
    });
    if (!fixedKinds && items.length < s.max) {
      box.append(h('button', {
        type: 'button', className: 'btn btn-ghost btn-sm ed-add',
        onclick: () => {
          const blank = s.item.type === 'obj' ? Object.fromEntries(Object.entries(s.item.fields).map(([k, f]) => [k, f.type === 'bool' ? true : f.def ?? ''])) : '';
          getAt(path).push(blank);
          changed();
          render();
          box.querySelectorAll('.ed-item').item(items.length - 1)?.querySelector('input, textarea')?.focus();
        },
      }, svg('plus'), `Add ${itemName.toLowerCase()}`));
    }
  }
  render();
  return box;
}

function fieldsFor(path, keys) {
  const s = schemaAt(path);
  return (keys ?? Object.keys(s.fields)).map((k) => {
    const f = s.fields[k];
    return f.type === 'list' ? listEditor([...path, k], f) : control([...path, k], f);
  });
}

// A collapsible card for one part of the site, with its own reset button
function group({ part, title, icon, text, open = false, body, sectionId, flat = false }) {
  if (flat) return settingsSection({ part, title, text, body });
  const details = h('details', { className: 'ed-group', open });
  const reset = part && h('button', {
    type: 'button', className: 'btn btn-quiet btn-sm ed-reset',
    onclick: (e) => { e.preventDefault(); resetPart(part, title); },
  }, svg('rotate'), 'Reset');
  let visibility = null;
  if (sectionId) {
    const entry = () => draft.sections.find((x) => x.id === sectionId);
    visibility = h('span', { className: 'ed-visibility', textContent: entry()?.visible ? '' : 'Hidden' });
  }
  details.append(
    h('summary', {},
      h('span', { className: 'tile-icon' }, svg(icon, 'ic')),
      h('span', { className: 'ed-group-title' }, h('b', { textContent: title }), text && h('small', { textContent: text })),
      visibility,
      svg('chevron', 'ic ic-sm ed-chevron')),
    h('div', { className: 'ed-group-body' }, body, reset && h('div', { className: 'ed-group-foot' }, reset)));
  return details;
}

// A settings section: title and explanation on the left, fields on the right
function settingsSection({ part, title, text, body }) {
  const reset = part && h('button', {
    type: 'button', className: 'btn btn-quiet btn-sm ed-reset',
    onclick: () => resetPart(part, title),
  }, svg('rotate'), 'Reset');
  return h('section', { className: 'set' },
    h('header', { className: 'set-head' }, h('h3', { textContent: title }), text && h('p', { textContent: text }), reset),
    h('div', { className: 'set-body' }, body));
}

async function resetPart(part, title) {
  const ok = await confirmDialog({ title: `Reset ${title.toLowerCase()}?`, text: 'This brings back the original texts and saves right away. Other unsaved changes stay as they are.', ok: 'Reset' });
  if (!ok) return;
  try {
    const res = await api('/api/admin/site/reset', { part });
    saved = res.site;
    draft[part] = clone(saved[part]);
    renderForms();
    changed();
    toast(`${title} reset`);
  } catch (err) { toast(err.message, true); }
}

// Order and visibility of the start page sections
function sectionsEditor() {
  const box = h('div', { className: 'ed-sections' });
  function render() {
    box.replaceChildren();
    draft.sections.forEach((sec, i) => {
      const move = (d) => {
        [draft.sections[i], draft.sections[i + d]] = [draft.sections[i + d], draft.sections[i]];
        changed();
        render();
      };
      const sw = h('button', { type: 'button', className: 'switch switch-sm', role: 'switch' });
      sw.setAttribute('aria-checked', String(sec.visible));
      sw.setAttribute('aria-label', `Show ${SECTION_NAMES[sec.id]}`);
      sw.onclick = () => { sec.visible = !sec.visible; changed(); render(); renderPageGroupsVisibility(); };
      box.append(h('div', { className: `ed-section-row${sec.visible ? '' : ' is-off'}` },
        h('span', { className: 'ed-section-index', textContent: String(i + 1) }),
        h('b', { textContent: SECTION_NAMES[sec.id] }),
        h('button', { type: 'button', className: 'icon-btn', title: 'Move up', ariaLabel: `Move ${SECTION_NAMES[sec.id]} up`, disabled: i === 0, onclick: () => move(-1) }, svg('chevron', 'ic ic-sm flip')),
        h('button', { type: 'button', className: 'icon-btn', title: 'Move down', ariaLabel: `Move ${SECTION_NAMES[sec.id]} down`, disabled: i === draft.sections.length - 1, onclick: () => move(1) }, svg('chevron')),
        sw));
    });
  }
  render();
  return box;
}
function renderPageGroupsVisibility() {
  for (const el of document.querySelectorAll('#page-form [data-section]')) {
    const sec = draft.sections.find((x) => x.id === el.dataset.section);
    el.querySelector('.ed-visibility').textContent = sec?.visible ? '' : 'Hidden';
  }
}

function renderForms() {
  // Keep open cards open when the forms are rebuilt
  const openParts = new Set([...document.querySelectorAll('.ed-group[open]')].map((d) => d.dataset.part));
  const g = (opts) => {
    const el = group({ ...opts, open: openParts.size ? openParts.has(opts.part ?? opts.key) : opts.open });
    el.dataset.part = opts.part ?? opts.key;
    if (opts.sectionId) el.dataset.section = opts.sectionId;
    return el;
  };

  $('page-form').replaceChildren(
    g({ part: 'sections', title: 'Layout', icon: 'layers', text: 'Order and visibility of the sections', open: true, body: [sectionsEditor(), ...fieldsFor(['nav'])] }),
    g({ part: 'hero', title: 'Top of the page', icon: 'sparkles', text: 'Headline, intro and buttons', body: fieldsFor(['hero']) }),
    g({ part: 'commands', sectionId: 'commands', title: 'Commands', icon: 'message', text: 'The slash commands list', body: fieldsFor(['commands']) }),
    g({ part: 'features', sectionId: 'features', title: 'Features', icon: 'wave', text: 'The feature cards', body: fieldsFor(['features']) }),
    g({ part: 'how', sectionId: 'how', title: 'How it works', icon: 'list-music', text: 'The steps to get started', body: fieldsFor(['how']) }),
    g({ part: 'plan', sectionId: 'plan', title: 'Free plan', icon: 'gauge', text: 'What is included', body: fieldsFor(['plan']) }),
    g({ part: 'faq', sectionId: 'faq', title: 'Questions', icon: 'users', text: 'Frequently asked questions', body: fieldsFor(['faq']) }),
    g({ part: 'cta', sectionId: 'cta', title: 'Last call', icon: 'play', text: 'The box at the end of the page', body: fieldsFor(['cta']) }),
    g({ part: 'footer', title: 'Footer', icon: 'disc', text: 'Tagline, disclaimer and links', body: fieldsFor(['footer']) }),
  );
  renderPageGroupsVisibility();

  $('brand-form').replaceChildren(
    g({ part: 'branding', flat: true, title: 'Branding', text: 'The name, color and pictures people see on every page.', body: fieldsFor(['branding']) }),
    g({ part: 'seo', flat: true, title: 'Search and sharing', text: 'How the start page shows up in search results and when someone shares the link.', body: [seoPreview(), ...fieldsFor(['seo'])] }),
  );

  $('notice-form').replaceChildren(
    g({ part: 'announcement', flat: true, title: 'Banner', text: 'A short message at the top of the start page and every dashboard, for news or planned downtime.', body: [announcePreview(), ...fieldsFor(['announcement'])] }),
    g({ part: 'maintenance', flat: true, title: 'Access', text: 'Pause new sign-ups, or close the site while you work on it. Hosted bots keep playing either way.', body: fieldsFor(['maintenance']) }),
    g({ part: 'limits', flat: true, title: 'Limits', text: 'How many bots each account can add.', body: fieldsFor(['limits']) }),
  );
  updateLivePreviews();
}

// Small previews that update as you type
// Same placeholders as on the real page; `code` and **bold** show as plain text here
const fillText = (text) => fill(text, { limit: draft.limits.freeBots ?? envLimit, name: draft.branding.name })
  .replace(/\*\*(.+?)\*\*/g, '$1')
  .replace(/`([^`]+)`/g, '$1');
function seoPreview() {
  return h('div', { className: 'seo-preview', id: 'seo-preview' },
    h('span', { className: 'seo-url', id: 'seo-url', textContent: location.host }),
    h('b', { id: 'seo-title' }),
    h('p', { id: 'seo-desc' }));
}
function announcePreview() {
  return h('div', { className: 'announce-preview', id: 'announce-preview' },
    h('div', { className: 'announce', id: 'announce-sample' }, h('div', { className: 'wrap' }, h('span', { id: 'announce-sample-text' }), h('a', { id: 'announce-sample-link', href: '#' }))));
}
function updateLivePreviews() {
  if (!draft) return;
  const title = $('seo-title');
  if (title) {
    title.textContent = fillText(draft.seo.title) || draft.branding.name;
    $('seo-desc').textContent = fillText(draft.seo.description);
  }
  const sample = $('announce-sample');
  if (sample) {
    const a = draft.announcement;
    sample.className = `announce tone-${a.tone}`;
    $('announce-preview').classList.toggle('is-off', !a.enabled);
    $('announce-sample-text').textContent = fillText(a.text) || 'Your announcement shows up here.';
    $('announce-sample-link').textContent = a.linkText;
    $('announce-sample-link').hidden = !(a.linkText && a.linkUrl);
  }
  $('brand-name').textContent = draft.branding.name;
}

// ---------- live preview of the start page ----------
let previewTimer = null;
let previewSeq = 0;
function schedulePreview() {
  updateLivePreviews();
  if (!['page', 'brand'].includes(tab)) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(loadPreview, 450);
}
async function loadPreview() {
  const seq = ++previewSeq;
  const frame = $('preview-frame');
  let scroll = 0;
  try { scroll = frame.contentWindow?.scrollY ?? 0; } catch { /* not loaded yet */ }
  try {
    const { url } = await api('/api/admin/preview', draft);
    if (seq !== previewSeq) return;
    frame.onload = () => {
      try {
        const win = frame.contentWindow;
        // Show the page as it ends up, without waiting for scroll animations
        win.document.documentElement.classList.add('preview-mode');
        win.scrollTo(0, scroll);
      } catch { /* ignore */ }
    };
    frame.src = url;
  } catch (err) {
    toast(err.message, true);
  }
}
for (const chip of document.querySelectorAll('.preview-sizes .chip')) {
  chip.onclick = () => {
    for (const c of document.querySelectorAll('.preview-sizes .chip')) c.setAttribute('aria-checked', String(c === chip));
    $('preview').classList.toggle('is-mobile', chip.dataset.size === 'mobile');
  };
}

// ---------- saving ----------
$('save').onclick = async () => {
  $('save').disabled = true;
  try {
    const res = await api('/api/admin/site', draft);
    saved = res.site;
    draft = clone(saved);
    renderForms();
    changed();
    toast('Changes saved');
  } catch (err) {
    toast(err.message, true);
  } finally {
    $('save').disabled = false;
  }
};
$('discard').onclick = () => {
  draft = clone(saved);
  renderForms();
  changed();
};
addEventListener('beforeunload', (e) => {
  if (draft && !same(draft, saved)) e.preventDefault();
});
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's' && !$('savebar').hidden) {
    e.preventDefault();
    $('save').click();
  }
});

// ---------- overview ----------
function stat(label, value, sub) {
  return h('div', { className: 'stat' },
    h('dt', { textContent: label }),
    h('dd', {}, h('b', { textContent: String(value) }), h('span', { textContent: sub })));
}

// The main bot as a strip: who it is, whether music is playing, and what to do next
function renderOnAir(m, players) {
  const playing = players.playing > 0;
  const noServers = m.servers === 0;
  const state = m.status !== 'online' ? 'Connecting' : playing ? 'On air' : 'Online';
  const line = noServers
    ? 'Not in a server yet. Invite it to start playing.'
    : playing
      ? `Playing in ${players.playing} of ${m.servers} ${m.servers === 1 ? 'server' : 'servers'}`
      : `Ready in ${m.servers} ${m.servers === 1 ? 'server' : 'servers'}, nothing playing`;
  const meter = h('div', { className: 'air-meter', ariaHidden: 'true' }, Array.from({ length: 28 }, () => h('i')));
  const invite = h('a', { className: `btn btn-sm ${noServers ? 'btn-light' : 'btn-ghost'}`, href: m.inviteUrl, target: '_blank', rel: 'noopener' }, svg('user-plus'), 'Invite');
  const open = h('a', { className: `btn btn-sm ${noServers ? 'btn-ghost' : 'btn-light'}`, href: '/dashboard#bot-main' }, svg('play'), 'Open player');
  const air = $('ov-air');
  air.classList.toggle('is-live', playing);
  air.classList.toggle('is-off', m.status !== 'online');
  air.replaceChildren(
    h('img', { className: 'air-avatar', src: m.avatar || '/favicon.svg', alt: '' }),
    h('div', { className: 'air-text' },
      h('span', { className: 'air-state' }, h('span', { className: 'air-dot' }), state),
      h('b', { textContent: m.name }),
      h('p', { textContent: line })),
    meter,
    h('div', { className: 'air-actions' }, noServers ? [invite, open] : [open, invite]));
}

async function loadOverview() {
  try {
    const s = await api('/api/admin/system');
    $('ov-version').textContent = `Version ${s.version}`;
    renderOnAir(s.mainBot, s.players);
    $('ov-stats').replaceChildren(
      stat('Users', s.users, s.newUsers ? `${s.newUsers} new this week` : 'No one new this week'),
      stat('Hosted bots online', `${s.bots.online}/${s.bots.total}`, s.bots.errors ? `${s.bots.errors} need attention` : `${s.bots.enabled} switched on`),
      stat('Playing now', s.players.playing, `${s.players.queues} active ${s.players.queues === 1 ? 'queue' : 'queues'}`),
      stat('Servers', s.servers, 'Across all bots'),
    );
    const rows = [
      ['Uptime', duration(s.uptime)],
      ['Started', dateTime(s.startedAt)],
      ['Memory', `${mb(s.memory.rss)} in use`],
      ['Node.js', s.node],
      ['Platform', s.platform],
      ['Free bots per account', String(s.limit)],
      ['Banned users', String(s.banned)],
    ];
    $('ov-system').replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { textContent: k }), h('dd', { textContent: v })]));
    $('ov-log-count').textContent = String(s.logs.length);
    $('ov-log-count').hidden = !s.logs.length;
    $('ov-logs').replaceChildren(...(s.logs.length
      ? s.logs.map((l) => h('li', { className: `log-${l.level}` },
        h('span', { className: 'log-meta' }, h('b', { textContent: l.level === 'error' ? 'Error' : 'Warning' }), h('time', { textContent: dateTime(l.at) })),
        h('pre', { textContent: l.text })))
      : [h('li', { className: 'log-empty' }, svg('check'), 'Nothing went wrong since the last start.')]));
  } catch (err) {
    if (tab === 'overview') toast(err.message, true);
  }
}

// ---------- users ----------
async function loadUsers() {
  try {
    users = (await api('/api/admin/users')).users;
    renderUsers();
  } catch (err) { toast(err.message, true); }
}
function renderUsers() {
  const q = $('users-search').value.trim().toLowerCase();
  const list = users.filter((u) => !q || `${u.name} ${u.username} ${u.id}`.toLowerCase().includes(q));
  $('users-count').textContent = `${users.length} ${users.length === 1 ? 'user' : 'users'}`;
  if (!list.length) {
    $('users-rows').replaceChildren(h('tr', {}, h('td', { colSpan: 6, className: 'table-empty', textContent: q ? 'No one matches that search.' : 'No one has logged in yet.' })));
    return;
  }
  $('users-rows').replaceChildren(...list.map((u) => {
    const limitInput = h('input', { className: 'field field-sm', type: 'number', min: 0, max: 1000, step: 1, value: u.botLimit ?? '', placeholder: 'Default', ariaLabel: `Bot limit for ${u.name}` });
    limitInput.onchange = async () => {
      try {
        const res = await api(`/api/admin/users/${u.id}`, { botLimit: limitInput.value === '' ? null : Number(limitInput.value) });
        Object.assign(u, res.user);
        toast(limitInput.value === '' ? `${u.name} uses the default limit` : `${u.name} can now have ${u.botLimit} ${u.botLimit === 1 ? 'bot' : 'bots'}`);
      } catch (err) {
        limitInput.value = u.botLimit ?? '';
        toast(err.message, true);
      }
    };
    const ban = u.admin
      ? h('span', { className: 'tag tag-admin', textContent: 'Admin' })
      : h('button', {
        type: 'button', className: `btn btn-sm ${u.banned ? 'btn-ghost' : 'btn-quiet btn-danger'}`, textContent: u.banned ? 'Unban' : 'Ban',
        onclick: async () => {
          if (!u.banned) {
            const ok = await confirmDialog({ title: `Ban ${u.name}?`, text: `They are logged out, can't log in again, and their ${u.bots === 1 ? 'bot is' : `${u.bots} bots are`} stopped. You can unban them later.`, ok: 'Ban' });
            if (!ok) return;
          }
          try {
            const res = await api(`/api/admin/users/${u.id}`, { banned: !u.banned });
            Object.assign(u, res.user);
            renderUsers();
            toast(u.banned ? `${u.name} is banned` : `${u.name} can log in again`);
          } catch (err) { toast(err.message, true); }
        },
      });
    return h('tr', { className: u.banned ? 'is-banned' : '' },
      h('td', {}, h('div', { className: 'cell-user' },
        h('img', { src: u.avatar, alt: '', loading: 'lazy' }),
        h('div', {}, h('b', {}, u.name, u.banned && h('span', { className: 'tag tag-bad', textContent: 'Banned' })), h('small', { textContent: `@${u.username} · ${u.id}` })))),
      h('td', { textContent: date(u.createdAt) }),
      h('td', { textContent: ago(u.lastLogin) }),
      h('td', { textContent: String(u.bots) }),
      h('td', {}, limitInput),
      h('td', { className: 'cell-actions' }, ban));
  }));
}
$('users-search').oninput = renderUsers;

// ---------- bots ----------
const STATUS_NAMES = { online: 'Online', starting: 'Starting', stopped: 'Stopped', error: 'Error' };
async function loadBots() {
  try {
    botsList = (await api('/api/admin/bots')).bots;
    renderBots();
  } catch (err) { toast(err.message, true); }
}
async function botAction(bot, action) {
  if (action === 'remove') {
    const ok = await confirmDialog({ title: `Remove ${bot.name}?`, text: `The bot goes offline and is deleted from ${bot.owner.name}'s account. Its Discord application stays as it is.`, ok: 'Remove' });
    if (!ok) return;
  }
  try {
    botsList = (await api(`/api/admin/bots/${bot.id}/${action}`, {})).bots;
    renderBots();
    toast({ start: `${bot.name} is starting`, stop: `${bot.name} stopped`, remove: `${bot.name} removed` }[action]);
  } catch (err) { toast(err.message, true); }
}
function renderBots() {
  const q = $('bots-search').value.trim().toLowerCase();
  const list = botsList.filter((b) => !q || `${b.name} ${b.owner.name} ${b.owner.id} ${b.appId} ${b.id}`.toLowerCase().includes(q));
  $('bots-count').textContent = `${botsList.length} ${botsList.length === 1 ? 'bot' : 'bots'}`;
  if (!list.length) {
    $('bots-rows').replaceChildren(h('tr', {}, h('td', { colSpan: 6, className: 'table-empty', textContent: q ? 'No bot matches that search.' : 'Nobody has added a bot yet.' })));
    return;
  }
  $('bots-rows').replaceChildren(...list.map((b) => {
    const running = b.status === 'online' || b.status === 'starting';
    return h('tr', {},
      h('td', {}, h('div', { className: 'cell-user' },
        h('img', { src: b.avatar || '/favicon.svg', alt: '', loading: 'lazy' }),
        h('div', {}, h('b', { textContent: b.name }), h('small', { textContent: `App ${b.appId}` })))),
      h('td', {}, h('div', { className: 'cell-stack' }, h('span', { textContent: b.owner.name ?? 'Unknown' }), h('small', { textContent: b.owner.id }))),
      h('td', {}, h('span', { className: 'cell-status', title: b.error ?? '' }, h('span', { className: `dot ${b.status}` }), STATUS_NAMES[b.status] ?? b.status), b.error && h('small', { className: 'cell-error', textContent: b.error })),
      h('td', { textContent: running ? String(b.servers) : '–' }),
      h('td', { textContent: date(b.createdAt) }),
      h('td', { className: 'cell-actions' },
        h('button', { type: 'button', className: 'btn btn-line btn-sm', onclick: () => botAction(b, running ? 'stop' : 'start') }, svg('power'), running ? 'Stop' : 'Start'),
        h('button', { type: 'button', className: 'icon-btn icon-btn-danger', title: 'Remove bot', ariaLabel: `Remove ${b.name}`, onclick: () => botAction(b, 'remove') }, svg('trash'))));
  }));
}
$('bots-search').oninput = renderBots;

// ---------- updates ----------
let updateStatus = null;
let updatePoll = null;
// The running one-click update: { step, to } with step download, restart or done
let install = null;

const INSTALL_STEPS = [
  ['download', (v) => `Downloading ${v}`],
  ['restart', () => 'Restarting Notalo'],
  ['done', (v) => `Updated to ${v}`],
];

function setInstallStep(step) {
  if (!install || install.step === step) return;
  install.step = step;
  renderUpdate();
}

// The steps of an update in progress, each marked done, active or waiting
function installSteps() {
  const at = INSTALL_STEPS.findIndex(([key]) => key === install.step);
  const finished = install.step === 'done';
  return h('ol', { className: 'up-steps', ariaLive: 'polite' },
    ...INSTALL_STEPS.map(([key, label], i) => {
      const done = i < at || finished;
      const li = h('li', { className: done ? 'is-done' : i === at ? 'is-active' : '' },
        h('span', { className: 'up-step-mark', ariaHidden: 'true' }, done ? svg('check', 'ic') : ''),
        h('span', { textContent: label(install.to) }));
      if (i === at && !finished) li.setAttribute('aria-current', 'step');
      return li;
    }));
}

// Turns the release notes (Markdown) into safe text blocks: headings, lists and paragraphs
function renderNotes(md) {
  const out = [];
  let list = null;
  const inline = (text) => {
    const node = h('span');
    const clean = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s*\(\[?[0-9a-f]{7,}\]?.*?\)\s*$/i, '');
    for (const part of clean.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
      if (/^\*\*.+\*\*$/.test(part)) node.append(h('b', { textContent: part.slice(2, -2) }));
      else if (/^`.+`$/.test(part)) node.append(h('code', { textContent: part.slice(1, -1) }));
      else if (part) node.append(part);
    }
    return node;
  };
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const item = line.match(/^[*-]\s+(.*)$/);
    if (item) {
      if (!list) out.push((list = h('ul')));
      list.append(h('li', {}, inline(item[1])));
      continue;
    }
    list = null;
    const head = line.match(/^#{1,6}\s+(.*)$/);
    if (head) out.push(h('h4', {}, inline(head[1])));
    else if (line) out.push(h('p', {}, inline(line)));
  }
  return out;
}

const HISTORY_SHOWN = 5;
let historyAll = false;

// Every published release, newest first, with the installed and newer ones marked
function renderHistory(u) {
  const history = u.history ?? [];
  $('up-history').hidden = !history.length;
  const shown = historyAll ? history : history.slice(0, HISTORY_SHOWN);
  $('up-history-list').replaceChildren(...shown.map((r) => {
    const cmp = compareVersions(r.version, u.current);
    const tag = cmp === 0 ? h('span', { className: 'up-tag is-current', textContent: 'Installed' })
      : cmp > 0 ? h('span', { className: 'up-tag is-new', textContent: 'New' }) : null;
    // The first heading repeats the version and date shown beside it
    const notes = r.notes.replace(/^\s*#{1,6}\s*\[?\d+\.\d+\.\d+.*\n/, '').trim();
    return h('article', { className: 'up-release' },
      h('header', { className: 'up-release-head' },
        h('h4', {}, h('a', { href: r.url, target: '_blank', rel: 'noopener', textContent: r.version }), tag),
        h('p', { textContent: date(r.publishedAt) })),
      h('div', { className: 'release-notes' }, ...(notes ? renderNotes(notes) : [h('p', { className: 'up-release-empty', textContent: 'No notes for this release.' })])));
  }));
  const more = $('up-history-more');
  more.hidden = historyAll || history.length <= HISTORY_SHOWN;
  more.textContent = `Show ${history.length - HISTORY_SHOWN} older releases`;
}

// Same rule as the server: "1.10.0" is newer than "1.9.0"
function compareVersions(a, b) {
  const parse = (v) => String(v).split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

async function loadUpdate(force = false) {
  $('up-check').disabled = true;
  try {
    updateStatus = await api(`/api/admin/update${force ? '?refresh' : ''}`);
    renderUpdate();
    // The page was reloaded while an update runs: keep following it
    if (install && !updatePoll) waitForRestart(updateStatus.current);
    if (force) toast(updateStatus.updateAvailable ? `Version ${updateStatus.release.version} is available` : 'You are up to date');
  } catch (err) {
    $('up-card').replaceChildren(h('div', { className: 'up-hero is-error' },
      h('p', { className: 'up-status' }, h('span', { className: 'up-dot' }), 'Could not check for updates'),
      h('p', { className: 'up-sub', textContent: err.message })));
  } finally {
    $('up-check').disabled = false;
  }
}

function renderUpdate() {
  const u = updateStatus;
  if (!u) return;
  $('update-dot').hidden = !u.updateAvailable;
  // Without Docker, Notalo runs from a git checkout
  const manual = u.docker ? 'docker compose pull && docker compose up -d' : 'git pull && npm install && npm start';
  const command = h('div', { className: 'cmd-box' },
    h('code', { textContent: manual }),
    h('button', {
      type: 'button', className: 'btn btn-ghost btn-sm',
      onclick: () => navigator.clipboard.writeText(manual).then(() => toast('Copied')),
    }, 'Copy'));

  // A reload during an update still shows it, from the server's note
  if (!install && u.updating && u.release) install = { step: 'download', to: u.release.version };
  const busy = Boolean(install);
  const state = busy ? 'busy' : u.updateAvailable ? 'new' : u.release ? 'ok' : 'none';
  const status = { busy: install?.step === 'done' ? 'Update installed' : 'Installing update', new: 'Update available', ok: 'Up to date', none: 'No releases yet' }[state];

  // The version is the centrepiece: one number when current, "old > new" when there is an update
  const version = h('p', { className: 'up-version' });
  if (state === 'new' || (busy && u.release)) {
    version.append(h('span', { className: 'up-from', textContent: u.current }), svg('chevron', 'ic up-arrow'), h('span', { textContent: u.release.version }));
  } else {
    version.append(h('span', { textContent: u.current }));
  }

  let sub;
  let extra = null;
  if (busy) {
    sub = install.step === 'done'
      ? 'This page reloads in a moment.'
      : 'Keep this page open: it follows the update and reloads by itself. Music stops for a moment while Notalo restarts.';
    extra = installSteps();
  } else if (state === 'new') {
    sub = `Released ${date(u.release.publishedAt)}. You are on ${u.current}.`;
    extra = u.canInstall
      ? h('div', { className: 'up-actions' },
        h('button', { type: 'button', className: 'btn btn-light', onclick: installUpdate }, svg('rotate'), `Update to ${u.release.version}`),
        h('a', { className: 'btn btn-quiet', href: u.release.url, target: '_blank', rel: 'noopener', textContent: 'View on GitHub' }))
      : h('div', { className: 'up-manual' },
        h('p', { textContent: u.docker ? 'One-click updates need Watchtower (see the Docker section of the README). Until then, run this next to your docker-compose.yml:' : 'One-click updates work when Notalo runs with Docker. To update this copy, stop Notalo and run this in its folder:' }),
        command);
  } else if (state === 'ok') {
    sub = `The installed version is the newest release, published ${date(u.release.publishedAt)}.`;
  } else {
    sub = `${u.repo} has not published a release yet.`;
    if (u.maybePrivate) extra = h('p', { className: 'up-hint', textContent: 'If the repository is private, GitHub only shows its releases with a token. Set UPDATE_GITHUB_TOKEN in .env to a token that can read the repository.' });
  }

  const fact = (label, value) => h('div', {}, h('dt', { textContent: label }), h('dd', {}, value));
  $('up-card').replaceChildren(
    h('div', { className: `up-hero is-${state}` },
      h('p', { className: 'up-status' }, h('span', { className: 'up-dot' }), status),
      version,
      h('p', { className: 'up-sub', textContent: sub }),
      extra,
      busy && install.step !== 'done' ? h('div', { className: 'up-progress', role: 'progressbar', ariaLabel: 'Installing update' }) : null),
    h('dl', { className: 'up-facts' },
      fact('Repository', h('a', { href: `https://github.com/${u.repo}/releases`, target: '_blank', rel: 'noopener', textContent: u.repo })),
      fact('One-click updates', u.canInstall ? 'Watchtower' : 'Off'),
      fact('Last checked', u.checkedAt ? ago(u.checkedAt) : '–')));

  renderHistory(u);
}

async function installUpdate() {
  const from = updateStatus.current;
  const to = updateStatus.release.version;
  const ok = await confirmDialog({ title: `Update to ${to}?`, text: 'The site and all bots restart once the new version is downloaded. Music that is playing stops for a moment.', ok: 'Update now' });
  if (!ok) return;
  install = { step: 'download', to };
  renderUpdate();
  try {
    await api('/api/admin/update', {});
  } catch (err) {
    // Watchtower often stops Notalo before it can answer: a dropped connection means the restart began
    if (!(err instanceof TypeError)) {
      install = null;
      renderUpdate();
      return toast(err.message, true);
    }
    setInstallStep('restart');
  }
  waitForRestart(from);
}

// Asks the server for its version until the new one answers
function waitForRestart(oldVersion) {
  clearInterval(updatePoll);
  const started = Date.now();
  updatePoll = setInterval(async () => {
    try {
      const res = await fetch('/api/admin/system', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const s = await res.json();
      if (s.version !== oldVersion) {
        clearInterval(updatePoll);
        updatePoll = null;
        if (install) install.to = s.version;
        setInstallStep('done');
        setTimeout(() => location.reload(), 2000);
        return;
      }
    } catch {
      // No answer, or the proxy's error page: Notalo is restarting
      setInstallStep('restart');
    }
    if (Date.now() - started > 10 * 60_000) {
      clearInterval(updatePoll);
      updatePoll = null;
      install = null;
      renderUpdate();
      toast('The update is taking long. Check the Watchtower logs.', true);
    }
  }, 2000);
}
$('up-check').onclick = () => loadUpdate(true);
$('up-history-more').onclick = () => { historyAll = true; renderHistory(updateStatus); };

// ---------- navigation ----------
function show(next) {
  tab = TABS.includes(next) ? next : 'overview';
  for (const t of TABS) $(`view-${t}`).hidden = t !== tab;
  for (const a of document.querySelectorAll('#admin-nav a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${document.querySelector(`#admin-nav a[data-tab="${tab}"] span:not(.add-icon)`).textContent} | Admin`;

  // The preview moves into whichever editor is open
  const slot = $(`view-${tab}`).querySelector('[data-preview]');
  $('preview').hidden = !slot;
  if (slot) {
    slot.append($('preview'));
    loadPreview();
  }

  clearInterval(overviewTimer);
  if (tab === 'overview') {
    loadOverview();
    overviewTimer = setInterval(() => { if (!document.hidden) loadOverview(); }, 8000);
  }
  if (tab === 'users') loadUsers();
  if (tab === 'bots') loadBots();
  if (tab === 'updates' && !updateStatus) loadUpdate();
  else if (tab === 'updates') renderUpdate();
  document.querySelector('.main').scrollTop = 0;
  scrollTo(0, 0);
}
addEventListener('hashchange', () => show(location.hash.slice(1)));

$('logout').onclick = async () => {
  await api('/api/logout', {}).catch(() => {});
  location.href = '/';
};

// ---------- start ----------
(async () => {
  try {
    const [meRes, siteRes] = await Promise.all([api('/api/me'), api('/api/admin/site')]);
    $('user-avatar').src = meRes.user.avatar;
    $('user-name').textContent = meRes.user.name;
    ({ schema, envLimit } = siteRes);
    saved = siteRes.site;
    draft = clone(saved);
    renderForms();
    show(location.hash.slice(1) || 'overview');
    // Quietly look for a new version so the menu can show a dot
    if (tab !== 'updates') loadUpdate().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
})();
