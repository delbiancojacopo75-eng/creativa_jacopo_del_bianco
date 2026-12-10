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
  'Ghiera':      [0, 0, -0.045],
  'Vite M3x12':  [0, 0, -0.07]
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

  // INQUADRATURA "A PROVA DI GIRO": misuro la punta più lontana dal centro di rotazione
  // (raggio della sfera che contiene BIMO). Se la sfera sta nel riquadro, BIMO ci sta
  // in qualunque posizione lo giri, chiuso o esploso.
  function radiusFor(exploded) {
    const now = parts.map(p => p.obj.position.clone());
    parts.forEach(p => p.obj.position.copy(exploded ? p.to : p.from));
    const keepP = floater.position.clone(), keepR = floater.rotation.clone(), keepS = spin.quaternion.clone();
    floater.position.set(0, 0, 0); floater.rotation.set(0, 0, 0); spin.quaternion.identity();
    floater.updateMatrixWorld(true);
    let r = 0;
    const v = new THREE.Vector3();
    holder.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) r = Math.max(r, v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).length());
    });
    parts.forEach((p, i) => p.obj.position.copy(now[i]));
    floater.position.copy(keepP); floater.rotation.copy(keepR); spin.quaternion.copy(keepS);
    floater.updateMatrixWorld(true);
    return r;
  }
  const radius = [radiusFor(false), radiusFor(true)];
  function distFor(exploded) {
    const r = radius[exploded ? 1 : 0] * MARGIN;
    const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    return Math.max((r + FLOAT) / Math.sin(vHalf), r / Math.sin(hHalf));
  }
  camera.position.set(0, 0, distFor(false));
  camera.lookAt(0, 0, 0);

  // posizione di partenza: in piedi, di tre quarti
  spin.quaternion.setFromEuler(new THREE.Euler(0, -0.55, 0));

  // TRASCINAMENTO 3D ("arcball"): il punto che afferri resta sotto il mouse.
  // Prendi il piede e lo alzi → BIMO si ribalta seguendo la mano; vai veloce → gira veloce.
  // Quando lasci, continua il lancio, rallenta morbido e resta in quella posizione,
  // sempre fluttuando e girando piano attorno all'asse verticale.
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  const IDLE = 0.25;                         // giro lento da solo (radianti al secondo)
  const UP = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const spinVel = new THREE.Vector3();       // velocità del lancio: asse × radianti al secondo
  let drag = null, idleK = 1;                // idleK: quanto pesa il giro lento (0 → 1 dopo il lancio)

  // punto sulla sfera virtuale sotto il puntatore (fuori dalla sfera scivola sul bordo)
  function onBall(e) {
    const r = canvas.getBoundingClientRect();
    const R = Math.min(r.width, r.height) * 0.5;
    const x = (e.clientX - r.left - r.width / 2) / R;
    const y = -(e.clientY - r.top - r.height / 2) / R;
    const d2 = x * x + y * y;
    // dentro: sfera; fuori: iperbole (passaggio continuo, niente scatti ai bordi)
    const z = d2 <= 0.5 ? Math.sqrt(1 - d2) : 0.5 / Math.sqrt(d2);
    return new THREE.Vector3(x, y, z).normalize();
  }
  canvas.addEventListener('pointerdown', e => {
    drag = { p: onBall(e), t: performance.now() };
    spinVel.set(0, 0, 0);
    idleK = 0;
    canvas.setPointerCapture(e.pointerId);
    viewer.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const now = performance.now();
    const p = onBall(e);
    q.setFromUnitVectors(drag.p, p);
    spin.quaternion.premultiply(q);
    // velocità del gesto (ammorbidita) per l'inerzia
    const angle = drag.p.angleTo(p);
    if (angle > 1e-5) {
      const axis = new THREE.Vector3().crossVectors(drag.p, p).normalize();
      const dt = Math.max(8, now - drag.t) / 1000;
      spinVel.multiplyScalar(0.5).addScaledVector(axis, (angle / dt) * 0.5);
    }
    drag.p = p; drag.t = now;
  });
  const release = () => {
    if (!drag) return;
    if (performance.now() - drag.t > 80) spinVel.set(0, 0, 0);   // mouse fermo prima di lasciare: niente lancio
    drag = null;
    viewer.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // 6. scelte del pannello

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
  setColor(coverMats, '#55575a');
  paint(bodyMats, false);
  paint(coverMats, false);
  setColor(accMats, '#ff5100');
  paint(accMats, false);

  const panel = document.querySelector('.bimo3d__panel');
  const select = (btn) => {
    const group = btn.closest('.bimo3d__group');
    group.querySelectorAll('button').forEach(b => b.classList.toggle('is-selected', b === btn));
    group.querySelector('.bimo3d__value').textContent = btn.dataset.name;
  };

  panel.querySelectorAll('[data-color]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    const mats = { corpo: bodyMats, cover: coverMats, accessori: accMats }[btn.closest('.bimo3d__group').dataset.group];
    setColor(mats, btn.dataset.color);
    paint(mats, btn.dataset.metal === '1');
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
    if (!drag && !reduceMotion) {
      // il lancio continua e si spegne morbido
      const w = spinVel.length();
      if (w > 1e-4) {
        q.setFromAxisAngle(spinVel.clone().divideScalar(w), w * dt);
        spin.quaternion.premultiply(q);
        spinVel.multiplyScalar(Math.pow(0.06, dt));
      }
      // intanto riprende piano il giro lento attorno all'asse verticale
      idleK = Math.min(1, idleK + dt * 0.6);
      q.setFromAxisAngle(UP, IDLE * idleK * idleK * dt);
      spin.quaternion.premultiply(q);
    }
    if (zoomFly) {
      zoomFly.t = Math.min(1, zoomFly.t + dt / 0.9);
      const e = 1 - Math.pow(1 - zoomFly.t, 3);
      // allontano subito (prima che le parti si aprano), avvicino con calma
      camera.position.z = zoomFly.from + (zoomFly.to - zoomFly.from) * (zoomFly.to > zoomFly.from ? Math.min(1, e * 1.6) : e);
      if (zoomFly.t >= 1) zoomFly = null;
    }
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
    zoomFly = null;
    camera.position.z = distFor(explodeTarget === 1);
  };
  // il visore cambia misura solo con la finestra: BIMO si ridimensiona in proporzione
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
