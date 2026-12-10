// bimo3d.js – il visore 3D di BIMO (Three.js)
// Script normale (non "module"): Three.js arriva con import() dall'importmap,
// così il visore funziona anche aprendo index.html con doppio clic.
// Il modello fluttua e gira piano; si trascina per girarlo, si cambia colore, finitura,
// vista e visualizzazione. Parte solo quando la sezione si avvicina allo schermo
// e si ferma quando esce, così il resto del sito resta leggero.
//
// MODELLO: models/bimo.glb (compresso con meshopt, da 11,7 MB a circa 0,6 MB).
// Le parti si riconoscono dal nome dell'oggetto in Blender:
//  - guscio  = "Corpo" e "Cover retro"        → gruppo Colore
//  - dettagli = "Ghiera", "Rotella", "Puntale" → gruppo Dettagli
// L'Apple Watch e la vite restano sempre uguali.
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
const SHELL_PARTS = ['Corpo', 'Cover retro'];
const DETAIL_PARTS = ['Ghiera', 'Rotella', 'Puntale'];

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

  // ogni parte che cambia colore prende un materiale suo (fisico, per la finitura lucida)
  const shellMats = [];    // guscio: il primo è il Corpo, il secondo la Cover retro (un filo più scura)
  const detailMats = [];
  let model;
  const own = (mesh, list) => {
    const old = mesh.material;
    const m = new THREE.MeshPhysicalMaterial({ color: old.color ? old.color.clone() : 0xffffff });
    m.userData.shade = /cover/i.test(mesh.name) ? 0.9 : 1;
    mesh.material = m;
    list.push(m);
  };
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const url = location.protocol === 'file:' ? await localModel() : MODEL_URL;
    const gltf = await loader.loadAsync(url);
    model = gltf.scene;
    model.traverse(o => {
      if (!o.isMesh) return;
      // Three.js trasforma gli spazi dei nomi in "_" ("Cover retro" → "Cover_retro")
      const name = o.name.replace(/_/g, ' ');
      if (SHELL_PARTS.includes(name)) own(o, shellMats);
      else if (DETAIL_PARTS.includes(name)) own(o, detailMats);
    });
  } catch (e) {
    model = buildPlaceholder(THREE, RoundedBoxGeometry, shellMats);
  }

  // porto il modello al centro e a una grandezza standard (alto circa 2)
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  model.position.sub(center);
  const holder = new THREE.Group();
  holder.add(model);
  const HEIGHT = 2.5;   // il pezzo, alto e stretto, occupa bene il visore
  holder.scale.setScalar(HEIGHT / Math.max(size.x, size.y, size.z));
  floater.add(holder);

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
    new THREE.PlaneGeometry(1.8, 1.1),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -HEIGHT / 2 - 0.22;
  scene.add(shadow);

  // 4. "Linee": contorni del modello al posto delle superfici
  // la mesh resta, cambia solo il materiale: una rete arancione che mostra la costruzione del pezzo
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xff5100, wireframe: true, transparent: true, opacity: 0.55 });
  const meshes = [];
  holder.traverse(o => { if (o.isMesh) meshes.push(o); });
  const originals = new Map(meshes.map(o => [o, o.material]));

  // 5. controlli: trascina per girare, rotella / due dita per avvicinarti
  const START = new THREE.Vector3(3.2, 1.4, 5.2);
  camera.position.copy(START);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 3.2;
  controls.maxDistance = 9;
  controls.target.set(0, 0, 0);
  // su telefono lo scorrimento verticale resta alla pagina, il trascinamento orizzontale gira BIMO
  renderer.domElement.style.touchAction = 'pan-y';

  // 6. scelte del pannello
  let shellMetal = false, detailMetal = false;
  let finish = 'opaca';
  let view = 'libera';

  function paint(mats, isMetal) {
    mats.forEach(m => {
      m.metalness = isMetal ? 1 : 0;
      m.envMapIntensity = isMetal ? 1 : 0.55;
      if (finish === 'lucida') {
        m.roughness = isMetal ? 0.1 : 0.18;
        m.clearcoat = 1;
        m.clearcoatRoughness = 0.04;
      } else {
        m.roughness = isMetal ? 0.38 : 0.72;
        m.clearcoat = 0;
      }
      m.needsUpdate = true;
    });
  }
  const setColor = (mats, hex) => mats.forEach(m => m.color.set(hex).multiplyScalar(m.userData.shade || 1));
  function updateMaterial() { paint(shellMats, shellMetal); paint(detailMats, detailMetal); }
  setColor(shellMats, '#f2f2ef');
  setColor(detailMats, '#ff5100');
  updateMaterial();

  const panel = document.querySelector('.bimo3d__panel');
  const select = (btn) => {
    const group = btn.closest('.bimo3d__group');
    group.querySelectorAll('button').forEach(b => b.classList.toggle('is-selected', b === btn));
    group.querySelector('.bimo3d__value').textContent = btn.dataset.name;
  };

  panel.querySelectorAll('[data-color]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    const isDetail = btn.closest('.bimo3d__group').dataset.group === 'dettagli';
    const isMetal = btn.dataset.metal === '1';
    setColor(isDetail ? detailMats : shellMats, btn.dataset.color);
    if (isDetail) detailMetal = isMetal; else shellMetal = isMetal;
    updateMaterial();
  }));
  panel.querySelectorAll('[data-finish]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    finish = btn.dataset.finish;
    updateMaterial();
  }));
  panel.querySelectorAll('[data-mode]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    const solid = btn.dataset.mode === 'solido';
    meshes.forEach(o => { o.material = solid ? originals.get(o) : lineMat; });
    shadow.visible = solid;
  }));

  // viste: la camera scivola nella posizione scelta
  const dist = () => camera.position.distanceTo(controls.target);
  const VIEWS = {
    fronte: d => new THREE.Vector3(0, 0.15, d),
    lato:   d => new THREE.Vector3(d, 0.15, 0),
    retro:  d => new THREE.Vector3(0, 0.15, -d),
    libera: () => START.clone()
  };
  let fly = null;
  panel.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
    select(btn);
    view = btn.dataset.view;
    const to = VIEWS[view](Math.max(dist(), 5));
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
      if (view === 'libera' && !dragging && !fly) floater.rotation.y += dt * 0.25;
      const k = 1 - (floater.position.y + 0.08) * 1.2;
      shadow.scale.setScalar(0.9 + (1 - k) * 0.25);
      shadow.material.opacity = 0.7 + k * 0.3;
    }
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / 0.9);
      const e = 1 - Math.pow(1 - fly.t, 3);
      camera.position.lerpVectors(fly.from, fly.to, e);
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
  };
  window.addEventListener('resize', resize);

  viewer.classList.add('is-ready');
  frame();
}

// SEGNAPOSTO: forma semplice di walkie-talkie finché non arriva il .glb
function buildPlaceholder(THREE, RoundedBoxGeometry, shellMats) {
  const g = new THREE.Group();
  const body = new THREE.MeshPhysicalMaterial({ name: 'scocca', color: '#ff5100' });
  shellMats.push(body);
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
