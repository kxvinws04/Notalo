const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Messages after a login attempt that didn't finish
const LOGIN_NOTICES = {
  cancelled: 'Login was cancelled. Log in with Discord whenever you are ready.',
  expired: 'That login link expired. Log in with Discord again.',
  failed: 'Discord could not complete the login. Try again in a moment.',
  banned: 'This account can no longer use the site.',
  closed: 'New sign-ups are paused right now. Try again later.',
};
const reason = new URLSearchParams(location.search).get('login');
if (LOGIN_NOTICES[reason]) {
  $('notice-text').textContent = LOGIN_NOTICES[reason];
  $('notice').hidden = false;
  history.replaceState(null, '', '/');
}
$('notice-close').addEventListener('click', () => ($('notice').hidden = true));

const nav = $('nav');
addEventListener('scroll', () => nav.classList.toggle('scrolled', scrollY > 8), { passive: true });

// The preview bot takes whatever name you type
const nameInput = $('bot-name');
const renderName = () => {
  const name = nameInput.value.trim() || 'Your bot';
  $('bot-label').textContent = name;
  $('bot-initial').textContent = [...name][0].toUpperCase();
};
nameInput.addEventListener('input', renderName);
renderName();

// One sequence on load: the command types itself, then the bot answers and starts playing
const COMMAND = $('typed').dataset.text || 'blinding lights';
const DURATION = 200; // seconds in the song
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function startPlayback() {
  $('caret').hidden = true;
  $('reply').classList.add('in');
  let seconds = 37;
  const tick = () => {
    $('elapsed').textContent = fmt(seconds);
    $('progress').style.width = `${(seconds / DURATION) * 100}%`;
    seconds = seconds >= DURATION ? 0 : seconds + 1;
  };
  tick();
  if (!reduceMotion) setInterval(tick, 1000);
}

if (reduceMotion) {
  $('typed').textContent = COMMAND;
  startPlayback();
} else {
  let i = 0;
  setTimeout(function type() {
    $('typed').textContent = COMMAND.slice(0, ++i);
    if (i < COMMAND.length) setTimeout(type, 40 + Math.random() * 50);
    else setTimeout(startPlayback, 450);
  }, 350);
}


// Sections slide in once they scroll into view
const reveals = document.querySelectorAll('.reveal');
if (reduceMotion || !('IntersectionObserver' in window)) {
  reveals.forEach((n) => n.classList.add('in-view'));
} else {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in-view'); io.unobserve(e.target); }
  }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
  reveals.forEach((n) => io.observe(n));
}

// Light that follows the pointer over feature cards
document.addEventListener('pointermove', (e) => {
  const card = e.target.closest?.('.feature');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', `${e.clientX - r.left}px`);
  card.style.setProperty('--my', `${e.clientY - r.top}px`);
}, { passive: true });
