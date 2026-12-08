// The course editor (dev server only: courseEngine.ts imports it behind import.meta.env.DEV,
// so no build carries it). ?edit in the address or the E key opens it over the game: the
// current hole from above, its surfaces drawn from the same lookup the ball uses, with handles
// to drag (tee, pin, the green's, bunkers' and pond's centres and radii, fairway points, clumps,
// trees placed by hand, the OB corners). Tools add a bunker, a pond, a fairway point or a tree,
// or remove what is clicked (a grown tree goes into forest.remove). The panel shows par and
// length and the validator's issues as you drag, each marked on the map. Save downloads the
// hole's JSON and copies it to the clipboard (put it in data/holes/); Play builds the edited
// hole in the game. Ctrl+Z undoes, Esc or E closes.
import type { CourseEngine } from '../../courseEngine';
import { buildCourse } from '../../game/course';
import { HOLES } from '../../game/holes';
import { formatHoleJson } from '../../game/holes/format';
import type { Course, Ellipse, Hole, Surface, XZ } from '../../game/types';
import { addBunker, addFairwayPoint, addTree, addWater, cloneHole, handles, moveHandle, pickHandle, removeAt, report, type Handle, type HoleReport } from './model';

type Tool = 'move' | 'bunker' | 'water' | 'point' | 'tree' | 'remove';

const COLORS: Record<Surface, string> = {
  rough: '#3f6b2a',
  fairway: '#7cb34a',
  tee: '#a6d46a',
  green: '#b5e07a',
  bunker: '#e3d3a0',
  water: '#4a8fb8',
  ob: '#24401d',
};
const HANDLE_COLORS: Partial<Record<Handle['kind'], string>> = {
  tee: '#ffffff',
  pin: '#e63b2e',
  green: '#2f6d1f',
  bunker: '#b49a52',
  water: '#1f5f8a',
  fairway: '#ffe08a',
  cluster: '#15301a',
  tree: '#0d2410',
};
const TOOLS: [Tool, string, string][] = [
  ['move', 'Move', 'drag a handle; drag the ground to pan, wheel to zoom'],
  ['bunker', '+ Bunker', 'click to place a bunker'],
  ['water', '+ Pond', 'click to place the pond (one per hole)'],
  ['point', '+ Fairway point', 'click near the centre line to add a point'],
  ['tree', '+ Tree', 'click to plant a tree'],
  ['remove', 'Remove', 'click a bunker, fairway point, clump, hand tree, the pond, or any tree'],
];

let open: (() => void) | null = null;

/** Wires the E key and ?edit; the editor opens over the game on the hole being played. */
export function installEditor(engine: CourseEngine): void {
  const toggle = () => (open ? open() : (open = openEditor(engine, () => (open = null))));
  addEventListener('keydown', e => {
    if (e.code !== 'KeyE' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
    toggle();
  });
  if (new URLSearchParams(location.search).has('edit')) toggle();
}

/** Opens the editor; returns its close function. */
function openEditor(engine: CourseEngine, onClose: () => void): () => void {
  let index = engine.hole() - 1,
    hole = cloneHole(HOLES[index]),
    course: Course = buildCourse(hole),
    rep: HoleReport = report(hole, course),
    tool: Tool = 'move',
    undo: Hole[] = [],
    drag: { handle: Handle; from: Hole } | { pan: XZ; view: View } | null = null,
    hover: Handle | null = null,
    raster: HTMLCanvasElement | null = null,
    rasterAt = 0,
    reportTimer = 0;

  // ---- DOM ------------------------------------------------------------------------------
  const root = document.createElement('div');
  root.id = 'course-editor';
  root.innerHTML = `
    <style>
      #course-editor { position: fixed; inset: 0; z-index: 1000; display: flex; background: #102010; font: 13px/1.4 system-ui, sans-serif; color: #eef; }
      #course-editor canvas { flex: 1; min-width: 0; cursor: crosshair; }
      #course-editor .panel { width: 330px; overflow: auto; padding: 12px; background: #162516; border-left: 1px solid #2c4a2c; }
      #course-editor h2 { margin: 0 0 6px; font-size: 16px; }
      #course-editor button, #course-editor select { font: inherit; margin: 2px 2px 2px 0; padding: 3px 8px; background: #2c4a2c; color: #eef; border: 1px solid #4b7a4b; border-radius: 3px; cursor: pointer; }
      #course-editor button.on { background: #6a9f3a; color: #102010; }
      #course-editor .stat { margin: 8px 0; padding: 6px 8px; background: #0e1a0e; border-radius: 3px; }
      #course-editor .ok { color: #9fe07a; }
      #course-editor .bad { color: #ff8a80; }
      #course-editor ul { margin: 4px 0; padding-left: 18px; }
      #course-editor li { margin: 3px 0; cursor: pointer; }
      #course-editor .hint { color: #9ab; font-size: 12px; }
      #course-editor .msg { min-height: 1.4em; color: #ffe08a; }
    </style>
    <canvas></canvas>
    <div class="panel">
      <h2>Course editor <select data-k="hole"></select></h2>
      <div data-k="tools"></div>
      <div class="hint" data-k="hint"></div>
      <div class="stat" data-k="stats"></div>
      <div data-k="issues"></div>
      <div>
        <button data-k="undo" title="Ctrl+Z">Undo</button>
        <button data-k="revert">Revert</button>
        <button data-k="save" title="Download the JSON and copy it to the clipboard">Save</button>
        <button data-k="play" title="Build this hole in the game">Play</button>
        <button data-k="close" title="Esc or E">Close</button>
      </div>
      <div class="msg" data-k="msg"></div>
      <div class="hint">Save gives data/holes/hole&lt;n&gt;.json: put it in the repo; the build validates it. Fields: docs/course-format.md.</div>
    </div>`;
  document.body.append(root);
  const canvas = root.querySelector('canvas')!,
    ctx = canvas.getContext('2d')!,
    el = (k: string) => root.querySelector<HTMLElement>(`[data-k="${k}"]`)!,
    select = el('hole') as unknown as HTMLSelectElement;
  select.innerHTML = HOLES.map((h, i) => `<option value="${i}">Hole ${h.number}</option>`).join('');
  select.value = String(index);
  el('tools').innerHTML = TOOLS.map(([t, label]) => `<button data-tool="${t}">${label}</button>`).join('');

  // ---- View: world metres to canvas pixels (z up the screen toward the green) -----------
  interface View {
    cx: number;
    cz: number;
    scale: number;
  }
  let view: View = fit();
  function fit(): View {
    const b = hole.bounds,
      w = canvas.clientWidth || innerWidth - 330,
      h = canvas.clientHeight || innerHeight;
    return { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, scale: Math.min(w / (b.maxX - b.minX + 20), h / (b.maxZ - b.minZ + 20)) };
  }
  const toScreen = (p: XZ): [number, number] => [canvas.width / 2 / devicePixelRatio + (p.x - view.cx) * view.scale, canvas.height / 2 / devicePixelRatio + (p.z - view.cz) * view.scale];
  const toWorld = (sx: number, sy: number): XZ => ({ x: view.cx + (sx - canvas.width / 2 / devicePixelRatio) / view.scale, z: view.cz + (sy - canvas.height / 2 / devicePixelRatio) / view.scale });

  // ---- The hole's surfaces, rastered from the surface lookup (redrawn after an edit) -----
  function buildRaster(): void {
    const b = hole.bounds,
      pad = 15,
      cell = Math.max(1, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 300),
      w = Math.ceil((b.maxX - b.minX + 2 * pad) / cell),
      h = Math.ceil((b.maxZ - b.minZ + 2 * pad) / cell),
      c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!,
      img = g.createImageData(w, h),
      rgb: Record<string, number[]> = {};
    for (const [s, hex] of Object.entries(COLORS)) rgb[s] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = b.minX - pad + (i + 0.5) * cell,
          z = b.minZ - pad + (j + 0.5) * cell,
          col = rgb[course.surfaceAt(x, z)],
          k = (j * w + i) * 4;
        img.data.set(col, k);
        img.data[k + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    raster = c;
    (raster as HTMLCanvasElement & { origin?: XZ; cell?: number }).origin = { x: b.minX - pad, z: b.minZ - pad };
    (raster as HTMLCanvasElement & { cell?: number }).cell = cell;
    rasterAt = performance.now();
  }

  // ---- Drawing ----------------------------------------------------------------------------
  function ellipsePath(e: Ellipse): void {
    const [sx, sy] = toScreen(e);
    ctx.beginPath();
    ctx.ellipse(sx, sy, e.rx * view.scale, e.rz * view.scale, e.rot || 0, 0, Math.PI * 2);
  }
  function draw(): void {
    const dpr = devicePixelRatio,
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#102010';
    ctx.fillRect(0, 0, w, h);
    if (raster) {
      const r = raster as HTMLCanvasElement & { origin: XZ; cell: number },
        [sx, sy] = toScreen(r.origin);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(raster, sx, sy, raster.width * r.cell * view.scale, raster.height * r.cell * view.scale);
    }
    // the OB line
    const b = hole.bounds,
      [x0, y0] = toScreen({ x: b.minX, z: b.minZ }),
      [x1, y1] = toScreen({ x: b.maxX, z: b.maxZ });
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.setLineDash([]);
    // outlines of the shapes as data (the raster shows what the terrain makes of them)
    ctx.lineWidth = 1;
    for (const [e, col] of [[hole.green, '#2f6d1f'], ...hole.bunkers.map(e => [e, '#b49a52']), ...(hole.water ? [[hole.water, '#1f5f8a']] : [])] as [Ellipse, string][]) {
      ellipsePath(e);
      ctx.strokeStyle = col;
      ctx.stroke();
    }
    // the play line: tee, fairway points, pin; and the fairway's half width
    const line = [hole.tee, ...hole.fairway.points, hole.pin].map(toScreen);
    ctx.strokeStyle = 'rgba(255, 224, 138, 0.25)';
    ctx.lineWidth = hole.fairway.halfWidth * 2 * view.scale;
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    hole.fairway.points.map(toScreen).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    // trees: canopies
    for (const t of course.trees) {
      const [x, y] = toScreen(t);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.5, t.canopy.radius * view.scale * 0.8), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 40, 18, 0.75)';
      ctx.fill();
    }
    // clumps' reach
    for (const c of hole.forest?.clusters ?? []) {
      const [x, y] = toScreen(c);
      ctx.beginPath();
      ctx.arc(x, y, c.r * view.scale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(200, 255, 200, 0.35)';
      ctx.stroke();
    }
    // the tee box
    const tb = hole.teeBox,
      [tx, ty] = toScreen({ x: tb.x - tb.w / 2, z: tb.z - tb.d / 2 });
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(tx, ty, tb.w * view.scale, tb.d * view.scale);
    // handles
    for (const hd of handles(hole)) {
      const [x, y] = toScreen(hd.at),
        radius = hd.kind.endsWith('-rx') || hd.kind.endsWith('-rz') ? 4 : hd.kind.startsWith('bounds') ? 5 : 6;
      ctx.beginPath();
      if (hd.kind.endsWith('-rx') || hd.kind.endsWith('-rz') || hd.kind.startsWith('bounds')) ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
      else ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = HANDLE_COLORS[hd.kind] ?? '#ddd';
      ctx.fill();
      ctx.lineWidth = hover && hover.kind === hd.kind && hover.index === hd.index ? 3 : 1;
      ctx.strokeStyle = hover && hover.kind === hd.kind && hover.index === hd.index ? '#ffe08a' : '#000';
      ctx.stroke();
    }
    // issues: red rings where they are
    for (const issue of rep.issues)
      if (issue.at) {
        const [x, y] = toScreen(issue.at);
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff5252';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
  }

  // ---- The panel ----------------------------------------------------------------------------
  function updatePanel(): void {
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tool]')) b.classList.toggle('on', b.dataset.tool === tool);
    el('hint').textContent = TOOLS.find(t => t[0] === tool)![2];
    const parOk = rep.par === rep.lengthPar,
      shots = rep.shotsToGreen;
    el('stats').innerHTML = `
      <div>Hole <b>${hole.number}</b> · par <b class="${parOk ? 'ok' : 'bad'}">${rep.par}</b>
        <button data-par="-1">−</button><button data-par="1">+</button></div>
      <div>Length <b>${rep.length.toFixed(0)} m</b> (a par ${rep.lengthPar} by length)</div>
      <div>Green reached in <b class="${shots !== null && shots <= hole.par + 2 ? 'ok' : 'bad'}">${shots ?? '—'}</b> shot${shots === 1 ? '' : 's'} at best</div>
      <div>${course.trees.length} trees · ${hole.bunkers.length} bunkers · ${hole.water ? 'a pond' : 'no water'}</div>`;
    el('issues').innerHTML = rep.issues.length
      ? `<div class="bad"><b>${rep.issues.length} issue${rep.issues.length === 1 ? '' : 's'}</b> (the build fails until fixed)</div><ul>${rep.issues
          .map((i, k) => `<li class="bad" data-issue="${k}"><b>${i.rule}</b> ${i.path ?? ''}: ${escapeHtml(i.message)}</li>`)
          .join('')}</ul>`
      : `<div class="ok">✓ every rule holds</div>`;
    (el('undo') as HTMLButtonElement).disabled = !undo.length;
  }

  // ---- Edits ----------------------------------------------------------------------------------
  /** A new state of the hole: the course rebuilt now; the report and raster soon after. */
  function setHole(next: Hole, record = true, from?: Hole): void {
    if (next === hole) return;
    if (record) undo.push(from ?? hole);
    say('');
    if (undo.length > 200) undo.shift();
    hole = next;
    course = buildCourse(hole);
    if (performance.now() - rasterAt > 250) buildRaster();
    clearTimeout(reportTimer);
    reportTimer = window.setTimeout(refresh, drag ? 150 : 0);
    draw();
  }
  function refresh(): void {
    rep = report(hole, course);
    buildRaster();
    updatePanel();
    draw();
  }
  function load(i: number): void {
    index = i;
    hole = cloneHole(HOLES[i]);
    undo = [];
    course = buildCourse(hole);
    view = fit();
    refresh();
  }

  // ---- Pointer --------------------------------------------------------------------------------
  const world = (e: PointerEvent | WheelEvent | MouseEvent): XZ => {
    const r = canvas.getBoundingClientRect();
    return toWorld(e.clientX - r.left, e.clientY - r.top);
  };
  const reach = () => 9 / view.scale;
  canvas.addEventListener('pointerdown', e => {
    const at = world(e);
    canvas.setPointerCapture(e.pointerId);
    if (tool === 'move' || e.button !== 0) {
      const h = e.button === 0 ? pickHandle(hole, at, reach()) : null;
      drag = h ? { handle: h, from: hole } : { pan: { x: e.clientX, z: e.clientY }, view: { ...view } };
      return;
    }
    if (tool === 'bunker') setHole(addBunker(hole, at));
    else if (tool === 'water') {
      if (hole.water) return say('this hole has a pond already: drag it, or Remove it first');
      setHole(addWater(hole, at));
    } else if (tool === 'point') setHole(addFairwayPoint(hole, at));
    else if (tool === 'tree') setHole(addTree(hole, at));
    else if (tool === 'remove') {
      const n = removeAt(hole, course, at, reach());
      if (n === hole) say('nothing to remove there');
      setHole(n);
    }
  });
  canvas.addEventListener('pointermove', e => {
    const at = world(e);
    if (drag && 'handle' in drag) {
      // the handle's own start, so the edit is relative to where the drag began
      setHole(moveHandle(drag.from, drag.handle, at), false);
    } else if (drag && 'pan' in drag) {
      view = { ...drag.view, cx: drag.view.cx - (e.clientX - drag.pan.x) / view.scale, cz: drag.view.cz - (e.clientY - drag.pan.z) / view.scale };
      draw();
    } else {
      const h = pickHandle(hole, at, reach());
      if (h?.kind !== hover?.kind || h?.index !== hover?.index) {
        hover = h;
        canvas.style.cursor = h && tool === 'move' ? 'grab' : 'crosshair';
        draw();
      }
    }
  });
  canvas.addEventListener('pointerup', () => {
    if (drag && 'handle' in drag && drag.from !== hole) undo.push(drag.from);
    drag = null;
    refresh();
  });
  canvas.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      const before = world(e),
        k = Math.exp(-e.deltaY * 0.0015);
      view.scale = Math.min(40, Math.max(0.3, view.scale * k));
      const after = world(e);
      view.cx += before.x - after.x;
      view.cz += before.z - after.z;
      draw();
    },
    { passive: false },
  );

  // ---- Buttons and keys -----------------------------------------------------------------------
  function say(text: string): void {
    el('msg').textContent = text;
  }
  root.querySelector('.panel')!.addEventListener('click', e => {
    const t = e.target as HTMLElement,
      b = t.closest<HTMLElement>('button, li');
    if (!b) return;
    if (b.dataset.tool) tool = b.dataset.tool as Tool;
    if (b.dataset.par) {
      const n = cloneHole(hole);
      n.par = Math.min(5, Math.max(3, n.par + Number(b.dataset.par)));
      setHole(n);
    }
    if (b.dataset.issue) {
      const at = rep.issues[Number(b.dataset.issue)].at;
      if (at) (view.cx = at.x), (view.cz = at.z), draw();
    }
    switch (b.dataset.k) {
      case 'undo':
        if (undo.length) setHole(undo.pop()!, false);
        break;
      case 'revert':
        setHole(cloneHole(HOLES[index]));
        break;
      case 'save':
        void save();
        break;
      case 'play':
        if (engine.goToHole(index + 1, cloneHole(hole))) close();
        else say('the game is loading a hole: try again in a moment');
        break;
      case 'close':
        close();
        break;
    }
    updatePanel();
  });
  select.addEventListener('change', () => load(Number(select.value)));

  async function save(): Promise<void> {
    const text = formatHoleJson(hole),
      name = `hole${hole.number}.json`,
      a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      /* no clipboard permission: the download still has it */
    }
    say(`Downloaded ${name}${copied ? ' and copied it to the clipboard' : ' (the clipboard refused)'}${rep.issues.length ? `; it breaks ${rep.issues.length} rule(s), so the build will fail` : ''}.`);
  }

  // keys: the editor's own, and none reach the game while it is open
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.closest?.('select')) return;
    e.stopPropagation();
    if (e.type !== 'keydown') return;
    if (e.code === 'Escape' || (e.code === 'KeyE' && !e.repeat && !e.ctrlKey)) close();
    else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && undo.length) setHole(undo.pop()!, false), updatePanel();
  };
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKey, true);
  const onResize = () => draw();
  addEventListener('resize', onResize);

  function close(): void {
    removeEventListener('keydown', onKey, true);
    removeEventListener('keyup', onKey, true);
    removeEventListener('resize', onResize);
    clearTimeout(reportTimer);
    root.remove();
    onClose();
  }

  // first draw once the panel has its size
  requestAnimationFrame(() => {
    view = fit();
    refresh();
  });
  return close;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

