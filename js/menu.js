// Menu hamburger: apre/chiude il menu su mobile
const header = document.querySelector('.header');
const burger = document.querySelector('.header__burger');

function setMenu(open) {
  header.classList.toggle('is-open', open);
  burger.setAttribute('aria-expanded', open);
  burger.setAttribute('aria-label', open ? 'Chiudi il menu' : 'Apri il menu');
}

burger.addEventListener('click', () => setMenu(!header.classList.contains('is-open')));

// chiude il menu quando si clicca una voce
document.querySelectorAll('.header__nav a').forEach(link => {
  link.addEventListener('click', () => setMenu(false));
});

// Progetti: il "+" apre/chiude la descrizione sopra la prima immagine
document.querySelectorAll('.project__toggle').forEach(btn => {
  const panel = document.getElementById(btn.getAttribute('aria-controls'));
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', open);
    btn.setAttribute('aria-label', open ? 'Chiudi descrizione' : 'Mostra descrizione');
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', !open);
  });
});

// ---------- Animazioni all'arrivo nelle sezioni (si ripetono ogni volta) ----------
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// chiama enter() quando l'elemento entra nello schermo e leave() quando ne esce del tutto
function watch(el, enter, leave, threshold = 0.35) {
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting && e.intersectionRatio >= threshold) enter();
      else if (!e.isIntersecting) leave();
    });
  }, { threshold: [0, threshold] });
  io.observe(el);
}

if (!reduceMotion && 'IntersectionObserver' in window) {
  // Intro: le righe della frase entrano una dopo l'altra da sinistra
  const intro = document.querySelector('.intro');
  if (intro) {
    intro.classList.add('is-pending');
    watch(intro, () => { void intro.offsetWidth; setTimeout(() => intro.classList.remove('is-pending'), 60); },
                 () => intro.classList.add('is-pending'), 0.4);
  }

  // My work: le voci entrano alternate da sinistra e da destra
  const work = document.querySelector('.work');
  if (work) {
    work.classList.add('is-pending');
    watch(work, () => work.classList.remove('is-pending'),
                () => work.classList.add('is-pending'), 0.25);
  }

  // Progetti: il + rotola da sinistra a destra e "disegna" il titolo
  document.querySelectorAll('.project__head').forEach(head => {
    const title = head.querySelector('.project__title');
    const plus = head.querySelector('.project__toggle');

    const measure = () => {
      // distanza tra l'inizio del titolo e la posizione finale del +
      const dist = plus.offsetLeft - title.offsetLeft;
      // rotazione realistica: la distanza percorsa diviso la circonferenza del +
      const turns = dist / (Math.PI * plus.offsetWidth);
      head.style.setProperty('--roll-x', `${-dist}px`);
      head.style.setProperty('--roll-deg', `${-turns * 360}deg`);
    };

    let state = 'pending';
    const reset = () => {
      if (state === 'pending') return;
      // se la descrizione è aperta resta così: non resetto
      if (plus.getAttribute('aria-expanded') === 'true') return;
      state = 'pending';
      head.classList.remove('is-rolling');
      measure();
      head.classList.add('is-pending');
    };
    const play = () => {
      if (state !== 'pending') return;
      state = 'rolling';
      measure();
      head.classList.remove('is-pending');
      void head.offsetWidth;           // fa ripartire l'animazione da zero
      head.classList.add('is-rolling');
    };
    plus.addEventListener('animationend', e => {
      if (e.animationName !== 'plusRoll') return;
      head.classList.remove('is-rolling');
      state = 'done';
    });

    measure();
    head.classList.add('is-pending');
    window.addEventListener('resize', () => { if (state === 'pending') measure(); });
    watch(head, play, reset, 0.6);
  });
}

// ---------- Menu: evidenzia la sezione in cui ti trovi ----------
const navLinks = [...document.querySelectorAll('.header__nav a')];
const setActive = id => navLinks.forEach(a => a.classList.toggle('is-active', a.getAttribute('href') === `#${id}`));
navLinks.forEach(a => a.addEventListener('click', () => setActive(a.getAttribute('href').slice(1))));

if ('IntersectionObserver' in window) {
  // "My work" resta attivo anche mentre scorri i progetti
  const groups = [
    ['about', ['about']],
    ['my-work', ['my-work', ...[...document.querySelectorAll('.project')].map(p => p.id)]],
    ['passion', ['passion']],
    ['contact', ['contact']],
  ];
  const owner = {};
  groups.forEach(([link, ids]) => ids.forEach(id => { owner[id] = link; }));
  const spy = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) setActive(owner[e.target.id]); });
  }, { rootMargin: '-45% 0px -54% 0px' });   // conta la sezione che passa a metà schermo
  Object.keys(owner).forEach(id => { const el = document.getElementById(id); if (el) spy.observe(el); });
  // in cima alla pagina (intro) nessuna voce è attiva
  const intro = document.querySelector('.intro');
  if (intro) new IntersectionObserver(([e]) => { if (e.isIntersecting) setActive(null); },
    { rootMargin: '-45% 0px -54% 0px' }).observe(intro);
}

// ---------- Form contatti: apre la mail già compilata ----------
const form = document.getElementById('contact-form');
if (form) {
  form.addEventListener('submit', e => {
    e.preventDefault();
    let ok = true;
    form.querySelectorAll('[required]').forEach(input => {
      const bad = input.type === 'checkbox' ? !input.checked : (!input.value.trim() || (input.type === 'email' && !input.checkValidity()));
      input.closest('.field').classList.toggle('is-error', bad);
      if (bad) ok = false;
    });
    if (!ok) return;

    const d = new FormData(form);
    const nome = `${d.get('nome')} ${d.get('cognome')}`.trim();
    const subject = `Nuovo progetto — ${nome}`;
    const body = `${d.get('messaggio')}\n\n${nome}\n${d.get('email')}`;
    window.location.href = `mailto:delbiancojacopo75@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });

  // il messaggio si allunga mentre scrivi, fino al limite fissato nel CSS
  const msg = form.querySelector('textarea');
  const grow = () => {
    msg.style.height = 'auto';
    const max = parseFloat(getComputedStyle(msg).maxHeight);
    msg.style.height = `${Math.min(msg.scrollHeight + 1, max)}px`;
    msg.style.overflowY = msg.scrollHeight + 1 > max ? 'auto' : 'hidden';
  };
  msg.addEventListener('input', grow);

  // l'errore sparisce appena si ricomincia a scrivere
  form.querySelectorAll('input, textarea').forEach(input => {
    input.addEventListener('input', () => input.closest('.field').classList.remove('is-error'));
  });
}
