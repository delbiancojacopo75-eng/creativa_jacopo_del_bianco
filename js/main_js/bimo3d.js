// bimo3d.js – il visore 3D di BIMO (Three.js)
// Script normale (non "module"): Three.js arriva con import() dall'importmap,
// così il visore funziona anche aprendo index.html con doppio clic.
// Il modello è grande e fluttua; si trascina per girarlo in ogni direzione, si cambiano colori e montaggio. Parte solo quando la sezione si avvicina allo schermo
// e si ferma quando esce, così il resto del sito resta leggero.
//
// MODELLO: models/bimo.glb (compresso con meshopt, da 11,7 MB a circa 0,6 MB).
// Le parti si riconoscono dal nome dell'oggetto in Blender:
//  - "Corpo"       (davanti) → gruppo Corpo
//  - "Cover retro" (dietro)  → gruppo Cover
// Tutto il resto (orologio, antenna, rotella, ghiera, vite) tiene i suoi colori.
// "Esploso" allontana le parti lungo i loro assi di montaggio.
// Se il file manca, il visore mostra un segnaposto semplice costruito qui sotto.

const MODEL_URL = 'assets/models/bimo.glb';

// aperto con doppio clic dal Mac (file://) il browser blocca la lettura del .glb:
// allora carico la sua copia dentro models/bimo-data.js
function localModel() {
  return new Promise((resolve, reject) => {
    if (window.BIMO_GLB) return resolve(window.BIMO_GLB);
    const s = document.createElement('script');
    s.src = 'assets/models/bimo-data.js';
    s.onload = () => resolve(window.BIMO_GLB);
    s.onerror = reject;
    document.head.appendChild(s);
  });
}
// spostamento di ogni parte nell'esploso, in metri (il pezzo è alto 16 cm)
const EXPLODE = {
  // il corpo va avanti, la cover indietro: l'Apple Watch resta in mezzo, fra i due
  'Corpo':       [0, 0, 0.035],
  'Cover retro': [0, 0, -0.035],
  'Orologio':    [0, 0, 0],
  // antenna, puntale e rotella sono montati sul corpo: vanno avanti con lui
  'Antenna':     [0, 0.022, 0.035],
  'Puntale':     [0, 0.036, 0.035],
  'Rotella':     [0.03, 0, 0.035],
  // ghiera e vite stanno dietro la cover: escono lungo il loro foro
  'Ghiera':      [0, 0, -0.06],
  'Vite M3x12':  [0, 0, -0.085]
};

const viewer = document.getElementById('bimo-viewer');

if (viewer) {
  // carico Three.js solo quando BIMO sta per entrare nello schermo
  const startIO = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) {
      startIO.disconnect();
      init().catch(err => {
        console.error(err);
        viewer.querySelector('.bimo3d__loading').textContent = 'Il modello 3D non si è caricato.';
      });
    }
  }, { rootMargin: '600px 0px' });
  startIO.observe(viewer);
}

async function init() {
  const THREE = await import('three');
  const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 1. scena, camera, renderer
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, viewer.clientWidth / viewer.clientHeight, 0.05, 100);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(viewer.clientWidth, viewer.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  viewer.appendChild(renderer.domElement);

  // 2. luce: uno studio finto per i riflessi + un faretto morbido dall'alto a destra
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 5, 4);
  scene.add(key);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xe8e2d8, 0.4));

  // 3. il modello: dentro "floater", che fluttua
  const floater = new THREE.Group();
  scene.add(floater);

  // corpo e cover prendono un materiale loro (fisico, per la finitura lucida)
  const bodyMats = [];
  const coverMats = [];
  const accMats = [];      // accessori: puntale, rotella, ghiera
  const antennaMats = [];  // asta dell'antenna
  const parts = [];        // per l'esploso: { obj, from, to }
  let model;
  const own = (mesh, list) => {
    const old = mesh.material;
    const m = new THREE.MeshPhysicalMaterial({ color: old.color ? old.color.clone() : 0xffffff });
    mesh.material = m;
    list.push(m);
  };
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const url = location.protocol === 'file:' ? await localModel() : MODEL_URL;
    const gltf = await loader.loadAsync(url);
    model = gltf.scene;
    model.updateMatrixWorld(true);
    const found = [];
    model.traverse(o => found.push(o));
    found.forEach(o => {
      // Three.js trasforma gli spazi dei nomi in "_" ("Cover retro" → "Cover_retro")
      const name = o.name.replace(/_/g, ' ');
      if (o.isMesh && name === 'Corpo') own(o, bodyMats);
      if (o.isMesh && name === 'Cover retro') own(o, coverMats);
      if (o.isMesh && ['Puntale', 'Rotella', 'Ghiera'].includes(name)) own(o, accMats);
      if (o.isMesh && name === 'Antenna') own(o, antennaMats);
      if (EXPLODE[name]) {
        // calcolo dove deve arrivare la parte, nelle coordinate del suo genitore
        const start = o.getWorldPosition(new THREE.Vector3());
        const end = start.clone().add(new THREE.Vector3(...EXPLODE[name]));
        parts.push({ obj: o, from: o.position.clone(), to: o.parent.worldToLocal(end) });
      }
    });
  } catch (e) {
    model = buildPlaceholder(THREE, RoundedBoxGeometry, bodyMats);
  }

  // porto il modello al centro e a una grandezza standard (alto circa 2)
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.sub(center);
  const holder = new THREE.Group();
  holder.add(model);
  const HEIGHT = 2.3;   // il pezzo, alto e stretto, riempie il visore
  holder.scale.setScalar(HEIGHT / Math.max(size.x, size.y, size.z));
  floater.add(holder);

  // "spin" porta la rotazione data dall'utente: BIMO gira su se stesso in ogni direzione
  const spin = new THREE.Group();
  floater.remove(holder);
  spin.add(holder);
  floater.add(spin);

  // 5. camera ferma davanti; si gira BIMO, non la camera (niente zoom, la rotella fa scorrere la pagina)
  const FLOAT = 0.08;   // quanto sale e scende fluttuando
  const MARGIN = 1.03;  // un filo d'aria attorno

  // INQUADRATURA: BIMO gira su se stesso in ogni direzione e si inclina al massimo di 30°.
  // Per ogni punto di BIMO (raccolto per fasce di altezza) provo tutte le posizioni possibili
  // e trovo la distanza minima della camera a cui resta tutto dentro il riquadro:
  // così è il più grande possibile senza mai uscire.
  const PITCH_LIM = THREE.MathUtils.degToRad(30);
  function pointsFor(exploded) {
    const now = parts.map(p => p.obj.position.clone());
    parts.forEach(p => p.obj.position.copy(exploded ? p.to : p.from));
    const keepP = floater.position.clone(), keepR = floater.rotation.clone(), keepS = spin.quaternion.clone();
    floater.position.set(0, 0, 0); floater.rotation.set(0, 0, 0); spin.quaternion.identity();
    floater.updateMatrixWorld(true);
    const bins = new Map();
    const v = new THREE.Vector3();
    holder.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        const rho = Math.hypot(v.x, v.z), key = Math.round(v.y * 100);
        const b = bins.get(key);
        if (!b) bins.set(key, [v.y, rho]);
        else if (rho > b[1]) { b[0] = v.y; b[1] = rho; }
      }
    });
    parts.forEach((p, i) => p.obj.position.copy(now[i]));
    floater.position.copy(keepP); floater.rotation.copy(keepR); spin.quaternion.copy(keepS);
    floater.updateMatrixWorld(true);
    return [...bins.values()];
  }
  const shape = [pointsFor(false), pointsFor(true)];
  const SIN = [], COS = [];
  for (let i = 0; i < 36; i++) { SIN.push(Math.sin(i / 36 * Math.PI * 2)); COS.push(Math.cos(i / 36 * Math.PI * 2)); }
  const TILTS = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map(f => f * PITCH_LIM);
  function distFor(exploded) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const tanH = tanV * camera.aspect;
    let d = 0;
    for (const [y, rho] of shape[exploded ? 1 : 0]) {
      // un filo in più di raggio copre gli spigoli fra un campione e l'altro
      const r = rho * 1.01;
      for (const th of TILTS) {
        const ct = Math.cos(th), st = Math.sin(th);
        for (let i = 0; i < 36; i++) {
          const x = r * COS[i], z = r * SIN[i];
          const y2 = y * ct - z * st, z2 = y * st + z * ct;
          d = Math.max(d, z2 + (Math.abs(y2) + FLOAT) * MARGIN / tanV, z2 + Math.abs(x) * MARGIN / tanH);
        }
      }
    }
    return d;
  }
  camera.position.set(0, 0, distFor(false));
  camera.lookAt(0, 0, 0);

  // ROTAZIONE PENSATA PER ESSERE FACILE
  //  - destra/sinistra: BIMO gira su se stesso, lento e preciso (serve un bel gesto per un giro intero)
  //  - su/giù: si inclina al massimo di 30° avanti o indietro, mai sottosopra;
  //    quando lasci torna dritto da solo, piano
  //  - BIMO insegue il mouse morbido; il lancio è breve, poi si ferma dove l'hai lasciato
  //  - dopo un paio di secondi fermo riprende a girare piano da solo
  const canvas = renderer.domElement;
  // su telefono il dito in verticale fa scorrere la pagina, in orizzontale gira B-MO
  canvas.style.touchAction = 'pan-y';
  const YAW_PX = 0.0055;                      // radianti per pixel in orizzontale (≈ 1150 px per un giro)
  const PITCH_PX = 0.0035;                    // in verticale ancora più dolce
  const PITCH_MAX = PITCH_LIM;
  const IDLE = 0.18;                          // giro lento da solo (radianti al secondo)
  const MAX_FLING = 3;                        // il lancio non supera mezzo giro al secondo
  let yaw = -0.55, pitch = 0;                 // dove BIMO sta andando (parte di tre quarti)
  let showYaw = yaw, showPitch = 0;           // dove BIMO è adesso (insegue morbido)
  let velYaw = 0, drag = null, idleK = 1, quiet = 0;
  const qY = new THREE.Quaternion(), qX = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0);
  function place() {
    qY.setFromAxisAngle(UP, showYaw);
    qX.setFromAxisAngle(RIGHT, showPitch);
    spin.quaternion.copy(qX).multiply(qY);   // prima gira su se stesso, poi si inclina verso di te
  }
  place();

  canvas.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY, t: performance.now(), v: 0 };
    velYaw = 0; idleK = 0; quiet = 0;
    canvas.setPointerCapture(e.pointerId);
    viewer.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const now = performance.now();
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    yaw += dx * YAW_PX;
    pitch = THREE.MathUtils.clamp(pitch + dy * PITCH_PX, -PITCH_MAX, PITCH_MAX);
    const dt = Math.max(8, now - drag.t) / 1000;
    drag.v = drag.v * 0.6 + (dx * YAW_PX / dt) * 0.4;   // velocità del gesto, ammorbidita
    drag.x = e.clientX; drag.y = e.clientY; drag.t = now;
  });
  const release = () => {
    if (!drag) return;
    const still = performance.now() - drag.t > 80;      // mouse fermo prima di lasciare: niente lancio
    velYaw = still ? 0 : THREE.MathUtils.clamp(drag.v, -MAX_FLING, MAX_FLING);
    drag = null;
    viewer.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // 6. scelte del pannello

  // finitura sempre opaca
  function paint(mats) {
    mats.forEach(m => {
      m.metalness = 0;
      m.envMapIntensity = 0.55;
      m.roughness = 0.72;
      m.clearcoat = 0;
      m.needsUpdate = true;
    });
  }
  const MATS = { corpo: bodyMats, cover: coverMats, antenna: antennaMats, accessori: accMats };
  Object.values(MATS).forEach(paint);
  // alcuni colori nel 3D escono più chiari per la luce: li scurisco un po' così somigliano al campione
  const RENDER = { '#18c3ba': '#009a92' };
  const setColor = (key, hex) => MATS[key].forEach(m => m.color.set(RENDER[hex] || hex));

  // i tre modelli pronti; poi ogni parte si può cambiare a piacere
  const PRESETS = {
    x: { corpo: '#f2f1ec', cover: '#55575a', antenna: '#55575a', accessori: '#ff5100' },   // Classic
    y: { corpo: '#1c1c1c', cover: '#f2f1ec', antenna: '#1c1c1c', accessori: '#18c3ba' },   // London
    p: { corpo: '#55575a', cover: '#1c1c1c', antenna: '#1c1c1c', accessori: '#ee98ad' }    // Singapore
  };

  const panel = document.querySelector('.bimo3d__panel');
  const select = (btn) => {
    const group = btn.closest('.bimo3d__group');
    group.querySelectorAll('button').forEach(b => b.classList.toggle('is-selected', b === btn));
    group.querySelector('.bimo3d__value').textContent = btn.dataset.name;
  };
  const groupOf = key => document.querySelector(`.bimo3d__group[data-group="${key}"]`);   // i colori possono stare nel pop-up

  // il campo "Modello" dice Classic / London / Singapore se i colori coincidono, altrimenti "Personalizzato"
  function updateModel() {
    const now = {};
    Object.keys(MATS).forEach(k => { now[k] = groupOf(k).querySelector('.is-selected').dataset.color; });
    const match = Object.keys(PRESETS).find(id => Object.keys(MATS).every(k => PRESETS[id][k] === now[k]));
    const g = groupOf('modello');
    g.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('is-selected', b.dataset.preset === match));
    g.querySelector('.bimo3d__value').textContent = match ? g.querySelector(`[data-preset="${match}"]`).dataset.name : 'Personalizzato';
  }

  function applyPreset(id) {
    Object.entries(PRESETS[id]).forEach(([k, hex]) => {
      setColor(k, hex);
      select(groupOf(k).querySelector(`[data-color="${hex}"]`));
    });
    updateModel();
  }
  applyPreset('x');

  panel.querySelectorAll('[data-preset]').forEach(btn => btn.addEventListener('click', () => applyPreset(btn.dataset.preset)));
  panel.querySelectorAll('[data-color]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    setColor(btn.closest('.bimo3d__group').dataset.group, btn.dataset.color);
    updateModel();
  }));
  // esploso: le parti scivolano lungo i loro assi; la camera si allontana quanto serve
  let explode = 0, explodeTarget = 0, zoomFly = null;
  panel.querySelectorAll('[data-explode]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    explodeTarget = btn.dataset.explode === '1' ? 1 : 0;
    zoomFly = { from: camera.position.z, to: distFor(explodeTarget === 1), t: 0 };
  }));

  // 7. animazione: fluttua sempre; gira solo quando lo trascini
  const clock = new THREE.Clock();
  let visible = true;

  function frame() {
    if (!visible) return;
    requestAnimationFrame(frame);
    const dt = clock.getDelta();
    const t = clock.elapsedTime;
    if (!reduceMotion) {
      floater.position.y = Math.sin(t * 1.1) * FLOAT;
      floater.rotation.z = Math.sin(t * 0.7) * 0.03;
      floater.scale.set(1, 1, 1);
    }
    if (explode !== explodeTarget) {
      explode += (explodeTarget - explode) * Math.min(1, dt * 5);
      if (Math.abs(explodeTarget - explode) < 0.001) explode = explodeTarget;
      const e = explode * explode * (3 - 2 * explode);   // partenza e arrivo morbidi
      parts.forEach(p => p.obj.position.lerpVectors(p.from, p.to, e));
    }
    if (!drag) {
      // lancio breve: rallenta in fretta e si ferma dove l'hai lasciato
      yaw += velYaw * dt;
      velYaw *= Math.pow(0.03, dt);
      if (Math.abs(velYaw) < 0.02) velYaw = 0;
      // torna dritto piano
      pitch *= Math.pow(0.25, dt);
      // dopo 2 secondi fermo riprende il giro lento, con dolcezza
      quiet += dt;
      if (!reduceMotion && quiet > 2) {
        idleK = Math.min(1, idleK + dt * 0.5);
        yaw += IDLE * idleK * idleK * dt;
      }
    }
    // BIMO insegue la posizione voluta: morbido, senza ritardo fastidioso
    const k = 1 - Math.pow(0.002, dt);
    showYaw += (yaw - showYaw) * k;
    showPitch += (pitch - showPitch) * k;
    place();
    if (zoomFly) {
      zoomFly.t = Math.min(1, zoomFly.t + dt / 0.9);
      const e = 1 - Math.pow(1 - zoomFly.t, 3);
      // allontano subito (prima che le parti si aprano), avvicino con calma
      camera.position.z = zoomFly.from + (zoomFly.to - zoomFly.from) * (zoomFly.to > zoomFly.from ? Math.min(1, e * 1.6) : e);
      if (zoomFly.t >= 1) zoomFly = null;
    }
    renderer.render(scene, camera);
  }

  // il disegno si ferma quando BIMO è fuori dallo schermo (non mentre è aperta la personalizzazione)
  let sheetOpen = false;
  new IntersectionObserver(([e]) => {
    const was = visible;
    visible = e.isIntersecting || sheetOpen;
    if (visible && !was) { clock.getDelta(); frame(); }
  }).observe(viewer);

  // "host" è il riquadro dove sta il 3D: di solito il visore grande, nel pop-up quello piccolo
  let host = viewer;
  const resize = () => {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
    // la distanza si adatta al nuovo riquadro, così BIMO resta grande e intero
    zoomFly = null;
    camera.position.z = distFor(explodeTarget === 1);
  };
  // il visore cambia misura solo con la finestra: BIMO si ridimensiona in proporzione
  const ro = new ResizeObserver(resize);
  ro.observe(viewer);

  // TELEFONO: "Personalizza il tuo BIMO" apre un pop-up con un BIMO più piccolo e tutti i colori.
  // È lo stesso BIMO: il 3D si sposta nel pop-up e, chiuso, torna grande nella pagina con i colori scelti.
  const sheet = document.getElementById('bimo-sheet');
  const openBtn = document.querySelector('.bimo3d__open');
  const custom = document.getElementById('bimo-custom');
  if (sheet && openBtn && custom) {
    const sheetViewer = sheet.querySelector('.bimo-sheet__viewer');
    const sheetBody = sheet.querySelector('.bimo-sheet__body');
    const customHome = custom.parentNode, customNext = custom.nextSibling;
    ro.observe(sheetViewer);
    const moveTo = (el) => { host = el; el.appendChild(canvas); resize(); };
    openBtn.addEventListener('click', () => {
      sheetOpen = true;
      if (!visible) { visible = true; clock.getDelta(); frame(); }
      sheetBody.appendChild(custom);
      if (typeof sheet.showModal === 'function') sheet.showModal(); else sheet.setAttribute('open', '');
      document.body.classList.add('has-lightbox');
      moveTo(sheetViewer);
    });
    const close = () => { if (sheet.open) { sheet.close ? sheet.close() : sheet.removeAttribute('open'); } };
    sheet.querySelectorAll('[data-sheet-close]').forEach(b => b.addEventListener('click', close));
    sheet.addEventListener('click', e => { if (e.target === sheet) close(); });   // tocco fuori dal riquadro
    sheet.addEventListener('close', () => {
      sheetOpen = false;
      customHome.insertBefore(custom, customNext);
      document.body.classList.remove('has-lightbox');
      moveTo(viewer);
      openBtn.focus({ preventScroll: true });
    });
  }

  viewer.classList.add('is-ready');
  frame();
}

// SEGNAPOSTO: forma semplice di walkie-talkie finché non arriva il .glb
function buildPlaceholder(THREE, RoundedBoxGeometry, bodyMats) {
  const g = new THREE.Group();
  const body = new THREE.MeshPhysicalMaterial({ name: 'scocca', color: '#ff5100' });
  bodyMats.push(body);
  const dark = new THREE.MeshPhysicalMaterial({ color: '#0d0d0d', roughness: 0.08, clearcoat: 1 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#c9cbce', metalness: 1, roughness: 0.3 });

  // guscio
  g.add(new THREE.Mesh(new RoundedBoxGeometry(1, 1.7, 0.5, 6, 0.16), body));
  // Apple Watch (schermo) nella parte alta del fronte
  const watch = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.78, 0.08, 6, 0.14), dark);
  watch.position.set(0, 0.36, 0.24);
  g.add(watch);
  // griglia dell'altoparlante
  for (let i = 0; i < 4; i++) {
    const slot = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.045, 0.04, 2, 0.02), dark);
    slot.position.set(0, -0.28 - i * 0.11, 0.25);
    g.add(slot);
  }
  // rotellina sul fianco destro
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 48), metalMat);
  wheel.rotation.z = Math.PI / 2;
  wheel.position.set(0.53, 0.3, 0);
  g.add(wheel);
  for (let i = 0; i < 24; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.03), metalMat);
    const a = (i / 24) * Math.PI * 2;
    rib.position.set(0.53, 0.3 + Math.sin(a) * 0.205, Math.cos(a) * 0.205);
    rib.rotation.x = -a;
    g.add(rib);
  }
  // antenna
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.42, 24), dark);
  antenna.position.set(-0.3, 1.04, 0);
  g.add(antenna);
  return g;
}
