const SHADER_PROJECTS = [
  {
    id: 'stylecollection-shaders',
    title: 'StyleCollection: Web-Design Shaders',
    category: 'ui',
    categoryLabel: 'UI & Atmosphere',
    launchUrl: '../StyleCollection/index.html?tab=shader',
    description: '16 standalone GLSL web-design techniques overcoming CSS limits: single-shader page style atlas, Snell optical glass, SDF metaball UI, uber-BRDF procedural material lab, 13 raymarched portals, 2D global illumination, Voronoi shatter, and hyperbolic navigation.',
    tags: ['WebGL2', 'Style Atlas', 'SDF UI', 'Material Lab'],
    files: [
      { label: '01-style-atlas/script.js', path: '../StyleCollection/shaders/01-style-atlas/script.js' },
      { label: '04-procedural-materials/script.js', path: '../StyleCollection/shaders/04-procedural-materials/script.js' },
      { label: '08-raymarched-portals/script.js', path: '../StyleCollection/shaders/08-raymarched-portals/script.js' }
    ]
  },
  {
    id: 'sound-reactive',
    title: 'SoundReactive Suite & Demoscene',
    category: 'audio',
    categoryLabel: 'Audio / Demoscene',
    launchUrl: '../../Projects/SoundReactive/index.html',
    description: 'Full audio-reactive shader suite featuring shared GLSL shader definitions, real-time tunnel, ripple, workshop, and 3 demoscene visualizers (Debris, Monolith, Neo-Synapse).',
    tags: ['Audio-Reactive', 'Demoscene', 'Raymarching', 'GLSL'],
    files: [
      { label: 'shader-defs.js', path: '../../Projects/SoundReactive/shaders/shader-defs.js' },
      { label: 'debris.js', path: '../../Projects/SoundReactive/demoscene/debris/debris.js' },
      { label: 'monolith.js', path: '../../Projects/SoundReactive/demoscene/monolith/monolith.js' },
      { label: 'neo-synapse.js', path: '../../Projects/SoundReactive/demoscene/neo-synapse/neo-synapse.js' },
      { label: 'tunnel.js', path: '../../Projects/SoundReactive/tunnel/tunnel.js' }
    ]
  },
  {
    id: 'math-in-arts',
    title: 'Math in Arts: 9 GLSL Profiles',
    category: 'math',
    categoryLabel: 'Generative / Math',
    launchUrl: '../CollegeCourses/MathInArts/FinalProject/Infinity.html',
    description: 'Nine standalone GLSL fragment shader profiles exploring mathematical symmetry, infinity fields, and procedural color harmonies in Three.js.',
    tags: ['9x .glsl', 'Three.js', 'Math Art', 'Fragment Shaders'],
    files: [
      { label: 'profile1.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile1.glsl' },
      { label: 'profile2.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile2.glsl' },
      { label: 'profile3.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile3.glsl' },
      { label: 'profile4.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile4.glsl' },
      { label: 'profile5.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile5.glsl' },
      { label: 'profile6.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile6.glsl' },
      { label: 'profile7.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile7.glsl' },
      { label: 'profile8.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile8.glsl' },
      { label: 'profile9.glsl', path: '../CollegeCourses/MathInArts/FinalProject/shaders/profile9.glsl' }
    ]
  },
  {
    id: 'cyberdeck',
    title: 'Apocalypse CyberDeck Shaders',
    category: 'worlds',
    categoryLabel: 'Interactive Worlds',
    launchUrl: '../../Projects/CyberDeck/index.html',
    description: 'Five atmospheric GLSL background and field shaders powering the 3D CyberDeck hardware showcase, including alchemy, circuits, energy flow, rainbow, and mobile-optimized variants.',
    tags: ['5x .glsl', 'Three.js', 'Voxel Scene', 'HUD'],
    files: [
      { label: 'alchemy.glsl', path: '../../Projects/CyberDeck/shaders/alchemy.glsl' },
      { label: 'circuits.glsl', path: '../../Projects/CyberDeck/shaders/circuits.glsl' },
      { label: 'flow.glsl', path: '../../Projects/CyberDeck/shaders/flow.glsl' },
      { label: 'rainbow.glsl', path: '../../Projects/CyberDeck/shaders/rainbow.glsl' },
      { label: 'mobileShader.glsl', path: '../../Projects/CyberDeck/shaders/mobileShader.glsl' }
    ]
  },
  {
    id: 'djwish',
    title: 'DJ Deaf Wish: Live Stage Rig',
    category: 'audio',
    categoryLabel: 'Audio / Demoscene',
    launchUrl: '../../Work/DJwish/index.html',
    description: 'Fourteen custom Three.js shader modules driving an interactive 3D concert street and live stage rig: laser ricochets, sky shows, cymatic oasis, star rain, void tide, and holographic pyramid.',
    tags: ['14x Shader Modules', 'Live Rig', 'Lasers', 'Audio'],
    files: [
      { label: 'glow.js', path: '../../Work/DJwish/src/three/glow.js' },
      { label: 'laser-ricochet.js', path: '../../Work/DJwish/src/three/laser-ricochet.js' },
      { label: 'sky-show.js', path: '../../Work/DJwish/src/three/sky-show.js' },
      { label: 'void-tide.js', path: '../../Work/DJwish/src/three/void-tide.js' },
      { label: 'city-oasis.js', path: '../../Work/DJwish/src/three/city-oasis.js' },
      { label: 'pyramid.js', path: '../../Work/DJwish/src/three/pyramid.js' }
    ]
  },
  {
    id: 'labyrinth-library',
    title: 'Secret Library & 3D Labyrinth',
    category: 'worlds',
    categoryLabel: 'Interactive Worlds',
    launchUrl: '../../?page=labyrinth',
    description: 'Masked ASCII post-processing shaders, shared day/night uniform systems, procedural pool/rain/tree room shaders, and generative sky/well effects.',
    tags: ['Masked ASCII', 'Post-FX', 'Procedural Rooms', 'Three.js'],
    files: [
      { label: 'Labyrinth/ascii.js', path: '../../Projects/Labyrinth/ascii.js' },
      { label: 'Labyrinth/styles/index.js', path: '../../Projects/Labyrinth/styles/index.js' },
      { label: 'Labyrinth/rooms/pool.js', path: '../../Projects/Labyrinth/rooms/pool.js' },
      { label: 'Labyrinth/rooms/rain.js', path: '../../Projects/Labyrinth/rooms/rain.js' },
      { label: 'Library/sky.js', path: '../../Projects/Library/sky.js' },
      { label: 'Library/well.js', path: '../../Projects/Library/well.js' }
    ]
  },
  {
    id: 'kinetic-menu',
    title: 'KineticMenu: Shader Labyrinth',
    category: 'ui',
    categoryLabel: 'UI & Atmosphere',
    launchUrl: '../KineticMenu/Approach1_ShaderLabyrinth/index.html',
    description: 'Shader-backed kinetic navigation experiment pairing fullscreen GLSL backgrounds (alchemy, circuits, rainbow) with reactive menu transitions.',
    tags: ['3x .glsl', 'Kinetic Nav', 'WebGL'],
    files: [
      { label: 'alchemy.glsl', path: '../KineticMenu/Approach1_ShaderLabyrinth/shaders/alchemy.glsl' },
      { label: 'circuits.glsl', path: '../KineticMenu/Approach1_ShaderLabyrinth/shaders/circuits.glsl' },
      { label: 'rainbow.glsl', path: '../KineticMenu/Approach1_ShaderLabyrinth/shaders/rainbow.glsl' }
    ]
  },
  {
    id: 'writing-shaders',
    title: 'Atmospheric Interactive Fiction (7 Works)',
    category: 'ui',
    categoryLabel: 'UI & Atmosphere',
    launchUrl: '../Writing/Final Fanstery 7/index.html',
    description: 'Seven shader-driven literary experiences with custom WebGL mood backdrops: Final Fanstery 7, ConceptCut, SunderedMinds, The Harvester\'s Toll, The Hunger Of The Shrine, The Kingdom Of Living Dead Ends, and The Vermillion Haze.',
    tags: ['Narrative WebGL', 'Atmosphere', '7 Stories'],
    files: [
      { label: 'Final Fanstery 7/shaders.js', path: '../Writing/Final Fanstery 7/shaders.js' },
      { label: 'The Vermillion Haze/script.js', path: '../Writing/The Vermillion Haze A Final Record/script.js' },
      { label: 'The Hunger Of The Shrine/script.js', path: '../Writing/The Hunger Of The Shrine/script.js' },
      { label: 'Kingdom Of Living Dead Ends/script.js', path: '../Writing/The Kingdom Of Living Dead Ends/script.js' }
    ]
  },
  {
    id: '3d-model-racing',
    title: '3DModelRacing: GPU Grass & Weather',
    category: 'worlds',
    categoryLabel: 'Interactive Worlds',
    launchUrl: '../../Projects/3DModelRacing/grassStudy/index.html',
    description: 'Instanced wind-swept GPU grass blade shaders and GPU-accelerated weather particle systems built for the Three.js racing engine.',
    tags: ['Instanced Grass', 'GPU Weather', 'Vertex Displacement'],
    files: [
      { label: 'grass_shaders.js', path: '../../Projects/3DModelRacing/shared/grass/grass_shaders.js' },
      { label: 'weather_gpu.js', path: '../../Projects/3DModelRacing/shared/weather_gpu.js' }
    ]
  },
  {
    id: 'tower-of-babel',
    title: 'Tower of Babel: Environment & PostFX',
    category: 'worlds',
    categoryLabel: 'Interactive Worlds',
    launchUrl: '../../Projects/TowerOfBabel/legacy/index.html',
    description: 'Atmospheric environment shaders, procedural foliage grass, and custom post-processing pipeline for the Tower of Babel 3D experience.',
    tags: ['Post-FX', 'Environment', 'Grass Shader'],
    files: [
      { label: 'environment.js', path: '../../Projects/TowerOfBabel/legacy/js/environment.js' },
      { label: 'grass.js', path: '../../Projects/TowerOfBabel/legacy/js/grass.js' },
      { label: 'postfx.js', path: '../../Projects/TowerOfBabel/legacy/js/postfx.js' }
    ]
  },
  {
    id: 'pattern-generator',
    title: 'Pattern Generator',
    category: 'math',
    categoryLabel: 'Generative / Math',
    launchUrl: '../PatternGenerator/index.html',
    description: 'Real-time procedural pattern synthesis using WebGL fragment shaders for geometric tiling and visual texture exploration.',
    tags: ['Procedural', 'Fragment Shader', 'Tiling'],
    files: [
      { label: 'PatternGenerator/index.html', path: '../PatternGenerator/index.html' }
    ]
  },
  {
    id: 'universe',
    title: 'Universe 3D Visualizer',
    category: 'worlds',
    categoryLabel: 'Interactive Worlds',
    launchUrl: '../../Projects/Universe/index.html',
    description: '3D spatial city/cosmos visualizer using custom shader materials to render glowing structural data landscapes.',
    tags: ['3D Spatial', 'Custom Shaders', 'Data Viz'],
    files: [
      { label: 'Universe/index.html', path: '../../Projects/Universe/index.html' }
    ]
  },
  {
    id: 'gaussian-splat',
    title: 'Gaussian Splat Renderer',
    category: 'experimental',
    categoryLabel: 'AR / Experimental',
    launchUrl: '../Gaussian Splat/index.html',
    description: 'Custom WebGL point/splat shader pipeline exploring real-time 3D Gaussian Splatting in the browser.',
    tags: ['Gaussian Splatting', 'WebGL', 'Point Cloud'],
    files: [
      { label: 'Gaussian Splat/script.js', path: '../Gaussian Splat/script.js' }
    ]
  },
  {
    id: 'apex-custom-engine',
    title: 'ApexParasite & Custom Game Engine',
    category: 'experimental',
    categoryLabel: 'AR / Experimental',
    launchUrl: '../../Projects/ApexParasite/index.html',
    description: 'Hand-rolled WebGL shader rendering pipelines for the ApexParasite prototype and CustomGameEngine sandbox.',
    tags: ['Custom Renderer', 'Raw WebGL', 'Game Engine'],
    files: [
      { label: 'ApexParasite/src/renderer.js', path: '../../Projects/ApexParasite/src/renderer.js' },
      { label: 'CustomGameEngine/index.html', path: '../../Projects/CustomGameEngine/index.html' }
    ]
  },
  {
    id: 'ar-book-shaders',
    title: 'Augmented Reality Book Shaders',
    category: 'experimental',
    categoryLabel: 'AR / Experimental',
    launchUrl: '../../Work/AugmentedReailityBook/assets/shaders/shader.html',
    description: 'Custom MindAR / Three.js shader effects built for an interactive augmented-reality illustrated book experience.',
    tags: ['MindAR', 'AR Shaders', 'Three.js'],
    files: [
      { label: 'shader.html', path: '../../Work/AugmentedReailityBook/assets/shaders/shader.html' }
    ]
  }
];

const grid = document.getElementById('archive-grid');
const filterPills = document.querySelectorAll('#filter-pills .pill');
const searchInput = document.getElementById('search-input');
const modal = document.getElementById('glsl-modal');
const modalTitle = document.getElementById('modal-title');
const modalPath = document.getElementById('modal-path');
const modalTabs = document.getElementById('modal-file-tabs');
const modalCode = document.getElementById('modal-code');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCopyCode = document.getElementById('btn-copy-code');

let activeCategory = 'all';
let searchTerm = '';
let currentSourceText = '';

// Populate stats
document.getElementById('stat-projects').textContent = SHADER_PROJECTS.length;
document.getElementById('stat-files').textContent = SHADER_PROJECTS.reduce((acc, p) => acc + p.files.length, 0);

function renderGrid() {
  const filtered = SHADER_PROJECTS.filter((item) => {
    const matchesCat = activeCategory === 'all' || item.category === activeCategory;
    if (!matchesCat) return false;
    if (!searchTerm) return true;
    const haystack = [
      item.title,
      item.description,
      item.categoryLabel,
      ...item.tags,
      ...item.files.map((f) => f.label)
    ].join(' ').toLowerCase();
    return haystack.includes(searchTerm);
  });

  if (!filtered.length) {
    grid.innerHTML = '<div class="empty-state">No shader projects match that filter.</div>';
    return;
  }

  grid.innerHTML = filtered.map((item) => `
    <article class="shader-card">
      <div>
        <div class="card-meta">
          <span class="cat-badge">${item.categoryLabel}</span>
          <span class="file-count">${item.files.length} shader file${item.files.length === 1 ? '' : 's'}</span>
        </div>
        <h2>${item.title}</h2>
        <p>${item.description}</p>
        <div class="tech-tags">
          ${item.tags.map((t) => `<span class="tech-tag">${t}</span>`).join('')}
        </div>
      </div>
      <div class="card-actions">
        <a class="btn-launch" href="${item.launchUrl}">Launch Project &rarr;</a>
        <button class="btn-inspect" type="button" data-project-id="${item.id}">Inspect GLSL</button>
      </div>
    </article>
  `).join('');
}

async function loadShaderFile(file) {
  modalPath.textContent = file.path;
  modalCode.textContent = 'Loading shader source...';
  currentSourceText = '';
  try {
    const res = await fetch(file.path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    currentSourceText = text;
    modalCode.textContent = text;
  } catch (err) {
    modalCode.textContent = `// Could not fetch ${file.path}\n// (${err.message})\n// Tip: Open this site via a local HTTP server (e.g. Vite) so fetch() can read local shader files.`;
  }
}

function openInspector(project) {
  modalTitle.textContent = project.title;
  modalTabs.innerHTML = '';
  project.files.forEach((file, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `file-tab${index === 0 ? ' active' : ''}`;
    btn.textContent = file.label;
    btn.addEventListener('click', () => {
      modalTabs.querySelectorAll('.file-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadShaderFile(file);
    });
    modalTabs.appendChild(btn);
  });
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  if (project.files.length) loadShaderFile(project.files[0]);
}

function closeInspector() {
  modal.hidden = true;
  document.body.style.overflow = '';
}

grid.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn-inspect');
  if (!btn) return;
  const project = SHADER_PROJECTS.find((p) => p.id === btn.dataset.projectId);
  if (project) openInspector(project);
});

filterPills.forEach((pill) => {
  pill.addEventListener('click', () => {
    filterPills.forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    activeCategory = pill.dataset.cat;
    renderGrid();
  });
});

searchInput.addEventListener('input', (e) => {
  searchTerm = e.target.value.trim().toLowerCase();
  renderGrid();
});

btnCloseModal.addEventListener('click', closeInspector);
modal.addEventListener('click', (e) => {
  if (e.target === modal) closeInspector();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.hidden) closeInspector();
});

btnCopyCode.addEventListener('click', async () => {
  if (!currentSourceText) return;
  try {
    await navigator.clipboard.writeText(currentSourceText);
    btnCopyCode.textContent = 'Copied!';
    setTimeout(() => { btnCopyCode.textContent = 'Copy Source'; }, 1500);
  } catch {
    btnCopyCode.textContent = 'Copy Failed';
    setTimeout(() => { btnCopyCode.textContent = 'Copy Source'; }, 1500);
  }
});

renderGrid();
