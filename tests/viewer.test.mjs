import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/build/three.module.js';
import { CATEGORY_MAP, PART_META, CATEGORY_META, STAGES, classify, stageIndexOf } from '../js/data.js';
import { buildCatalog, boundsOfInstances } from '../js/catalog.js';
import { assemblyProgress, completedCount } from '../js/assembly.js';
import { fitBox } from '../js/framing.js';
import { Narrative, mapScrollBetweenLayouts, powerFocusAt } from '../js/narrative.js';
import { applyNarrativeAppearance } from '../js/appearance.js';
import { Interactive } from '../js/interactive.js';

const buffer = readFileSync(new URL('../assets/ljj.glb', import.meta.url));
const gltf = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
function modelFixture() {
    const root = new THREE.Group();
    const meshes = [];
    for (const source of gltf.nodes.filter(node => node.name?.startsWith('WRJ-'))) {
        const node = new THREE.Group();
        node.name = source.name;
        node.position.fromArray(source.translation || [0, 0, 0]);
        node.quaternion.fromArray(source.rotation || [0, 0, 0, 1]);
        node.scale.fromArray(source.scale || [1, 1, 1]);
        root.add(node);
        for (const primitive of gltf.meshes[source.mesh].primitives) {
            const accessor = gltf.accessors[primitive.attributes.POSITION];
            // Bounds fixture from actual GLB accessors, without a Draco dependency.
            const vertices = [];
            for (const x of [accessor.min[0], accessor.max[0]]) for (const y of [accessor.min[1], accessor.max[1]]) for (const z of [accessor.min[2], accessor.max[2]]) vertices.push(x, y, z);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
            const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
            mesh.userData = { partName: source.extras.part_name, partNode: node, originalMat: mesh.material, explodeDir: new THREE.Vector3().fromArray(source.extras.explode_dir || [0,0,1]), explodeDist: source.extras.explode_dist || .1 };
            node.add(mesh);
            meshes.push(mesh);
        }
    }
    root.updateMatrixWorld(true);
    return { root, meshes, catalog: buildCatalog(meshes) };
}
const fixture = modelFixture();

test('actual GLB counts, category and stage totals use logical instances', () => {
    const { catalog, meshes } = fixture;
    assert.equal(meshes.length, 302);
    assert.equal(catalog.total, 230);
    assert.equal(catalog.types.size, 37);
    assert.equal(catalog.categories.size, 12);
    const expectedCategories = { '紧固件': 84, '支柱': 56, '机架': 3, '电池': 5, '桨叶': 4, '电机': 64, '电调': 4, '起落架': 4, '双目相机': 3, '计算平台': 1, '飞控': 1, '分电板': 1 };
    for (const [key, count] of Object.entries(expectedCategories)) assert.equal(catalog.categories.get(key).instances.length, count);
    assert.deepEqual(catalog.stages.map(stage => stage.length), [147, 73, 2, 3, 5]);
    assert.equal([...catalog.categories.values()].reduce((sum, category) => sum + category.instances.length, 0), 230);
    for (const mesh of meshes) assert.ok(mesh.userData.instance.meshes.includes(mesh));
});

test('motor classification follows the source EMax assembly, including bearings and prop caps', () => {
    const motorKeys = [
        '01000A-040-001-SC', '01000A-040-001-UE', '01000A-040-002-LE',
        '01000A-040-003-CR', '01000A-040-004-WC', '01000A-040-005-MR',
        '01000A-040-006-RW', '01000A-040-007-CM',
        '01000A-050-001-BH', '01000A-050-002-BC', '01000A-050-004-SW',
        '01000A-010-001-PN',
    ];
    for (const key of motorKeys) {
        assert.equal(classify(key), '电机', key);
        assert.equal(stageIndexOf(classify(key)), 1, key);
    }
    assert.equal(PART_META['01000A-010-001-PN'].name, '桨叶固定帽');
    assert.equal(fixture.catalog.categories.get('电机').instances.length, 64);
    assert.equal(fixture.catalog.categories.get('电机').assemblyCount, 4);
    assert.equal(fixture.catalog.categories.get('机架').instances.length, 3);
    assert.ok(!fixture.catalog.categories.has('机臂结构件'));
});

test('every model name has readable metadata and one category/stage', () => {
    for (const type of fixture.catalog.types.values()) {
        assert.ok(PART_META[type.partKey]?.name);
        assert.ok(PART_META[type.partKey]?.description);
        assert.ok(CATEGORY_META[type.category]?.description);
        assert.equal(Object.values(CATEGORY_MAP).flat().filter(key => key === type.partKey).length, 1);
        assert.equal(STAGES.filter(stage => stage.cats.includes(type.category)).length, 1);
        assert.notEqual(classify(type.partKey), '其他');
        assert.equal(stageIndexOf(type.category), type.instances[0].stage);
    }
});

test('same-type quantities distinguish components from systems', () => {
    const quantities = { '盖板': 1, '01000A-010-001-PN': 4, '电池': 1, '电池仓': 1, '电池挡板': 3, 'Intel_RealSense_Depth_Camera_D435': 1, '摄像头底座': 1, '摄像头支架': 1, 'Raspberry_Pi_5': 1 };
    for (const [key, count] of Object.entries(quantities)) assert.equal(fixture.catalog.types.get(key).instances.length, count);
});

test('assembly counts reach 230, reverse to zero and are independent of materials', () => {
    const instances = fixture.catalog.instances;
    for (const raw of [0, .2, .5, 1, .5, 0]) {
        fixture.catalog.stages.forEach(stage => stage.forEach((instance, index) => { instance.assemble = assemblyProgress(raw, index, stage.length); }));
        const count = completedCount(instances);
        assert.ok(count >= 0 && count <= 230);
        if (raw === 1) assert.equal(count, 230);
        if (raw === 0) assert.equal(count, 0);
    }
});

test('picking any material selects the entire logical instance', () => {
    const instance = fixture.catalog.types.get('Intel_RealSense_Depth_Camera_D435').instances[0];
    assert.ok(instance.meshes.length > 1);
    let captured;
    const target = { selectType: (key, selected) => { captured = { key, selected }; } };
    for (const mesh of instance.meshes) {
        Interactive.prototype.selectPart.call(target, mesh);
        assert.equal(captured.selected, instance);
        assert.equal(captured.key, instance.partKey);
    }
    const viewer = {
        ctx: { parts: fixture.meshes, renderer: { shadowMap: {} } },
        navItems: new Map(),
        restoreMaterials: Interactive.prototype.restoreMaterials,
    };
    Interactive.prototype.highlight.call(viewer, [instance], instance.category);
    assert.ok(instance.meshes.every(mesh => mesh.material === mesh.userData.originalMat));
    assert.ok(fixture.meshes.filter(mesh => !instance.meshes.includes(mesh)).every(mesh => mesh.material === mesh.userData.dimMat));
    Interactive.prototype.restoreMaterials.call(viewer);
    assert.ok(fixture.meshes.every(mesh => mesh.material === mesh.userData.originalMat));
});

test('cached assembled envelope and measurements survive explosion offsets', () => {
    const { catalog } = fixture;
    const snapshot = catalog.box.clone();
    const dimensions = [...catalog.types.get('电池').dimensions];
    const instance = catalog.types.get('电池').instances[0];
    instance.meshes.forEach(mesh => { mesh.position.x += 2; });
    assert.ok(!boundsOfInstances([instance]).equals(instance.box));
    assert.ok(boundsOfInstances(catalog.instances, true).equals(snapshot));
    assert.deepEqual(catalog.types.get('电池').dimensions, dimensions);
    instance.meshes.forEach(mesh => { mesh.position.x -= 2; });
});

test('all envelope corners fit unobstructed desktop, drawer and narrow viewports', () => {
    for (const [width, height, left, right, top, bottom] of [
        [1440, 900, 300, 340, 110, 84], [1024, 768, 300, 340, 110, 84],
        [585, 900, 0, 0, 120, 446], [393, 852, 0, 0, 120, 613], [320, 740, 0, 0, 120, 500],
        [852, 393, 16, 376, 124, 64],
    ]) {
        const camera = new THREE.PerspectiveCamera(50, width / height, .01, 100);
        const rect = { left, top, width: width - left - right, height: height - top - bottom, viewportWidth: width, viewportHeight: height };
        const box = fixture.catalog.box;
        const pose = fitBox(camera, box, rect, new THREE.Vector3(.85, .65, 1));
        camera.position.copy(pose.pos);
        camera.lookAt(pose.target);
        camera.updateMatrixWorld(true);
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
            const point = new THREE.Vector3(x, y, z).project(camera);
            const px = (point.x + 1) * width / 2;
            const py = (1 - point.y) * height / 2;
            assert.ok(px >= left && px <= width - right, 'horizontal fit at ' + width);
            assert.ok(py >= top && py <= height - bottom, 'vertical fit at ' + width);
        }
    }
});

test('pointer drags, cancellations and multi-touch do not select a part', () => {
    const handlers = new Map();
    const previousDocument = globalThis.document;
    const controls = { enabled: true };
    const canvas = { addEventListener: (type, handler) => handlers.set(type, handler) };
    const buttons = new Map();
    globalThis.document = {
        getElementById: id => {
            if (!buttons.has(id)) buttons.set(id, {});
            return buttons.get(id);
        },
        addEventListener() {},
    };
    let picks = 0;
    const viewer = Object.assign(Object.create(Interactive.prototype), {
        ctx: { canvas, controls }, viewerUI: { addEventListener() {} },
        pointer: null, markInteract() {}, onClick() { picks++; },
    });
    try {
        viewer.bind();
        handlers.get('pointerdown')({ pointerId: 1, clientX: 10, clientY: 10 });
        handlers.get('pointermove')({ pointerId: 1, clientX: 100, clientY: 10 });
        handlers.get('pointerup')({ pointerId: 1, clientX: 100, clientY: 10 });
        assert.equal(picks, 0);
        handlers.get('pointerdown')({ pointerId: 1, clientX: 10, clientY: 10 });
        handlers.get('pointerup')({ pointerId: 1, clientX: 12, clientY: 12 });
        assert.equal(picks, 1);
        handlers.get('pointerdown')({ pointerId: 1, clientX: 10, clientY: 10 });
        handlers.get('pointercancel')();
        handlers.get('pointerup')({ pointerId: 1, clientX: 10, clientY: 10 });
        assert.equal(picks, 1);
        handlers.get('pointerdown')({ pointerId: 1, clientX: 10, clientY: 10 });
        handlers.get('pointerdown')({ pointerId: 2, clientX: 20, clientY: 20 });
        handlers.get('pointerup')({ pointerId: 2, clientX: 20, clientY: 20 });
        assert.equal(picks, 1);
    } finally { globalThis.document = previousDocument; }
});


test('reduced motion applies focus immediately without a camera animation', () => {
    const camera = new THREE.PerspectiveCamera();
    const viewer = { ctx: { reducedMotion: true, camera, controls: { target: new THREE.Vector3() } }, camAnim: {} };
    const position = new THREE.Vector3(1, 2, 3);
    const target = new THREE.Vector3(.1, .2, .3);
    Interactive.prototype.flyTo.call(viewer, position, target);
    assert.ok(camera.position.equals(position));
    assert.ok(viewer.ctx.controls.target.equals(target));
    assert.equal(viewer.camAnim, null);
});


test('viewport height changes preserve chapter progress and viewer entry', () => {
    const before = [0, 800, 1600, 2400, 3200, 4000, 4800, 5600];
    const after = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000];
    assert.equal(mapScrollBetweenLayouts(2400, before, after), 3000);
    assert.equal(mapScrollBetweenLayouts(2800, before, after), 3500);
    assert.equal(mapScrollBetweenLayouts(5800, before, after), 7000);
});

test('fullscreen rejection shows feedback and actual events synchronize the button', async () => {
    const previousDocument = globalThis.document;
    const buttons = new Map();
    const listeners = new Map();
    globalThis.document = {
        fullscreenElement: null,
        requestFullscreen: async () => { throw new Error('unsupported'); },
        getElementById: id => {
            if (!buttons.has(id)) buttons.set(id, { setAttribute(name, value) { this[name] = value; } });
            return buttons.get(id);
        },
        addEventListener: (name, listener) => listeners.set(name, listener),
    };
    const viewer = Object.assign(Object.create(Interactive.prototype), {
        ctx: { canvas: { addEventListener() {} }, controls: { enabled: true } },
        viewerUI: { addEventListener() {} }, refit() {},
    });
    try {
        viewer.bind();
        await buttons.get('btn-fullscreen').onclick();
        assert.match(buttons.get('viewer-status').textContent, /无法进入全屏/);
        document.fullscreenElement = {};
        listeners.get('fullscreenchange')();
        assert.equal(buttons.get('btn-fullscreen').textContent, '退出全屏');
        assert.equal(buttons.get('btn-fullscreen')['aria-pressed'], 'true');
        document.fullscreenElement = null;
        listeners.get('fullscreenchange')();
        assert.equal(buttons.get('btn-fullscreen').textContent, '全屏');
    } finally {
        clearTimeout(viewer.statusTimer);
        globalThis.document = previousDocument;
    }
});

test('close framing respects strongly offset visible areas, including near corners', () => {
    for (const [width, height, left, top, right, bottom] of [
        [1440, 900, 700, 120, 80, 110],
        [393, 852, 0, 120, 0, 613],
        [1280, 720, 300, 110, 340, 84],
    ]) {
        const camera = new THREE.PerspectiveCamera(50, width / height, .01, 100);
        const rect = { left, top, width: width-left-right, height:height-top-bottom, viewportWidth:width, viewportHeight:height };
        const box = fixture.catalog.box;
        const pose = fitBox(camera, box, rect, new THREE.Vector3(.85,.65,1), .96);
        camera.position.copy(pose.pos);
        camera.lookAt(pose.target);
        camera.updateMatrixWorld(true);
        for (const x of [box.min.x,box.max.x]) for(const y of [box.min.y,box.max.y]) for(const z of [box.min.z,box.max.z]) {
            const point = new THREE.Vector3(x,y,z).project(camera);
            const px = (point.x+1)*width/2;
            const py = (1-point.y)*height/2;
            assert.ok(px>=left && px<=width-right && py>=top && py<=height-bottom, `model corner outside visible area at ${width}: ${px},${py}`);
        }
    }
});


test('desktop Hero fits all cached scattered mesh envelopes to the right of its text', () => {
    const { catalog } = fixture;
    assert.equal(catalog.openingPoints.length, fixture.meshes.length * 8);
    assert.ok(catalog.openingBox.getSize(new THREE.Vector3()).length() > catalog.box.getSize(new THREE.Vector3()).length());
    for (const [width,height] of [[1024,768],[1280,720],[1440,900],[1440,450]]) {
        const camera = new THREE.PerspectiveCamera(50,width/height,.01,100);
        const rect = { left:width*.52,top:height<550?82:110,width:width*.48-80,height:height-(height<550?82:110)-100,viewportWidth:width,viewportHeight:height };
        const pose = fitBox(camera,catalog.openingBox,rect,new THREE.Vector3(.72,.6,.8),.92,catalog.openingPoints);
        camera.position.copy(pose.pos);
        camera.lookAt(pose.target);
        camera.updateMatrixWorld(true);
        for(const point of catalog.openingPoints) {
            const projected = point.clone().project(camera);
            const px=(projected.x+1)*width/2;
            const py=(1-projected.y)*height/2;
            assert.ok(px>=rect.left && px<=width-80 && py>=rect.top && py<=height-100, 'scattered part overlaps Hero text or safe area');
        }
    }
});

test('loading the model after entering viewer mode still applies whole-model framing', () => {
    const previousDocument = globalThis.document;
    const nodes = new Map([['part-list', { replaceChildren() {} }], ['model-size', {}]]);
    globalThis.document = { getElementById: id => nodes.get(id) };
    let fits = 0;
    const viewer = {
        ctx: { controls: { enabled: true }, catalog: { categories: new Map(), dimensions: [369,183,369] } },
        navItems: new Map(), refit() { fits++; }, announceSelection() {}, syncDrawer() {},
    };
    try {
        Interactive.prototype.onModelLoaded.call(viewer);
        assert.equal(fits, 1, 'a reload restored at the viewer must fit after asynchronous GLB loading');
        viewer.ctx.controls.enabled = false;
        Interactive.prototype.onModelLoaded.call(viewer);
        assert.equal(fits, 1, 'narrative loading keeps its own camera');
    } finally { globalThis.document = previousDocument; }
});


test('power cutaway reveals the battery and restores native materials and shadows', () => {
    for (const [key, category, focusOpacity] of [['机架底座', '机架', .04], ['电池仓', '电池', .20], ['电池挡板', '电池', .35], ['电池', '电池', 1]]) {
        const material = new THREE.MeshStandardMaterial({ opacity: .8, transparent: false, depthWrite: true });
        const mesh = { userData: { originalMat: material, baseOpacity: .8, baseTransparent: false, baseDepthWrite: true, partName: key, category } };
        applyNarrativeAppearance(mesh, 1, 1);
        assert.ok(Math.abs(material.opacity - .8 * focusOpacity) < 1e-8, key);
        assert.equal(material.depthWrite, focusOpacity === 1, key);
        assert.equal(mesh.castShadow, focusOpacity === 1, key);
        applyNarrativeAppearance(mesh, 1, 0);
        assert.equal(material.opacity, .8, key);
        assert.equal(material.transparent, false, key);
        assert.equal(material.depthWrite, true, key);
        assert.equal(mesh.castShadow, true, key);
    }
    const glass = new THREE.MeshStandardMaterial({ opacity: .25, transparent: true, depthWrite: false });
    const mesh = { userData: { originalMat: glass, baseOpacity: .25, baseTransparent: true, baseDepthWrite: false, category: '机架' } };
    applyNarrativeAppearance(mesh, .5, 1);
    applyNarrativeAppearance(mesh, 1, 0);
    assert.equal(glass.opacity, .25);
    assert.equal(glass.transparent, true);
    assert.equal(glass.depthWrite, false);
});


test('power cutaway is confined to Stage 05 and reverses with scrolling', () => {
    for (const vh of [550, 852, 900]) {
        const center = 6 * vh;
        const checkpoints = [[center - vh, 0], [center, 1], [center + .2 * vh, 1], [center + vh, 0]];
        for (const [probe, expected] of [...checkpoints, ...checkpoints.toReversed()]) assert.equal(powerFocusAt(probe, center, vh), expected);
        assert.ok(powerFocusAt(center - .5 * vh, center, vh) > 0);
        assert.ok(powerFocusAt(center + .5 * vh, center, vh) < 1);
    }
});

// Exercise the actual viewer handlers with a small DOM adapter. Geometry and
// category data still come from the real GLB fixture above; layout is checked
// separately in the browser.
function withViewer(run, width = 393, height = 852) {
    const previous = { document: globalThis.document, window: globalThis.window };
    class Node {
        constructor(tag = 'div') {
            this.tagName = tag;
            this.children = [];
            this.dataset = {};
            this.attributes = {};
            this.listeners = new Map();
            this.style = { setProperty() {} };
            this.hidden = false;
            this.scrollTop = 0;
            this.writes = 0;
            const classes = new Set();
            this.classList = {
                add: name => classes.add(name), remove: name => classes.delete(name),
                contains: name => classes.has(name),
                toggle(name, force = !classes.has(name)) { if (force) classes.add(name); else classes.delete(name); },
            };
            this.rect = { left: 0, right: width, top: 0, bottom: 0, width, height: 0 };
        }
        set textContent(value) { this.text = value; this.writes++; }
        get textContent() { return (this.text ?? '') + this.children.map(node => node.textContent).join(''); }
        append(...nodes) {
            for (const node of nodes) {
                if (node.parentElement) node.parentElement.children = node.parentElement.children.filter(child => child !== node);
                node.parentElement = this;
                this.children.push(node);
            }
        }
        replaceChildren() { this.children = []; this.text = ''; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, listener) { this.listeners.set(name, listener); }
        contains(node) { return !!node && (this === node || this.children.some(child => child.contains(node))); }
        get firstElementChild() { return this.children[0]; }
        getBoundingClientRect() { return this.rect; }
        focus() { document.activeElement = this; }
        blur() { document.activeElement = null; }
        scrollIntoView() {}
    }
    const ids = new Map();
    globalThis.document = {
        activeElement: null, documentElement: { clientWidth: width },
        getElementById(id) {
            if (!ids.has(id)) ids.set(id, new Node());
            return ids.get(id);
        },
        createElement: tag => new Node(tag), addEventListener() {},
    };
    globalThis.window = { innerWidth: width, innerHeight: height };
    const node = id => document.getElementById(id);
    node('viewer-ui').append(node('sidebar'), node('info-panel'));
    node('sidebar').append(node('btn-drawer'), node('sidebar-body'));
    node('sidebar-body').append(node('part-list'), node('detail-slot'));
    node('info-panel').hidden = true;
    node('hint').classList.add('fade');
    node('sidebar').rect = { left: 0, right: width, top: 391, bottom: 766, width, height: 375 };
    node('viewer-toolbar').rect.bottom = 112;
    node('footer').rect = { top: height - 86, bottom: height, height: 86 };
    const ctx = {
        catalog: fixture.catalog, parts: fixture.meshes, canvas: node('canvas'),
        camera: new THREE.PerspectiveCamera(50, width / height, .01, 100),
        controls: { enabled: false, target: new THREE.Vector3(), update() {} },
        renderer: { shadowMap: {} }, ui: { explodeProgress: 0, explodeTarget: 0 }, reducedMotion: false,
    };
    try {
        const viewer = new Interactive(ctx);
        viewer.onModelLoaded();
        ctx.controls.enabled = true;
        return run({ viewer, ctx, node });
    } finally {
        globalThis.document = previous.document;
        globalThis.window = previous.window;
    }
}

test('directory groups every category once in assembly order and keeps motor quantities', () => withViewer(({ viewer, node }) => {
    const groups = node('part-list').children;
    assert.equal(groups.length, 5);
    assert.deepEqual(groups.map(group => group.children[0].textContent), ['01 · 机架骨架', '02 · 动力系统', '03 · 航电核心', '04 · 视觉感知', '05 · 能源系统']);
    assert.deepEqual([...viewer.navItems.keys()], STAGES.flatMap(stage => stage.cats).filter(key => fixture.catalog.categories.has(key)));
    assert.equal(viewer.navItems.size, 12);
    assert.equal(viewer.navItems.get('电机').textContent, '电机4 组 · 64 件');
}));

test('chapter navigation continues after energy with a direct, focus-aware directory entry', () => withViewer(({ ctx, node }) => {
    let destination;
    const narrative = Object.assign(Object.create(Narrative.prototype), {
        ctx, rail: node('rail'), snap: { points: [0, 100, 200, 300, 400, 500, 600, 700] },
        metrics: { interactive: { top: 700 } }, goToPage(top) { destination = top; },
    });
    narrative.buildRail();
    const entry = node('rail').children.at(-1);
    assert.equal(entry.attributes['aria-label'], '零件目录');
    entry.onclick();
    assert.equal(destination, 700, 'the entry reaches the directory rather than the intermediate completion chapter');
    assert.equal(ctx.interactive.focusOnEntry, true);
}));

test('selection readouts distinguish a category, a type and one instance; back restores focus', () => withViewer(({ viewer, node }) => {
    viewer.selectCategory('电机');
    assert.equal(node('viewer-announcement').textContent, '电机 · 64 件');
    const typeButton = viewer.panel.children.at(-1).children[0];
    typeButton.focus();
    typeButton.onclick();
    assert.equal(node('viewer-announcement').textContent, '桨叶固定帽 · 4 件');
    viewer.selectPart(fixture.catalog.types.get('01000A-010-001-PN').instances[0].meshes[0]);
    assert.equal(node('viewer-announcement').textContent, '桨叶固定帽 · 1 件');
    assert.match(node('btn-drawer').textContent, /桨叶固定帽 · 1 件/);
    node('btn-drawer').onclick();
    assert.match(node('btn-drawer').textContent, /桨叶固定帽 · 1 件 · 展开/);
    assert.equal(node('sidebar-body').inert, true);
    node('btn-drawer').onclick();
    viewer.panel.firstElementChild.firstElementChild.focus();
    viewer.panel.firstElementChild.firstElementChild.onclick();
    assert.equal(document.activeElement.dataset.partKey, '01000A-010-001-PN');
    viewer.showWhole();
    assert.equal(document.activeElement, viewer.navItems.get('电机'));
    assert.equal(node('viewer-announcement').textContent, '整机 · 230 件');
}));

test('explosion feedback follows actual progress through reversal and announces only settled phases', () => withViewer(({ viewer, ctx, node }) => {
    viewer.syncViewState(false);
    const initialWrites = node('viewer-announcement').writes;
    node('btn-explode').onclick();
    assert.equal(node('view-state').textContent, '展开中');
    viewer.update(.05);
    assert.ok(ctx.ui.explodeProgress > 0 && ctx.ui.explodeProgress < 1);
    node('btn-explode').onclick();
    assert.equal(node('view-state').textContent, '复原中');
    for (let i = 0; i < 12; i++) viewer.update(.05);
    assert.equal(node('viewer-announcement').writes, initialWrites);
    for (let i = 0; i < 40; i++) viewer.update(.05);
    assert.equal(ctx.ui.explodeProgress, 0);
    assert.equal(node('viewer-announcement').textContent, '组装状态 · 整机 · 230 件');
    const settledWrites = node('viewer-announcement').writes;
    for (let i = 0; i < 10; i++) viewer.update(.05);
    assert.equal(node('viewer-announcement').writes, settledWrites);
    node('btn-explode').onclick();
    for (let i = 0; i < 50; i++) viewer.update(.05);
    assert.equal(node('view-state').textContent, '爆炸状态');
}));

test('reduced-motion explosion fits after geometry has changed, and focus prevents idle rotation', () => withViewer(({ viewer, ctx, node }) => {
    let fits = 0;
    viewer.refit = () => { fits++; };
    ctx.reducedMotion = true;
    node('btn-explode').onclick();
    viewer.update(.016);
    assert.equal(ctx.ui.explodeProgress, 1);
    assert.equal(fits, 0, 'do not fit the old geometry in the frame that changes offsets');
    viewer.update(.016);
    assert.equal(fits, 1);
    ctx.reducedMotion = false;
    viewer.lastInteract = -20000;
    viewer.viewerUI.listeners.get('focusin')();
    viewer.lastInteract = -20000;
    viewer.update(.016);
    assert.equal(ctx.controls.autoRotate, false);
    viewer.viewerUI.listeners.get('focusout')({ relatedTarget: null });
    viewer.lastInteract = -20000;
    viewer.update(.016);
    assert.equal(ctx.controls.autoRotate, true);
}));

test('mobile framing uses the actual drawer top and toolbar instead of a height estimate', () => withViewer(({ viewer, node }) => {
    const rect = viewer.visibleRect();
    assert.equal(rect.top, 124);
    assert.equal(rect.top + rect.height, 375);
    node('sidebar').rect.top = 722;
    const collapsed = viewer.visibleRect();
    assert.equal(collapsed.top + collapsed.height, 706);
    assert.ok(collapsed.height > rect.height + 300);
}));

test('viewer entry restores intended keyboard focus after the completion banner becomes inert', () => withViewer(({ viewer, node }) => {
    viewer.refit = () => {};
    viewer.focusOnEntry = true;
    document.activeElement = null;
    viewer.onModeChange(true);
    assert.equal(document.activeElement, viewer.navItems.get('机架'));
    assert.equal(viewer.focusOnEntry, false);
    viewer.onModeChange(false);
    assert.equal(document.activeElement, null);
    assert.equal(viewer.viewerUI.inert, true);
}, 1440, 900));

test('expanded landscape drawer leaves a usable rectangle beside the model', () => withViewer(({ viewer, node }) => {
    viewer.sidebar.classList.remove('collapsed');
    node('sidebar').rect = { left: 492, right: 852, top: 124, bottom: 345, width: 360, height: 221 };
    node('footer').rect = { top: 345, bottom: 393, height: 48 };
    const rect = viewer.visibleRect();
    assert.equal(rect.left + rect.width, 476);
    assert.equal(rect.top, 124);
    assert.equal(rect.height, 205);
    assert.ok(rect.width > 400);
}, 852, 393));

test('short screens collapse on entry and orientation change while preserving manual expansion', () => withViewer(({ viewer, node }) => {
    viewer.refit = () => {};
    viewer.onModeChange(true);
    assert.equal(viewer.sidebar.classList.contains('collapsed'), true);
    node('btn-drawer').onclick();
    viewer.onResize();
    assert.equal(viewer.sidebar.classList.contains('collapsed'), false);
    window.innerHeight = 852;
    viewer.onResize();
    window.innerHeight = 393;
    viewer.onResize();
    assert.equal(viewer.sidebar.classList.contains('collapsed'), true);
}, 852, 393));

test('LJJ looms follow both endpoint groups without adding phantom parts', async () => {
    const {bindHarness} = await import('../js/ljj-harness.js');
    const root = new THREE.Group();
    const {catalog} = modelFixture();
    for (const n of gltf.nodes.filter(n => n.extras?.loom)) {
        const group = new THREE.Group();
        group.userData.loom = n.extras.loom;
        group.name = n.name;
        group.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));
        root.add(group);
    }
    assert.equal(root.children.length,17);
    for(const [name,source] of [['Telemetry','飞控'],['DepthUSB','双目相机'],['CarrierPower','分电板']]) {
        assert.deepEqual(root.getObjectByName(name).userData.loom,[source,'计算平台']);
    }
    const update = bindHarness(root,catalog);
    const draw = (progress=0) => update(1/60,{explodeProgress:progress},null,true);
    draw();
    assert.ok(root.children.every(g=>!g.visible));
    for (const i of catalog.instances) i.assemble = 1;
    draw();
    assert.ok(root.children.every(g=>g.visible));
    for (const [key,category] of catalog.categories) {
        category.instances[0].assemble=0;
        draw();
        for(const g of root.children) assert.equal(g.visible,!g.userData.loom.includes(key));
        category.instances[0].assemble=1;
    }
    draw(.25);
    assert.ok(root.children.every(g=>!g.visible));
    update(.05,{explodeProgress:0},null,false);
    assert.equal(root.children[0].children[0].material.opacity,.2);
});

test('seven-step LJJ lab covers every current part and named harness', async()=>{
    const {CF_STEPS,cfPart,stageOf}=await import('../js/ljj-steps.js');
    assert.equal(CF_STEPS.length,7);
    const keys=CF_STEPS.flatMap(step=>step.parts);
    assert.equal(keys.length,37);
    assert.equal(new Set(keys).size,37);
    for(const {name,extras} of gltf.nodes) {
        if(extras?.part_name) {
            const id=extras.part_name;
            assert.ok(CF_STEPS[stageOf(id)].parts.includes(id));
            assert.ok(cfPart(id).role);
        }
        if(extras?.loom) {
            const key=name.replace(/\d+$/,'');
            const group=cfPart(key);
            assert.ok(CF_STEPS[group.stage].connections.includes(key));
            for(const end of extras.loom) {
                assert.ok(CATEGORY_MAP[end].some(id=>stageOf(id)<=group.stage));
            }
        }
    }
});

test('LJJ harness stations and rigid plug ends survive GLB export',async()=>{
    const {weights}=await import('../js/ljj-motion.js');
    for(const node of gltf.nodes.filter(n=>n.extras?.loom)) {
        for(const primitive of gltf.meshes[node.mesh].primitives) {
            assert.ok(Number.isInteger(primitive.attributes.TEXCOORD_0),node.name);
            assert.equal(primitive.attributes.TEXCOORD_1,undefined,node.name);
        }
        for(const key of [node.name,'PackBoard']) {
            assert.deepEqual(weights(0,key),[0,0]);
            assert.deepEqual(weights(1,key),[1,0]);
            assert.ok(weights(.8,key)[1]>0);
        }
    }
});

test('LJJ plugs clear their sockets before departure and reverse on the same path',async()=>{
    const {pose,motion}=await import('../js/ljj-motion.js');
    for(const [stage,key] of [[2,'Signal0'],[2,'Regulated'],[4,'Telemetry'],[4,'DepthUSB'],[4,'CarrierPower'],[5,'PackBoard']]) {
        const frames=Array.from({length:101},(_,i)=>stage-i/100);
        const sample=t=>motion(t,0)[key];
        assert.deepEqual(frames.map(sample),frames.slice().reverse().map(sample).reverse());
        for(const t of frames) {
            const state=sample(t);
            if(stage-t<=.46) {
                assert.equal(pose(t,stage,1,0).offset,0);
                assert.equal(state.alpha,1);
            } else assert.deepEqual(state.tip,sample(stage-1).tip);
        }
        assert.ok(Math.hypot(...sample(stage-.17).tip)>1);
    }
    for(let i=0;i<=100;i++) {
        const s=i/100,m=motion(6,s);
        for(const section of Object.values(m)) assert.equal(section.alpha,1);
        assert.equal(m.Signal0.base[2],22*pose(6,1,0,s).offset);
        assert.equal(m.Pack.base[1],108*pose(6,5,0,s).offset);
        assert.equal(m.Telemetry.base[2],109*pose(6,4,.38,s).offset);
        if(s<=.49) assert.equal(m.Pack.base[1],0);
    }
});
