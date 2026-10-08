import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/build/three.module.js';
import { CATEGORY_MAP, PART_META, CATEGORY_META, STAGES, classify, stageIndexOf } from '../js/data.js';
import { buildCatalog, boundsOfInstances } from '../js/catalog.js';
import { assemblyProgress, completedCount } from '../js/assembly.js';
import { fitBox } from '../js/framing.js';
import { mapScrollBetweenLayouts, powerFocusAt } from '../js/narrative.js';
import { applyNarrativeAppearance } from '../js/appearance.js';
import { Interactive } from '../js/interactive.js';

const buffer = readFileSync(new URL('../assets/drone.glb', import.meta.url));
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
    assert.equal(meshes.length, 296);
    assert.equal(catalog.total, 231);
    assert.equal(catalog.types.size, 38);
    assert.equal(catalog.categories.size, 12);
    const expectedCategories = { '紧固件': 84, '支柱': 56, '机架': 3, '电池': 5, '桨叶': 4, '电机': 64, '电调': 4, '起落架': 4, '双目相机': 3, '计算平台': 2, '飞控': 1, '分电板': 1 };
    for (const [key, count] of Object.entries(expectedCategories)) assert.equal(catalog.categories.get(key).instances.length, count);
    assert.deepEqual(catalog.stages.map(stage => stage.length), [147, 73, 3, 3, 5]);
    assert.equal([...catalog.categories.values()].reduce((sum, category) => sum + category.instances.length, 0), 231);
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
    const quantities = { '盖板': 1, '01000A-010-001-PN': 4, '电池': 1, '电池仓': 1, '电池挡板': 3, 'Intel_RealSense_Depth_Camera_D435': 1, '摄像头底座': 1, '摄像头支架': 1, 'TX2_NX': 1, 'Nano_and_Xavier_Carrier': 1 };
    for (const [key, count] of Object.entries(quantities)) assert.equal(fixture.catalog.types.get(key).instances.length, count);
});

test('assembly counts reach 231, reverse to zero and are independent of materials', () => {
    const instances = fixture.catalog.instances;
    for (const raw of [0, .2, .5, 1, .5, 0]) {
        fixture.catalog.stages.forEach(stage => stage.forEach((instance, index) => { instance.assemble = assemblyProgress(raw, index, stage.length); }));
        const count = completedCount(instances);
        assert.ok(count >= 0 && count <= 231);
        if (raw === 1) assert.equal(count, 231);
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
        viewerUI: { addEventListener() {} },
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
        navItems: new Map(), refit() { fits++; },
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
