// Menu hamburger: apre/chiude il menu su mobile
const header = document.querySelector('.header');
const burger = document.querySelector('.header__burger');

function setMenu(open) {
  header.classList.toggle('is-open', open);
  burger.setAttribute('aria-expanded', open);
  burger.setAttribute('aria-label', open ? 'Chiudi il menu' : 'Apri il menu');
}

burger.addEventListener('click', () => setMenu(!header.classList.contains('is-open')));

// ---------- Header: sparisce scorrendo in giù, riappare (con un filo d'ombra) scorrendo in su ----------
let lastY = window.scrollY;
let ticking = false;
function updateHeader() {
  const y = window.scrollY;
  const h = header.offsetHeight;
  const dy = y - lastY;
  if (header.classList.contains('is-open')) { header.classList.remove('is-hidden'); }
  else if (y <= h) { header.classList.remove('is-hidden'); }          // in cima resta sempre visibile
  else if (dy > 4) { header.classList.add('is-hidden'); }             // giù: esce
  else if (dy < -4) { header.classList.remove('is-hidden'); }         // su: rientra
  header.classList.toggle('is-raised', y > 2);
  if (Math.abs(dy) > 4) lastY = y;
  ticking = false;
}
window.addEventListener('scroll', () => { if (!ticking) { requestAnimationFrame(updateHeader); ticking = true; } }, { passive: true });
updateHeader();

// voci del menu: andando in giù l'header sparisce, quindi la sezione arriva in cima;
// andando in su l'header ricompare, quindi la sezione si ferma sotto di lui
document.querySelectorAll('a[href^="#"], a[href^="index.html#"]').forEach(a => {
  const id = a.getAttribute('href').split('#')[1];
  const target = id && document.getElementById(id);
  if (!target || target.tagName === 'DIALOG') return;
  a.addEventListener('click', e => {
    e.preventDefault();
    const top = target.getBoundingClientRect().top + window.scrollY;
    const goingUp = top < window.scrollY;
    window.scrollTo({ top: goingUp ? top - header.offsetHeight : top, behavior: 'smooth' });
    history.replaceState(null, '', `#${id}`);
  });
});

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

  // My work: ogni voce parte quando entra davvero nello schermo (IntersectionObserver),
  // una dopo l'altra da sinistra; quando la sezione esce del tutto si ricaricano
  const work = document.querySelector('.work');
  if (work) {
    const items = [...work.querySelectorAll('.work__list li')];
    items.forEach(li => li.classList.add('is-pending'));
    // le voci in attesa sono spostate fuori a sinistra (e tagliate dalla sezione), quindi
    // l'IntersectionObserver controlla la sezione, e mentre è a schermo guardo l'altezza di ogni voce
    let active = false, raf = 0, prevY = window.scrollY, goingUp = false;
    const check = () => {
      raf = 0;
      let n = 0;
      // scendendo partono dalla prima voce in giù, risalendo dall'ultima verso l'alto
      (goingUp ? [...items].reverse() : items).forEach(li => {
        if (!li.classList.contains('is-pending')) return;
        const r = li.getBoundingClientRect();
        if (r.top < innerHeight * 0.9 && r.bottom > 0) {
          li.style.setProperty('--delay', `${n * 0.12}s`);   // le voci che entrano insieme partono sfalsate
          n++;
          li.classList.remove('is-pending');
        }
      });
    };
    const onScroll = () => {
      const y = window.scrollY;
      if (y !== prevY) { goingUp = y < prevY; prevY = y; }   // direzione dell'ultimo scorrimento
      if (active && !raf) raf = requestAnimationFrame(check);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    new IntersectionObserver(([e]) => { active = e.isIntersecting; if (active) onScroll(); }).observe(work);
    watch(work, () => {}, () => items.forEach(li => { li.style.removeProperty('--delay'); li.classList.add('is-pending'); }), 0);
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

// ---------- Form contatti: il messaggio arriva direttamente nella mia email ----------
// Il sito è statico (GitHub Pages), quindi l'invio passa da splitforms, un servizio che riceve
// il form e lo inoltra alla mia email. Chi scrive resta sul sito: niente app di posta, niente pagine nuove.
const FORM_ENDPOINT = 'https://splitforms.com/api/submit';
const FORM_KEY = 'fb75f24ca65b4e6cbb1d523dc05a0bcd';   // chiave pubblica del form (si può tenere nel sito)
const formLoadedAt = Date.now();                        // splitforms lo usa contro i bot
const form = document.getElementById('contact-form');
if (form) {
  const send = form.querySelector('.contact__send');
  const status = form.querySelector('.contact__status');
  const sendLabel = send.textContent;
  const say = (text, kind) => { status.textContent = text; status.dataset.kind = kind || ''; };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    let ok = true;
    form.querySelectorAll('[required]').forEach(input => {
      const bad = input.type === 'checkbox' ? !input.checked : (!input.value.trim() || (input.type === 'email' && !input.checkValidity()));
      input.closest('.field').classList.toggle('is-error', bad);
      if (bad) ok = false;
    });
    if (!ok) return;
    if (form.elements.botcheck && form.elements.botcheck.checked) return;   // compilato da un bot

    const d = new FormData(form);
    const nome = `${d.get('nome')} ${d.get('cognome')}`.trim();
    // aperto come file dal computer (file://) l'invio non parte: serve il sito online
    if (location.protocol === 'file:') {
      say('Da qui non può partire: il form funziona solo sul sito online.', 'error');
      return;
    }
    send.disabled = true;
    send.classList.add('is-sending');   // al posto della scritta gira una rotellina
    send.setAttribute('aria-label', 'Invio in corso');
    say('');
    try {
      const res = await fetch(FORM_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: FORM_KEY,
          subject: `Nuovo messaggio dal portfolio — ${nome}`,
          name: nome,
          email: d.get('email'),
          message: d.get('messaggio'),
          botcheck: '',
          form_loaded_at: formLoadedAt
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success !== true) throw new Error(data.message || 'invio non riuscito');
      send.classList.remove('is-sending');
      send.removeAttribute('aria-label');
      form.reset();
      msg.style.height = '';
      send.textContent = 'Inviato ✓';
      say('Grazie! Messaggio arrivato, ti rispondo al più presto.', 'ok');
      setTimeout(() => { send.textContent = sendLabel; send.disabled = false; }, 4000);
    } catch (err) {
      send.classList.remove('is-sending');
      send.removeAttribute('aria-label');
      send.textContent = sendLabel;
      send.disabled = false;
      say('Il messaggio non è partito. Riprova tra poco o scrivimi via email.', 'error');
    }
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
    input.addEventListener('input', () => { const f = input.closest('.field'); if (f) f.classList.remove('is-error'); });
  });
}

// ---------- Lightbox privacy: si apre dal consenso del form invece di cambiare pagina ----------
const lightbox = document.getElementById('privacy-lightbox');
const lbLink = document.querySelector('.js-privacy-lightbox');
if (lightbox && lbLink) {
  const hasDialog = typeof lightbox.showModal === 'function';
  const close = () => {
    if (hasDialog) lightbox.close();
    else { lightbox.removeAttribute('open'); lightbox.dispatchEvent(new Event('close')); }
  };
  lbLink.addEventListener('click', e => {
    e.preventDefault();           // il clic sul link non spunta la casella
    if (hasDialog) lightbox.showModal(); else lightbox.setAttribute('open', '');
    document.body.classList.add('has-lightbox');
    lightbox.querySelector('.lightbox__box').scrollTop = 0;
  });
  lightbox.addEventListener('close', () => { document.body.classList.remove('has-lightbox'); lbLink.focus(); });
  lightbox.querySelector('.lightbox__close').addEventListener('click', close);
  // "Ho letto" chiude e spunta il consenso
  lightbox.querySelector('.lightbox__ok').addEventListener('click', () => {
    const box = form && form.querySelector('input[name="privacy"]');
    if (box) { box.checked = true; box.closest('.field').classList.remove('is-error'); }
    close();
  });
  // clic sullo sfondo scuro: chiude
  lightbox.addEventListener('click', e => { if (e.target === lightbox) close(); });
}


// GALLERIE SU TELEFONO (Yooou, Come back to earth, Tornanza)
// Sotto i 992px (breakpoint lg) le immagini stanno una alla volta. Sotto l'immagine c'è una barra:
// freccia indietro · pallini · freccia avanti. Ogni 2 secondi passa da sola alla successiva
// (dall'ultima ricomincia) e il pallino attivo si riempie come una barretta per far capire
// che sta per arrivare la prossima. Se tocchi, l'automatico si ferma un attimo e poi riparte.
const SLIDE_TIME = 2000;
document.querySelectorAll('.pair--slider').forEach(track => {
  const mq = window.matchMedia('(max-width: 991.98px)');   // breakpoint lg di Bootstrap
  const imgs = [...track.querySelectorAll('img')];
  if (imgs.length < 2) return;

  const wrap = document.createElement('div');
  wrap.className = 'slider';
  wrap.style.setProperty('--slide-time', SLIDE_TIME + 'ms');
  track.parentNode.insertBefore(wrap, track);
  wrap.appendChild(track);
  const bar = document.createElement('div');
  bar.className = 'slider__bar';
  wrap.appendChild(bar);
  const arrow = (dir, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `slider__arrow slider__arrow--${dir}`;
    b.setAttribute('aria-label', label);
    b.innerHTML = '<span></span><span></span>';
    return b;
  };
  const prev = arrow('prev', 'Immagine precedente');
  const next = arrow('next', 'Immagine successiva');
  const dots = document.createElement('div');
  dots.className = 'slider__dots';
  dots.innerHTML = imgs.map((_, i) => `<button type="button" aria-label="Immagine ${i + 1} di ${imgs.length}"></button>`).join('');
  bar.append(prev, dots, next);

  let index = 0, timer = null, pausedUntil = 0, onScreen = false;
  const panel = track.closest('.project__media')?.querySelector('.project__panel');
  const canPlay = () => mq.matches && onScreen && !reduceMotion && !document.hidden
    && performance.now() >= pausedUntil && !(panel && panel.classList.contains('is-open'));

  const paint = () => {
    prev.classList.toggle('is-hidden', index === 0);
    next.classList.toggle('is-hidden', index === imgs.length - 1);
    [...dots.children].forEach((d, i) => {
      d.classList.toggle('is-on', i === index);
      d.setAttribute('aria-current', i === index ? 'true' : 'false');
    });
    // la barretta riparte da zero a ogni immagine
    wrap.classList.remove('is-playing');
    if (canPlay()) { void wrap.offsetWidth; wrap.classList.add('is-playing'); }
  };
  const go = (i, smooth = true) => {
    index = (i + imgs.length) % imgs.length;
    track.scrollTo({ left: index * track.clientWidth, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
    paint();
    restart();
  };
  // il conto alla rovescia riparte a ogni cambio, così la barretta e il cambio vanno a tempo
  function restart() {
    clearTimeout(timer);
    if (!mq.matches || !onScreen) return;
    const pause = pausedUntil - performance.now();
    if (pause > 0) {   // dopo un tocco aspetto, poi la barretta riparte e dopo 2 s cambia
      timer = setTimeout(() => { paint(); restart(); }, pause);
      return;
    }
    timer = setTimeout(() => { if (canPlay()) go(index + 1); else { paint(); restart(); } }, SLIDE_TIME);
  }

  let raf = 0;
  track.addEventListener('scroll', () => {   // scorrendo col dito aggiorno frecce e pallini
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (i !== index) { index = i; paint(); restart(); }
    });
  }, { passive: true });

  const hold = () => { pausedUntil = performance.now() + 5000; wrap.classList.remove('is-playing'); restart(); };
  prev.addEventListener('click', () => { hold(); go(index - 1); });
  next.addEventListener('click', () => { hold(); go(index + 1); });
  [...dots.children].forEach((d, i) => d.addEventListener('click', () => { hold(); go(i); }));
  track.addEventListener('touchstart', hold, { passive: true });
  track.addEventListener('pointerdown', hold, { passive: true });

  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    if (onScreen) { paint(); restart(); } else { clearTimeout(timer); wrap.classList.remove('is-playing'); }
  }, { threshold: 0.6 }).observe(wrap);

  mq.addEventListener('change', () => { track.scrollLeft = 0; index = 0; paint(); restart(); });
  window.addEventListener('resize', () => { if (mq.matches) track.scrollLeft = index * track.clientWidth; });
  paint();
});

// ---------- About e Contatti: entrate con dissolvenza e testi da sinistra (si ripetono ogni volta) ----------
if (!reduceMotion && 'IntersectionObserver' in window) {
  const enterAnim = (sel, setup, threshold) => {
    const sec = document.querySelector(sel);
    if (!sec) return;
    setup(sec);
    sec.classList.add('is-pending');
    watch(sec, () => { void sec.offsetWidth; setTimeout(() => sec.classList.remove('is-pending'), 60); },
               () => sec.classList.add('is-pending'), threshold);
  };
  // About: la foto si accende piano, poi i paragrafi si "riempiono" da sinistra uno dopo l'altro
  enterAnim('.about', sec => {
    // spezzo ogni paragrafo nelle sue righe reali (come vanno a capo sullo schermo), così entrano una alla volta
    const paras = [...sec.querySelectorAll('.about__text p')];
    const originals = paras.map(p => p.innerHTML);
    const split = () => {
      let n = 0;
      paras.forEach((p, k) => {
        p.innerHTML = originals[k];
        const words = [];
        [...p.childNodes].forEach(node => {
          if (node.nodeType === 3) {
            node.textContent.split(/\s+/).filter(Boolean).forEach(w => {
              const s = document.createElement('span'); s.textContent = w + ' '; words.push(s);
            });
          } else if (node.nodeName === 'BR' && getComputedStyle(node).display !== 'none') {
            words.push('BR');
          }
        });
        p.textContent = '';
        words.forEach(w => p.appendChild(w === 'BR' ? document.createElement('br') : w));
        const lines = []; let top = null, cur = null;
        [...p.childNodes].forEach(el => {
          if (el.nodeName === 'BR') { top = null; return; }
          if (top === null || Math.abs(el.offsetTop - top) > 4) { cur = []; lines.push(cur); top = el.offsetTop; }
          cur.push(el.textContent);
        });
        p.textContent = '';
        lines.forEach(l => {
          const s = document.createElement('span');
          s.className = 'about__line'; s.style.setProperty('--l', n++);
          s.textContent = l.join('').trim();
          p.appendChild(s);
        });
      });
    };
    split();
    document.fonts && document.fonts.ready.then(split);
    let w = innerWidth, t;
    addEventListener('resize', () => { if (innerWidth === w) return; w = innerWidth; clearTimeout(t); t = setTimeout(split, 150); });
  }, 0.25);
  // Contatti: dissolvenza della foto, titolo e payoff che salgono, contatti da sinistra, form che compare
  enterAnim('.contact', sec => {
    sec.querySelectorAll('.contact__links li').forEach((li, i) => li.style.setProperty('--i', i));
    [...sec.querySelectorAll('.contact__form > *')].filter(el => !el.matches('.contact__honey'))
      .forEach((el, i) => el.style.setProperty('--i', i));
  }, 0.3);
  // Footer: scritte da sinistra con dissolvenza, poi il volto
  enterAnim('.footer', sec => {
    [...sec.querySelectorAll('.footer__site, .footer__legal li, .footer__nav a')].forEach((el, i) => el.style.setProperty('--i', i));
  }, 0.3);
}

// ---------- Volto del footer: al clic (o Invio) si ferma e fa l'occhiolino ----------
const volto = document.querySelector('.footer__logo');
if (volto) {
  let t;
  const wink = () => {
    clearTimeout(t);
    volto.classList.add('is-winking');
    t = setTimeout(() => volto.classList.remove('is-winking'), 320);
  };
  volto.addEventListener('click', wink);
  volto.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); wink(); } });
}
