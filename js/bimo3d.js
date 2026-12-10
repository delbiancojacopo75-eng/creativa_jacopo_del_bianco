// bimo3d.js – il visore 3D di BIMO (Three.js)
// Script normale (non "module"): Three.js arriva con import() dall'importmap,
// così il visore funziona anche aprendo index.html con doppio clic.
// Il modello fluttua e gira piano; si trascina per girarlo, si cambia colore, finitura,
// vista e visualizzazione. Parte solo quando la sezione si avvicina allo schermo
// e si ferma quando esce, così il resto del sito resta leggero.
//
// MODELLO: models/bimo.glb (compresso con meshopt, da 11,7 MB a circa 0,6 MB).
// Le parti si riconoscono dal nome dell'oggetto in Blender:
//  - "Corpo"       (davanti) → gruppo Corpo
//  - "Cover retro" (dietro)  → gruppo Cover
// Tutto il resto (orologio, antenna, rotella, ghiera, vite) tiene i suoi colori.
// "Esploso" allontana le parti lungo i loro assi di montaggio.
// Se il file manca, il visore mostra un segnaposto semplice costruito qui sotto.

const MODEL_URL = 'models/bimo.glb';

// aperto con doppio clic dal Mac (file://) il browser blocca la lettura del .glb:
// allora carico la sua copia dentro models/bimo-data.js
function localModel() {
  return new Promise((resolve, reject) => {
    if (window.BIMO_GLB) return resolve(window.BIMO_GLB);
    const s = document.createElement('script');
    s.src = 'models/bimo-data.js';
    s.onload = () => resolve(window.BIMO_GLB);
    s.onerror = reject;
    document.head.appendChild(s);
  });
}
// spostamento di ogni parte nell'esploso, in metri (il pezzo è alto 16 cm)
const EXPLODE = {
  'Cover retro': [0, 0, -0.035],
  'Orologio':    [0, 0, 0.04],
  'Antenna':     [0, 0.022, 0],
  'Puntale':     [0, 0.036, 0],
  'Rotella':     [0.03, 0, 0],
  'Ghiera':      [0, -0.012, -0.045],
  'Vite M3x12':  [0, -0.012, -0.07]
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
  const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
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
  // "actor" porta le animazioni al tocco (scossa, salto, piroetta), sopra al fluttuare
  const actor = new THREE.Group();
  floater.add(actor);
  actor.add(holder);

  // ombra morbida sotto il pezzo (si allarga e schiarisce quando sale)
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(0,0,0,0.35)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, 0.8),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -HEIGHT / 2 - 0.22;
  scene.add(shadow);

  // 5. controlli: si può solo girare attorno a BIMO (niente zoom, la rotella fa scorrere la pagina)
  const START = new THREE.Vector3(2.4, 0.7, 4.0);
  camera.position.copy(START);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  // si gira attorno a BIMO ma non da sotto né da sopra a picco
  controls.minPolarAngle = THREE.MathUtils.degToRad(55);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(108);
  // su telefono lo scorrimento verticale resta alla pagina, il trascinamento orizzontale gira BIMO
  renderer.domElement.style.touchAction = 'pan-y';

  // INQUADRATURA FISSA: la camera sta alla distanza a cui BIMO (con ombra, fluttuare e salti)
  // riempie il riquadro restando intero, da qualunque lato lo giri.
  const JUMP = 0.32;   // altezza del salto
  function frameFor(exploded) {
    const now = parts.map(p => p.obj.position.clone());
    parts.forEach(p => p.obj.position.copy(exploded ? p.to : p.from));
    const keepPos = floater.position.clone(), keepRot = floater.rotation.clone();
    floater.position.set(0, 0, 0);
    floater.rotation.set(0, 0, 0);
    floater.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    parts.forEach((p, i) => p.obj.position.copy(now[i]));
    floater.position.copy(keepPos);
    floater.rotation.copy(keepRot);
    box.expandByPoint(new THREE.Vector3(0, shadow.position.y - 0.05, 0));   // l'ombra sotto
    box.max.y += JUMP + 0.05;                                             // spazio sopra per il salto
    const size = box.getSize(new THREE.Vector3());
    const target = box.getCenter(new THREE.Vector3());
    const h = (size.y / 2 + 0.1) * 1.06;                            // + il fluttuare e lo schiacciarsi
    const r = Math.max(Math.hypot(size.x / 2, size.z / 2), 0.55);   // ingombro mentre gira (ombra compresa)
    const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const minD = (Math.max(h / Math.tan(vHalf), r / Math.tan(hHalf)) + r * 0.6) * 1.01;
    return { target, minD };
  }

  const first = frameFor(false);
  controls.target.copy(first.target);
  controls.enableZoom = false;
  camera.position.copy(START).normalize().multiplyScalar(first.minD).add(first.target);

  // TOCCO: ogni tocco su BIMO fa partire un'animazione diversa (a turno), lunga 3 secondi.
  // Mentre un'animazione è in corso gli altri tocchi non contano.
  const ANIM_TIME = 3;
  const ANIMS = ['scossa', 'salto', 'piroetta'];
  let animIndex = 0, anim = null;   // anim = { name, t }
  const raycaster = new THREE.Raycaster();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, time: performance.now() }; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.time < 450;
    down = null;
    if (moved > 6 || !quick || anim || reduceMotion) return;   // era un trascinamento, o sta già ballando
    const r = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.intersectObject(holder, true).length) return;   // tocco a vuoto
    anim = { name: ANIMS[animIndex], t: 0 };
    animIndex = (animIndex + 1) % ANIMS.length;
  });
  // il puntatore diventa una manina sopra BIMO
  renderer.domElement.addEventListener('pointermove', e => {
    if (down) return;
    const r = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    renderer.domElement.style.cursor = raycaster.intersectObject(holder, true).length ? 'pointer' : '';
  });

  // le tre animazioni: p va da 0 a 1 in 3 secondi; tutte partono e finiscono da ferme
  function playAnim(name, p) {
    const fade = Math.sin(Math.PI * Math.min(1, p * 1.15));        // entra e si spegne morbida
    actor.position.set(0, 0, 0);
    actor.rotation.set(0, 0, 0);
    actor.scale.set(1, 1, 1);
    if (name === 'scossa') {
      // si agita a destra e sinistra, allegro, sempre più piano
      const k = Math.pow(1 - p, 1.4);
      actor.rotation.z = Math.sin(p * Math.PI * 2 * 7) * 0.16 * k;
      actor.position.x = Math.sin(p * Math.PI * 2 * 7 + 0.6) * 0.05 * k;
      actor.position.y = Math.abs(Math.sin(p * Math.PI * 2 * 3.5)) * 0.06 * k;
    } else if (name === 'salto') {
      // si schiaccia, salta, atterra schiacciandosi, rimbalza piano
      const hops = [[0.08, 0.42, 1], [0.5, 0.75, 0.45]];             // inizio, fine, altezza
      let y = 0, sq = 0;
      if (p < 0.08) sq = -Math.sin(p / 0.08 * Math.PI) * 0.12;        // carica
      hops.forEach(([s, e2, hgt]) => {
        if (p >= s && p <= e2) { const q = (p - s) / (e2 - s); y = Math.sin(q * Math.PI) * JUMP * hgt; sq = Math.sin(q * Math.PI) * 0.06 * hgt; }
        if (p > e2 && p < e2 + 0.06) sq = -Math.sin((p - e2) / 0.06 * Math.PI) * 0.1 * hgt;   // atterraggio
      });
      actor.position.y = y;
      actor.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
      actor.rotation.z = Math.sin(p * Math.PI * 2) * 0.05 * (1 - p);
    } else if (name === 'piroetta') {
      // sale un poco, fa un giro su se stesso e un inchino, poi torna giù
      const e = p < 0.6 ? 0.5 - Math.cos((p / 0.6) * Math.PI) / 2 : 1;
      actor.rotation.y = e * Math.PI * 2;
      actor.position.y = Math.sin(Math.min(1, p / 0.6) * Math.PI) * JUMP * 0.5;
      if (p > 0.6) actor.rotation.x = Math.sin((p - 0.6) / 0.4 * Math.PI) * 0.18;   // inchino
    }
    return fade;
  }

  // 6. scelte del pannello
  let view = 'libera';

  // finitura sempre opaca; l'Alluminio (solo cover) è metallo satinato
  function paint(mats, isMetal) {
    mats.forEach(m => {
      m.metalness = isMetal ? 1 : 0;
      m.envMapIntensity = isMetal ? 1 : 0.55;
      m.roughness = isMetal ? 0.35 : 0.72;
      m.clearcoat = 0;
      m.needsUpdate = true;
    });
  }
  const setColor = (mats, hex) => mats.forEach(m => m.color.set(hex));
  setColor(bodyMats, '#f2f1ec');
  setColor(coverMats, '#b4b6b3');
  paint(bodyMats, false);
  paint(coverMats, false);

  const panel = document.querySelector('.bimo3d__panel');
  const select = (btn) => {
    const group = btn.closest('.bimo3d__group');
    group.querySelectorAll('button').forEach(b => b.classList.toggle('is-selected', b === btn));
    group.querySelector('.bimo3d__value').textContent = btn.dataset.name;
  };

  panel.querySelectorAll('[data-color]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    const mats = btn.closest('.bimo3d__group').dataset.group === 'cover' ? coverMats : bodyMats;
    setColor(mats, btn.dataset.color);
    paint(mats, btn.dataset.metal === '1');
  }));
  // esploso: le parti scivolano lungo i loro assi; la camera si allontana un po' per farle stare
  let explode = 0, explodeTarget = 0;
  panel.querySelectorAll('[data-explode]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    explodeTarget = btn.dataset.explode === '1' ? 1 : 0;
    // inquadro tutto il pezzo nella posizione finale e aggiorno lo zoom massimo
    const f = frameFor(explodeTarget);
    const newTarget = f.target;
    const d = f.minD;
    const dir = camera.position.clone().sub(controls.target).normalize();
    fly = { from: camera.position.clone(), to: dir.multiplyScalar(d).add(newTarget),
            fromTarget: controls.target.clone(), toTarget: newTarget, fromRot: floater.rotation.y, toRot: floater.rotation.y, t: 0 };
  }));

  // viste: la camera scivola nella posizione scelta
  const dist = () => camera.position.distanceTo(controls.target);
  const VIEWS = {
    fronte: d => new THREE.Vector3(0, 0.15, d),
    lato:   d => new THREE.Vector3(d, 0.15, 0),
    retro:  d => new THREE.Vector3(0, 0.15, -d),
    libera: d => START.clone().normalize().multiplyScalar(d)
  };
  let fly = null;
  panel.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    view = btn.dataset.view;
    const to = VIEWS[view](dist()).add(controls.target);
    // nelle viste fisse il pezzo torna dritto, così fronte è davvero il fronte
    fly = { from: camera.position.clone(), to, fromRot: floater.rotation.y,
            toRot: view === 'libera' ? floater.rotation.y : Math.round(floater.rotation.y / (Math.PI * 2)) * Math.PI * 2,
            t: 0 };
  }));
  // se l'utente trascina, la vista torna "Libera"
  controls.addEventListener('start', () => {
    fly = null;
    if (view !== 'libera') {
      view = 'libera';
      select(panel.querySelector('[data-view="libera"]'));
    }
  });

  // 7. animazione: fluttua sempre, gira da solo solo nella vista Libera
  const clock = new THREE.Clock();
  let visible = true;
  let dragging = false;
  controls.addEventListener('start', () => { dragging = true; });
  controls.addEventListener('end', () => { dragging = false; });

  function frame() {
    if (!visible) return;
    requestAnimationFrame(frame);
    const dt = clock.getDelta();
    const t = clock.elapsedTime;
    if (!reduceMotion) {
      floater.position.y = Math.sin(t * 1.1) * 0.08;
      floater.rotation.z = Math.sin(t * 0.7) * 0.03;
      floater.scale.set(1, 1, 1);
      if (view === 'libera' && !dragging && !fly) floater.rotation.y += dt * 0.25;
      const k = 1 - (floater.position.y + 0.08) * 1.2;
      shadow.scale.setScalar(0.9 + (1 - k) * 0.25);
      shadow.material.opacity = 0.7 + k * 0.3;
    }
    if (anim) {
      anim.t += dt;
      playAnim(anim.name, Math.min(1, anim.t / ANIM_TIME));
      if (anim.t >= ANIM_TIME) { anim = null; actor.position.set(0, 0, 0); actor.rotation.set(0, 0, 0); actor.scale.set(1, 1, 1); }
      // l'ombra segue il salto
      const lift = actor.position.y;
      shadow.scale.multiplyScalar(1 - lift * 0.5);
      shadow.material.opacity *= 1 - lift * 0.9;
    }
    if (explode !== explodeTarget) {
      explode += (explodeTarget - explode) * Math.min(1, dt * 5);
      if (Math.abs(explodeTarget - explode) < 0.001) explode = explodeTarget;
      const e = explode * explode * (3 - 2 * explode);   // partenza e arrivo morbidi
      parts.forEach(p => p.obj.position.lerpVectors(p.from, p.to, e));
    }
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / 0.9);
      const e = 1 - Math.pow(1 - fly.t, 3);
      camera.position.lerpVectors(fly.from, fly.to, e);
      if (fly.toTarget) controls.target.lerpVectors(fly.fromTarget, fly.toTarget, e);
      floater.rotation.y = fly.fromRot + (fly.toRot - fly.fromRot) * e;
      if (fly.t >= 1) fly = null;
    }
    controls.update();
    renderer.render(scene, camera);
  }

  // il disegno si ferma quando BIMO è fuori dallo schermo
  new IntersectionObserver(([e]) => {
    const was = visible;
    visible = e.isIntersecting;
    if (visible && !was) { clock.getDelta(); frame(); }
  }).observe(viewer);

  const resize = () => {
    camera.aspect = viewer.clientWidth / viewer.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(viewer.clientWidth, viewer.clientHeight);
    // la distanza si adatta al nuovo riquadro, così BIMO resta grande e intero
    if (!fly) {
      const f = frameFor(explodeTarget === 1);
      const dir = camera.position.clone().sub(controls.target).normalize();
      controls.target.copy(f.target);
      camera.position.copy(dir.multiplyScalar(f.minD).add(f.target));
    }
  };
  // il visore cambia misura con la finestra e quando l'header entra o esce
  new ResizeObserver(resize).observe(viewer);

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
