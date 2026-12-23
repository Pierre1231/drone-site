import { orbitPath, moveCarrier, carrierBlocked } from './crazyflie-motion.js?v=29';
import { PlugPractice } from './crazyflie-plugs.js?v=29';
import { attachHarness } from './crazyflie-harness.js?v=28';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { advancePointer, findPickableId, highlightColor, pointerIsClick, prepareCloseups } from './crazyflie-interaction.js?v=20261223-closeup';
const ljj = document.body.dataset.aircraft === 'ljj';
const profile = ljj ? await import('./ljj-lab.js?v=pi5-2') : await import('./crazyflie-data.js?v=20261222-21');
const { CF_CONNECTIONS, CF_PARTS, CF_SOURCES, CF_SPECS, CF_STEPS, cfPart, cfStep } = profile;

const MODEL_ROOT = './assets/crazyflie/';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// Blender's Z-up coordinates become glTF's Y-up coordinates on export.
const cfPoint = ([x, y, z]) => new THREE.Vector3(x, z, -y);
const cfSize = ([x, y, z]) => [x, z, y];

class BinarySTLLoader {
    async load(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`STL ${response.status}: ${url}`);
        const buffer = await response.arrayBuffer();
        return this.parse(buffer);
    }

    parse(buffer) {
        const view = new DataView(buffer);
        const count = view.getUint32(80, true);
        const expected = 84 + count * 50;
        if (count > 0 && expected <= buffer.byteLength) {
            const positions = new Float32Array(count * 9);
            let offset = 84;
            let cursor = 0;
            for (let i = 0; i < count; i++) {
                offset += 12;
                for (let vertex = 0; vertex < 3; vertex++) {
                    positions[cursor++] = view.getFloat32(offset, true);
                    positions[cursor++] = view.getFloat32(offset + 4, true);
                    positions[cursor++] = view.getFloat32(offset + 8, true);
                    offset += 12;
                }
                offset += 2;
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geometry.computeVertexNormals();
            geometry.computeBoundingSphere();
            geometry.rotateX(-Math.PI / 2);
            return geometry;
        }
        throw new Error('当前原型只接收官方二进制 STL 网格');
    }
}

const makeMaterial = (color, options = {}) => new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? .56,
    metalness: options.metalness ?? .1,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
});

const partColor = {
    body: 0x547985,
    motors: 0x81949a,
    mounts: 0x45575d,
    pins: 0xc9d3d5,
    batteryHolder: 0x747f82,
    battery: 0x22282b,
    propsCW: 0x89d6e8,
    propsCCW: 0xffc26b,
    foam: 0xd6d2c7,
    velcro: 0x1b2225,
    tape: 0xffb84a,
    accent: 0x8fe7b1,
};

const meshMaterials = new WeakMap();
const materialHighlights = new WeakMap();
const lightTransitions = new Map();

function trackMaterial(node) {
    const materials = (Array.isArray(node.material) ? node.material : [node.material]).filter(Boolean);
    for (const material of materials) {
        if (!material.emissive) continue;
        if (!materialHighlights.has(material)) materialHighlights.set(material, { color: material.emissive.clone(), intensity: material.emissiveIntensity });
    }
}

function applyHighlight(root, partId, hoveredId, selectedId) {
    root?.traverse(node => {
        if (!node.isMesh) return;
        trackMaterial(node);
        const storedMaterials = meshMaterials.get(node) || node.material;
        const materials = Array.isArray(storedMaterials) ? storedMaterials : [storedMaterials];
        let nodePartId = partId;
        let parent = node;
        while (!nodePartId && parent) {
            nodePartId = parent.userData?.partId || null;
            parent = parent.parent;
        }
        for (const material of materials) {
            const original = materialHighlights.get(material);
            if (!original) continue;
            const color = selectedId ? null : highlightColor(nodePartId, hoveredId, selectedId);
            const target = color===null ? original.color : new THREE.Color(color);
            const intensity = color===null ? original.intensity : nodePartId===selectedId ? .34 : .6;
            if (!material.emissive.equals(target) || intensity!==material.emissiveIntensity)
                lightTransitions.set(material,{target,intensity});
            else lightTransitions.delete(material);
        }
    });
}

function addPartMesh(group, geometry, material, partId, name = partId) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.partId = partId;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshMaterials.set(mesh, material);
    trackMaterial(mesh);
    group.add(mesh);
    return mesh;
}

function makeBox(size, material, position, partId, bevel = 0) {
    const geometry = new THREE.BoxGeometry(...cfSize(size));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(cfPoint(position));
    mesh.userData.partId = partId;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshMaterials.set(mesh, material);
    trackMaterial(mesh);
    return mesh;
}

function makeCurve(points) {
    return new THREE.CatmullRomCurve3(points.map(point => cfPoint(point)), false, 'centripetal', .5);
}

function makeWire(points, color) {
    const curve = makeCurve(points);
    const geometry = new THREE.TubeGeometry(curve, 36, .00045, 6, false);
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .92, depthWrite: false, depthTest: false });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 3;
    return mesh;
}

class CrazyflieLab {
    constructor() {
        this.canvas = document.getElementById('cf-canvas');
        this.loading = document.getElementById('cf-loading');
        this.localWarning = document.getElementById('cf-local-warning');
        if (this.localWarning) this.localWarning.hidden = location.protocol !== 'file:';
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(42, 1, .01, 2);
        this.camera.position.set(.45, .83, 1).multiplyScalar(.2);
        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.0;
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        this.controls = new OrbitControls(this.camera, this.canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = .08;
        this.controls.enablePan = false;
        this.controls.minDistance = .045;
        this.controls.maxDistance = .75;
        this.controls.target.set(0, .012, 0);
        this.groups = new Map();
        this.wires = new Map();
        this.slides = [];
        this.connectionOverlays = new Map();
        this.calloutNodes = [];
        this.currentStep = 0;
        this.exploded = false;
        this.showWires = true;
        this.selectedPart = null;
        this.hoveredPart = null;
        this.selectedConnection = null;
        this.showLabels = false;
        this.hoverPoint = { x: 0, y: 0 };
        this.cameraTransition = null;
        this.fades=new Map();
        this.transformsMoving = false;
        this.resizeTimer = null;
        this.usingDetailedAsset = false;
        this.detailedRoot = null;
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.checks = new Map(CF_STEPS.map(step => [step.id, new Set()]));
        this.playTimer = null;
        this.pointer = null;
        this.pointers = new Set();
        this.hoverFrame = 0;
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();
        this.clock = new THREE.Clock();
        this.tmp = new THREE.Vector3();
        this.initScene();
        this.pickTargets = [this.model, this.wireLayer, this.overlayLayer];
        this.practice = ljj ? { cancel(){}, configure(){}, leave(){}, update(){} } : new PlugPractice(this);
        this.bindUI();
        this.renderSpecs();
        this.renderPartsList();
        this.renderSources();
        this.renderTimeline();
        this.resize();
        this.loadModel();
        window.addEventListener('resize', () => this.resize(), { passive: true });
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.canvas.parentElement);
        this.animate();
    }

    initScene() {
        this.scene.background = null;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const environment = new RoomEnvironment();
        // Vertical softboxes produce long highlights on the motor cans.
        for (const angle of [0, 1.4, 3.2, 4.65]) {
            const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 17),
                new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.1, 3.0) }));
            panel.position.set(6 * Math.cos(angle), 2, 6 * Math.sin(angle));
            panel.lookAt(0, 2, 0);
            environment.add(panel);
        }
        this.scene.environment = pmrem.fromScene(environment, .04).texture;
        this.scene.environmentIntensity = .88;
        environment.dispose();
        pmrem.dispose();
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.scene.add(new THREE.HemisphereLight(0xe8f2f4, 0xaeb8bc, 1.0));
        const key = new THREE.DirectionalLight(0xffffff, 2.6);
        key.position.set(.14, .28, .18);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        key.shadow.camera.near = .01;
        key.shadow.camera.far = .65;
        key.shadow.camera.left = -.11;
        key.shadow.camera.right = .11;
        key.shadow.camera.top = .11;
        key.shadow.camera.bottom = -.11;
        key.shadow.bias = -.00008;
        this.scene.add(key);
        const fill = new THREE.DirectionalLight(0xf3f0ea, 1.8);
        fill.position.set(-.22, .08, -.15);
        this.scene.add(fill);
        const underside = new THREE.DirectionalLight(0xe9f2ff, 2.65);
        underside.position.set(.05, -.28, .12);
        this.scene.add(underside);

        const floor = new THREE.Mesh(
            new THREE.CircleGeometry(.34, 96),
            new THREE.MeshStandardMaterial({ color: 0x08151b, roughness: .92, transparent: true, opacity: .17 })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = -.001;
        floor.receiveShadow = true;
        floor.renderOrder = -2;
        this.scene.add(floor);

        const ring = new THREE.Mesh(
            new THREE.RingGeometry(.068, .06815, 160),
            new THREE.MeshBasicMaterial({ color: 0x335461, transparent: true, opacity: .42, side: THREE.DoubleSide })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -.0004;
        ring.renderOrder = -1;
        this.scene.add(ring);
        this.floorRing = ring;

        this.model = new THREE.Group();
        this.model.name = 'Crazyflie 2.1 official mesh';
        this.scene.add(this.model);
        this.wireLayer = new THREE.Group();
        this.wireLayer.name = 'Teaching wire overlays';
        this.scene.add(this.wireLayer);
        this.overlayLayer = new THREE.Group();
        this.scene.add(this.overlayLayer);
        this.connectionOverlayLayer = new THREE.Group();
        this.scene.add(this.connectionOverlayLayer);
        this.createConnectionOverlays();
    }

    createConnectionOverlays() {
        for (const connection of CF_CONNECTIONS) {
            const curve = makeCurve(connection.points);
            const group = new THREE.Group();
            group.name = `direction-${connection.id}`;
            const material = new THREE.MeshBasicMaterial({
                color: connection.color,
                transparent: true,
                opacity: .3,
                depthWrite: false,
                depthTest: false,
            });
            const path = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, .00020, 6, false), material);
            path.renderOrder = 5;
            group.add(path);
            const start = new THREE.Mesh(new THREE.SphereGeometry(.00065, 12, 8), material);
            start.position.copy(curve.getPoint(0));
            start.renderOrder = 6;
            group.add(start);
            const arrow = new THREE.Mesh(new THREE.ConeGeometry(.00085, .0022, 16), material);
            arrow.position.copy(curve.getPoint(1));
            arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(1).normalize());
            arrow.renderOrder = 6;
            group.add(arrow);
            group.visible = false;
            this.connectionOverlayLayer.add(group);
            this.connectionOverlays.set(connection.id, { group, material });
        }
    }

    async loadModel() {
        try {
            const gltf = await new GLTFLoader().loadAsync(`${MODEL_ROOT}crazyflie-detailed.glb?v=20261222-20`);
            this.addDetailedParts(gltf.scene);
            this.usingDetailedAsset = true;
            this.loading.textContent = '详细 Blender 模型已加载';
            this.loading.classList.add('ready');
            this.poseWires = attachHarness(THREE, this.groups, this.wires);
            this.buildArmSlides();
            prepareCloseups(this.groups, this.wires);
            this.updateStep(location.hash === "#assembled" ? CF_STEPS.length - 1 : 0, { instant: true });
            return;
        } catch (detailedError) {
            console.warn('详细 Crazyflie GLB 加载失败，回退到官方 STL', detailedError);
        }

        const loader = new BinarySTLLoader();
        try {
            const names = ['cf_body', '4_motors', '4_motormounts', 'battery_holder', 'battery', '2_pinheaders', 'cw_prop', 'ccw_prop'];
            const geometries = await Promise.all(names.map(name => loader.load(`${MODEL_ROOT}${name}.stl`)));
            const byName = Object.fromEntries(names.map((name, index) => [name, geometries[index]]));
            this.addOfficialParts(byName);
            this.addTeachingOverlays();
            this.loading.classList.add('ready');
            this.poseWires = attachHarness(THREE, this.groups, this.wires);
            prepareCloseups(this.groups, this.wires);
            this.updateStep(location.hash === "#assembled" ? CF_STEPS.length - 1 : 0, { instant: true });
        } catch (error) {
            console.error('Crazyflie 模型加载失败', error);
            this.loading.textContent = '模型加载失败，请通过 HTTP 服务器打开页面';
            this.loading.classList.add('error');
        }
    }

    addDetailedParts(root) {
        this.detailedRoot = root;
        root.name = root.name || 'Crazyflie detailed Blender asset';
        this.model.add(root);

        const nodes = new Map();
        root.traverse(node => {
            if (node.name) nodes.set(node.name, node);
            if (!node.isMesh) return;
            node.castShadow = true;
            node.receiveShadow = true;
            if (node.material) {
                const materials = Array.isArray(node.material) ? node.material.map(material => material.clone()) : node.material.clone();
                // Thin frosted nylon. Avoid a second WebGL refraction pass.
                if (materials.name === 'Motor mount clear polymer') {
                    materials.transmission = 0;
                    materials.opacity = .26;
                    materials.depthWrite = false;
                    node.castShadow = false;
                    node.renderOrder = 1;
                }
                node.material = materials;
                meshMaterials.set(node, materials);
                trackMaterial(node);
            }
        });

        const boardDetails = nodes.get('CF_PCB_DETAILS');
        const body = nodes.get('CF_BODY');
        if (boardDetails && body) body.add(boardDetails);
        const motorDetails = nodes.get('CF_MOTOR_DETAILS');
        const motors = nodes.get('CF_MOTORS');
        if (motorDetails && motors) motors.add(motorDetails);

        const definitions = [
            ['body', 'CF_BODY', 0, [0, 0, -.002]],
            ['mcu', 'STM32F405_main_MCU', 0, [0, 0, 0]],
            ['radio', 'nRF51822_radio_MCU', 0, [0, 0, 0]],
            ['imu', 'BMI088_IMU', 0, [0, 0, 0]],
            ['pressure', 'BMP388_pressure_sensor', 0, [0, 0, 0]],
            ['drivers', 'integrated_motor_driver', 0, [0, 0, 0]],
            ['usb-port', 'USB_micro_B_shell', 0, [0, 0, 0]],
            ['motors', 'CF_MOTORS', 1, [0, 0, .012], [0, 0, .024]],
            ['mounts', 'CF_MOUNTS', 1, [0, 0, .012], [0, 0, .024]],
            ['motor-wires', 'CF_WIRES', 1, [0, 0, 0]],
            ['tape', 'CF_TAPE', 2, [0, 0, 0], [0, 0, 0]],
            ['pins', 'CF_PINS', 3, [0, 0, -.016], [0, 0, -.020]],
            ['battery-holder', 'CF_BATTERY_HOLDER', 3, [0, 0, .025], [0, 0, .025]],
            ['battery', 'CF_BATTERY', 4, [-.035, 0, 0], [-.035, 0, 0]],
            ['battery-wires', 'CF_BATTERY_WIRES', 0, [0, 0, 0]],
            ['foam', 'CF_FOAM', 4, [0, 0, 0], [0, 0, 0]],
            ['velcro', 'CF_VELCRO', 4, [0, 0, .032]],
            ['props', 'CF_PROPS', 5, [0, 0, .029], [0, 0, .022]],
            ['usb-cable', 'CF_USB_CABLE', 99, [0, 0, 0]],
            ['short-pins', 'CF_SHORT_PINS', 99, [0, 0, 0]],
        ];

        for (const [id, nodeName, stage, explodedOffset, installOffset = [0, 0, .018]] of definitions) {
            const group = nodes.get(nodeName);
            if (!group) continue;
            group.userData.partId = id;
            group.userData.stage = stage;
            group.userData.explodedOffset = cfPoint(explodedOffset);
            group.userData.installOffset = cfPoint(installOffset);
            group.userData.basePosition = group.position.clone();
            this.groups.set(id, group);
            group.traverse(child => {
                child.userData.partId = id;
            });
        }

        const addWireEntry = (connection, objectNames, rootName = 'CF_WIRES') => {
            const wireRoot = nodes.get(rootName);
            const group = new THREE.Group();
            group.name = `connection-${connection.id}`;
            group.userData.partId = connection.part;
            group.userData.connectionId = connection.id;
            const objects = objectNames.map(name => nodes.get(name)).filter(Boolean);
            if (objects.length && wireRoot) {
                for (const object of objects) {
                    object.traverse(child => {
                        child.userData.partId = connection.part;
                    });
                    group.add(object);
                }
                wireRoot.add(group);
            } else {
                const wire = makeWire(connection.points, connection.color);
                wire.userData.partId = connection.part;
                group.add(wire);
                this.wireLayer.add(group);
                this.wires.set(connection.id, { group, materials: [wire.material], connection });
                return;
            }
            const materials = [];
            group.traverse(node => {
                if (!node.isMesh || !node.material) return;
                const nodeMaterials = Array.isArray(node.material) ? node.material : [node.material];
                materials.push(...nodeMaterials);
            });
            this.wires.set(connection.id, { group, materials, connection });
        };

        for (let i = 1; i <= 4; i++) {
            const connection = CF_CONNECTIONS.find(entry => entry.id === `m${i}`);
            addWireEntry(connection, [`M${i}_motor_connector`, `M${i}_latch`, `M${i}_crimp_window_1`, `M${i}_crimp_window_-1`, `M${i}_wire_1`, `M${i}_wire_2`]);
        }
        const power = nodes.get('CF_BATTERY_WIRES');
        addWireEntry(CF_CONNECTIONS.find(entry => entry.id === 'battery'),
            power?.children.map(child => child.name) ?? [], 'CF_BATTERY_WIRES');
    }

    buildArmSlides() {
        // Slide each socket along its PCB arm. A vertical lift would pull
        // the moulded sleeve and its captive wires through the arm.
        const motors=this.groups.get('motors'), mounts=this.groups.get('mounts');
        for (const carrier of [motors,mounts,this.groups.get('body')]) {
            carrier.userData.explodedOffset.setScalar(0);
            carrier.userData.installOffset.setScalar(0);
        }
        for (let i=1;i<=4;i++) {
            const joint=this.poseWires.joints.get('m'+i);
            const named=name=>this.detailedRoot.getObjectByName(name);
            const slide=(parent,parts)=>{
                const frame=new THREE.Group();
                parent.add(frame);
                frame.add(...parts);
                frame.traverse(node => { node.userData.instance = i; });
                frame.userData.basePosition=new THREE.Vector3();
                frame.userData.explodedOffset=joint.outward.clone().multiplyScalar(.023);
                this.slides.push(frame);
            };
            slide(motors,[named('official_motor_'+i),named('motor_'+i+'_bearing'),
                named('motor_'+i+'_bottom_cap'),named('motor_'+i+'_shaft'),joint.lead]);
            slide(mounts,[named('CF21_mount_'+i)]);
        }
    }

    makeGroup(id, label, stage, explodedOffset = [0, 0, 0]) {
        const group = new THREE.Group();
        group.name = label;
        group.userData.partId = id;
        group.userData.stage = stage;
        group.userData.explodedOffset = cfPoint(explodedOffset);
        group.userData.installOffset = explodedOffset.some(value => value !== 0) ? cfPoint(explodedOffset) : cfPoint([0, 0, .018]);
        group.userData.basePosition = group.position.clone();
        this.groups.set(id, group);
        this.model.add(group);
        return group;
    }

    addOfficialParts(geometries) {
        const body = this.makeGroup('body', '控制板', 0, [0, 0, -.002]);
        addPartMesh(body, geometries.cf_body, makeMaterial(partColor.body, { roughness: .42, metalness: .26 }), 'body', 'official-cf-body');

        const motors = this.makeGroup('motors', '四台 7 mm 电机', 1, [0, 0, .012]);
        addPartMesh(motors, geometries['4_motors'], makeMaterial(partColor.motors, { metalness: .5, roughness: .35 }), 'motors', 'official-4-motors');

        const mounts = this.makeGroup('mounts', '四个电机安装座', 1, [0, 0, .007]);
        addPartMesh(mounts, geometries['4_motormounts'], makeMaterial(partColor.mounts, { roughness: .68 }), 'mounts', 'official-4-motor-mounts');

        const pins = this.makeGroup('pins', '长扩展排针', 3, [0, 0, 0]);
        addPartMesh(pins, geometries['2_pinheaders'], makeMaterial(partColor.pins, { metalness: .85, roughness: .25 }), 'pins', 'official-2-pin-headers');

        const holder = this.makeGroup('battery-holder', '电池座 deck', 3, [0, 0, 0]);
        addPartMesh(holder, geometries.battery_holder, makeMaterial(partColor.batteryHolder, { metalness: .25, roughness: .55 }), 'battery-holder', 'official-battery-holder');

        const battery = this.makeGroup('battery', '250 mAh LiPo', 4, [0, 0, 0]);
        addPartMesh(battery, geometries.battery, makeMaterial(partColor.battery, { roughness: .8 }), 'battery', 'official-battery');

        const props = this.makeGroup('props', '四个桨叶', 5, [0, 0, 0]);
        const positions = [
            ['m1', .031, -.031, 'ccw_prop', partColor.propsCCW],
            ['m2', -.031, -.031, 'cw_prop', partColor.propsCW],
            ['m3', -.031, .031, 'ccw_prop', partColor.propsCCW],
            ['m4', .031, .031, 'cw_prop', partColor.propsCW],
        ];
        for (const [id, x, y, geometryKey, color] of positions) {
            const mesh = addPartMesh(props, geometries[geometryKey], makeMaterial(color, { roughness: .4, metalness: .05, transparent: true, opacity: .82 }), 'props', `official-prop-${id}`);
            mesh.position.copy(cfPoint([x, y, .022]));
            mesh.userData.propId = id;
        }
    }

    addTeachingOverlays() {
        const foam = this.makeGroup('foam', '泡棉电池垫', 4, [0, 0, .014]);
        foam.add(makeBox([.021, .014, .0014], makeMaterial(partColor.foam, { roughness: .92, transparent: true, opacity: .92 }), [0, 0, .024], 'foam'));

        const velcro = this.makeGroup('velcro', '魔术贴', 4, [0, 0, .022]);
        velcro.add(makeBox([.031, .0035, .001], makeMaterial(partColor.velcro, { roughness: 1 }), [0, 0, .028], 'velcro'));
        velcro.add(makeBox([.004, .015, .001], makeMaterial(partColor.velcro, { roughness: 1 }), [.014, 0, .0282], 'velcro'));

        const tape = this.makeGroup('tape', '胶带', 2, [0, 0, 0]);
        tape.add(makeBox([.004, .0026, .0006], makeMaterial(partColor.tape, { roughness: .8, transparent: true, opacity: .9 }), [.015, -.015, .010], 'tape'));
        tape.add(makeBox([.004, .0026, .0006], makeMaterial(partColor.tape, { roughness: .8, transparent: true, opacity: .9 }), [-.015, .015, .010], 'tape'));

        const led = new THREE.Mesh(new THREE.SphereGeometry(.0015, 10, 8), makeMaterial(0xff687a, { emissive: 0xff687a, emissiveIntensity: 1.8 }));
        led.position.copy(cfPoint([.028, -.004, .0202]));
        led.userData.partId = 'body';
        this.overlayLayer.add(led);

        this.addWires();
    }

    addWires() {
        for (const connection of CF_CONNECTIONS) {
            const group = new THREE.Group();
            group.name = connection.label;
            group.userData.partId = connection.part;
            group.userData.connectionId = connection.id;
            const power = connection.id === 'battery';
            const wire = makeWire(power ? connection.points.slice(0,8) : connection.points, connection.color);
            if (power) {
                const tail = makeWire(connection.points.slice(8), connection.color);
                tail.name = 'board_lead';
                tail.userData.partId = connection.part;
                tail.material = wire.material;
                group.add(tail);
            }
            wire.userData.partId = connection.part;
            wire.userData.connectionId = connection.id;
            group.add(wire);
            const start = new THREE.Mesh(new THREE.SphereGeometry(.0013, 8, 6), new THREE.MeshBasicMaterial({ color: connection.color }));
            start.position.copy(cfPoint(connection.points[0]));
            const end = start.clone();
            end.position.copy(cfPoint(connection.points[connection.points.length - 1]));
            if (power) end.name = 'board_terminal';
            group.add(start, end);
            this.wires.set(connection.id, { group, material: wire.material, connection });
            this.wireLayer.add(group);
        }
    }

    renderSpecs() {
        const root = document.getElementById('cf-spec-grid');
        const compactSpecs = ljj ? CF_SPECS : CF_SPECS.filter(spec => ['整机尺寸', '官方标称重量', '电池'].includes(spec.label));
        root.replaceChildren(...compactSpecs.map(spec => {
            const item = document.createElement('div');
            item.className = 'cf-spec';
            item.innerHTML = `<small>${spec.label}</small><strong>${spec.value}</strong>`;
            return item;
        }));
    }

    renderPartsList() {
        const root = document.getElementById('cf-part-list');
        root.replaceChildren(...CF_PARTS.map(part => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `cf-part-item${part.optional ? ' optional' : ''}`;
            button.dataset.part = part.id;
            button.innerHTML = `<span class="cf-part-dot"></span><span class="cf-part-name">${part.label}<small class="cf-part-meta">${part.category}</small></span><span class="cf-part-qty">${part.quantity}</span>`;
            this.bindPartButton(button, part.id);
            return button;
        }));
        document.getElementById('cf-parts-count').textContent = `${CF_PARTS.length} 类`;
    }

    renderTimeline() {
        const root = document.getElementById('cf-timeline');
        root.replaceChildren(...CF_STEPS.map((step, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.step = index;
            button.innerHTML = `<span class="cf-step-number">0${index + 1}</span><span class="cf-step-label">${step.tab || ['主板', '电机', '走线', '电池座', '电池', '桨叶', '自检'][index]}</span>`;
            button.title = step.title;
            button.addEventListener('click', () => this.updateStep(index));
            return button;
        }));
    }

    renderSources() {
        const root = document.getElementById('cf-source-links');
        root.replaceChildren(...CF_SOURCES.map(source => {
            const link = document.createElement('a');
            link.href = source.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = `${source.label} ↗`;
            return link;
        }));
    }

    bindUI() {
        document.getElementById('cf-guide-toggle').addEventListener('click', event => {
            const open = event.currentTarget.getAttribute('aria-expanded') !== 'true';
            if (open) this.closePart();
            this.setGuide(open);
        });
        document.getElementById('cf-prev').addEventListener('click', () => this.updateStep(this.currentStep - 1));
        document.getElementById('cf-next').addEventListener('click', () => this.updateStep(this.currentStep >= CF_STEPS.length - 1 ? 0 : this.currentStep + 1));
        document.getElementById('cf-reset').addEventListener('click', () => this.reset());
        document.getElementById('cf-home-view').addEventListener('click', () => this.resetView());
        document.getElementById('cf-part-close').addEventListener('click', () => this.closePart());
        document.getElementById('cf-toggle-parts').addEventListener('click', () => {
            this.setPartsExpanded(!document.querySelector('.cf-shell').classList.contains('parts-expanded'));
        });
        document.getElementById('cf-labels').addEventListener('click', event => {
            this.showLabels = !this.showLabels;
            event.currentTarget.classList.toggle('active', this.showLabels);
            event.currentTarget.setAttribute('aria-pressed', String(this.showLabels));
            document.getElementById('cf-callouts').classList.toggle('is-visible', this.showLabels);
        });
        document.getElementById('cf-wires').addEventListener('click', event => {
            this.practice.cancel();
            this.showWires = !this.showWires;
            event.currentTarget.classList.toggle('active', this.showWires);
            event.currentTarget.setAttribute('aria-pressed', String(this.showWires));
            this.updateWireVisibility();
        });
        document.getElementById('cf-explode').addEventListener('click', event => {
            this.practice.cancel();
            if (this.closeup) this.closePart();
            this.exploded = !this.exploded;
            event.currentTarget.classList.toggle('active', this.exploded);
            event.currentTarget.setAttribute('aria-pressed', String(this.exploded));
            this.applyPartTransforms(true);
            this.updateConnectionOverlays();
            this.fitCurrentStep(this.reducedMotion);
        });
        document.getElementById('cf-rotate').addEventListener('click', event => {
            this.controls.autoRotate = !this.controls.autoRotate;
            this.controls.autoRotateSpeed = .8;
            event.currentTarget.classList.toggle('active', this.controls.autoRotate);
            event.currentTarget.setAttribute('aria-pressed', String(this.controls.autoRotate));
        });
        document.getElementById('cf-top-view').addEventListener('click', () => this.topView());
        document.getElementById('cf-bottom-view').addEventListener('click', () => this.bottomView());
        document.getElementById('cf-front-view').addEventListener('click', () => this.frontView());
        document.getElementById('cf-side-view').addEventListener('click', () => this.sideView());
        document.getElementById('cf-play').addEventListener('click', event => {
            if (this.playTimer) this.stopPlay();
            else this.startPlay();
            event.currentTarget.setAttribute('aria-pressed', String(!!this.playTimer));
            event.currentTarget.innerHTML = this.playTimer ? '<span>Ⅱ</span><span>暂停</span>' : '<span>▶</span><span>播放</span>';
        });

        this.controls.addEventListener('change', () => {
            if (this.pointers.size) this.manualFraming=true;
        });
        this.canvas.addEventListener('wheel',()=>{this.manualFraming=true;},{passive:true});
        this.controls.addEventListener('start', () => {
            this.manualFraming=true;
            this.cameraTransition = null;
            this.clearHoveredPart();
        });
        this.canvas.addEventListener('pointerdown', event => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            this.pointers.add(event.pointerId);
            if (this.pointers.size === 1) {
                this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
            } else if (this.pointer) {
                this.pointer.moved = true;
            }
            this.cameraTransition = null;
            if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
            this.hoverFrame = 0;
            this.clearHoveredPart();
        });
        this.canvas.addEventListener('pointermove', event => {
            if (this.pointers.has(event.pointerId)) {
                advancePointer(this.pointer, event);
                if (this.pointer?.moved) this.clearHoveredPart();
                return;
            }
            if (event.pointerType === 'mouse') this.queueHoverPick(event.clientX, event.clientY);
        });
        this.canvas.addEventListener('pointerup', event => {
            const pointer = this.pointer;
            const wasSinglePointer = this.pointers.size === 1;
            this.pointers.delete(event.pointerId);
            this.pointer = null;
            if (wasSinglePointer && pointerIsClick(pointer, event)) {
                const id = this.pickPart(event.clientX, event.clientY, false);
                if (id) this.openPart(id);
                else this.closePart();
            }
            if (event.pointerType === 'mouse' && !this.pointers.size) this.queueHoverPick(event.clientX, event.clientY);
        });
        this.canvas.addEventListener('pointercancel', event => {
            this.pointers.delete(event.pointerId);
            this.pointer = null;
            this.clearHoveredPart();
        });
        this.canvas.addEventListener('pointerleave', () => {
            if (!this.pointers.size) this.clearHoveredPart();
        });
        window.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                this.setGuide(false);
                this.setPartsExpanded(false);
                this.closePart();
                this.selectedConnection = null;
                this.updateConnectionOverlays();
                this.setConnectionOpacity();
                this.renderConnections(cfStep(this.currentStep));
                return;
            }
            const tag = document.activeElement?.tagName;
            if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag) || document.activeElement?.isContentEditable) return;
            const key = event.key.toLowerCase();
            if (event.key === 'ArrowRight') this.updateStep(this.currentStep + 1);
            else if (event.key === 'ArrowLeft') this.updateStep(this.currentStep - 1);
            else if (key === 'f') this.focusSelection();
            else if (key === 'r') this.resetView();
            else return;
            event.preventDefault();
        });
    }

    bindPartButton(button, id) {
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => this.openPart(id));
        button.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse') this.setHoveredPart(id);
        });
        button.addEventListener('pointerleave', () => {
            if (this.hoveredPart === id) this.clearHoveredPart();
        });
        button.addEventListener('focus', () => this.setHoveredPart(id));
        button.addEventListener('blur', () => {
            if (this.hoveredPart === id) this.clearHoveredPart();
        });
    }

    setGuide(open) {
        document.querySelector('.cf-shell').classList.toggle('guide-open', open);
        document.getElementById('cf-guide-toggle').setAttribute('aria-expanded', String(open));
        if (open) this.setPartsExpanded(false);
    }

    setPartsExpanded(expanded) {
        if (expanded) {
            this.setGuide(false);
            this.closePart();
        }
        document.querySelector('.cf-shell').classList.toggle('parts-expanded', expanded);
        const toggle = document.getElementById('cf-toggle-parts');
        toggle.setAttribute('aria-expanded', String(expanded));
        document.getElementById('cf-sidebar-content').inert = !expanded;
    }

    queueHoverPick(x, y) {
        this.hoverPoint = { x, y };
        if (this.hoverFrame) return;
        this.hoverFrame = requestAnimationFrame(() => {
            this.hoverFrame = 0;
            if (!this.pointers.size) this.pickPart(this.hoverPoint.x, this.hoverPoint.y, true);
        });
    }

    pickPart(clientX, clientY, hover = false) {
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        this.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mouse, this.camera);
        const hits = this.raycaster.intersectObjects(this.pickTargets, true);
        const id = findPickableId(hits);
        if (!hover && id) this.rememberPick?.(hits.find(hit => findPickableId([hit]) === id));
        if (hover) this.setHoveredPart(id, { x: clientX - rect.left, y: clientY - rect.top });
        return id;
    }

    setHoveredPart(id, point = null) {
        if (this.closeup) id = null;
        const changed = this.hoveredPart !== id;
        this.hoveredPart = id;
        const label = document.getElementById('cf-hover-label');
        this.canvas.classList.toggle('is-hovering', !!id);
        label.hidden = !id || !point;
        if (id && point) {
            const rect = this.canvas.getBoundingClientRect();
            label.textContent = cfPart(id)?.shortLabel || cfPart(id)?.label || id;
            label.style.left = `${clamp(point.x, 8, Math.max(8, rect.width - 170))}px`;
            label.style.top = `${clamp(point.y, 8, Math.max(8, rect.height - 48))}px`;
        }
        if (changed) this.applyHighlights();
    }

    clearHoveredPart() {
        if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
        this.hoverFrame = 0;
        this.setHoveredPart(null);
    }

    applyHighlights() {
        applyHighlight(this.model, null, this.hoveredPart, this.selectedPart);
        applyHighlight(this.wireLayer, null, this.hoveredPart, this.selectedPart);
        applyHighlight(this.overlayLayer, null, this.hoveredPart, this.selectedPart);
    }

    syncPartSelection() {
        document.querySelectorAll('[data-part]').forEach(button => {
            const active = button.dataset.part === this.selectedPart;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    updateStep(index, options = {}) {
        if (this.closeup) this.closePart();
        const next = clamp(index, 0, CF_STEPS.length - 1);
        this.currentStep = next;
        if (this.exploded) {
            this.exploded=false;
            const explode=document.getElementById('cf-explode');
            explode.classList.remove('active');
            explode.setAttribute('aria-pressed','false');
        }
        const manual=!options.instant && !this.playTimer;
        this.practice.configure(next, manual);
        this.selectedPart = null;
        this.selectedConnection = null;
        this.clearHoveredPart();
        this.applyHighlights();
        this.resetInspector();
        const step = cfStep(next);
        document.getElementById('cf-step-kicker').textContent = step.kicker.split('·')[0].trim();
        document.getElementById('cf-step-title').textContent = step.title;
        document.getElementById('cf-step-subtitle').textContent = step.subtitle;
        document.getElementById('cf-guide-step').textContent = `${String(next + 1).padStart(2, '0')} / ${String(CF_STEPS.length).padStart(2, '0')}`;
        document.getElementById('cf-progress-current').textContent = String(next + 1).padStart(2, '0');
        document.getElementById('cf-guide-detail').textContent = step.detail;
        document.getElementById('cf-step-note').textContent = step.note;
        document.getElementById('cf-canvas-state').textContent = `步骤 ${String(next + 1).padStart(2, '0')} · ${step.tab || ['控制板', '电机与安装座', '电机走线', '电池座', '电池与插头', '螺旋桨', '整机'][next]}`;
        this.renderStepParts(step);
        this.renderConnections(step);
        this.renderChecks(step);
        this.renderCallouts(step);
        this.applyPartVisibility(!options.instant && !this.reducedMotion);
        this.updateWireVisibility();
        this.updateConnectionOverlays();
        this.updateTimeline();
        const view = step.view ? new THREE.Vector3(...step.view) : next === 2 || this.practice.active ? new THREE.Vector3(.22, -1, .18)
            : (this.cameraTransition?.position ?? this.camera.position).y < 0 ? new THREE.Vector3(.45, .83, 1) : null;
        this.fitCurrentStep(options.instant || this.reducedMotion, options.view || view);
        if (!options.instant && !this.reducedMotion) {
            const title = document.getElementById('cf-step-title');
            title.getAnimations().forEach(a => a.cancel());
            title.animate([{opacity:.25,transform:'translateY(4px)'},{opacity:1,transform:'none'}],
                {duration:210,easing:'ease-out'});
        }
    }

    renderStepParts(step) {
        const root = document.getElementById('cf-step-parts');
        root.replaceChildren(...step.parts.map(id => {
            const part = cfPart(id);
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'cf-step-part';
            button.textContent = part?.shortLabel || id;
            button.dataset.part = id;
            this.bindPartButton(button, id);
            return button;
        }));
        document.getElementById('cf-step-parts-count').textContent = `${step.parts.length} 类`;
        this.syncPartSelection();
    }

    renderConnections(step) {
        const root = document.getElementById('cf-connection-list');
        const connections = step.connections.map(id => CF_CONNECTIONS.find(connection => connection.id === id)).filter(Boolean);
        root.closest('details').hidden = !connections.length;
        if (!connections.length) {
            const empty = document.createElement('p');
            empty.className = 'cf-empty';
            empty.textContent = '本步没有需要插接的线束';
            root.replaceChildren(empty);
            return;
        }
        root.replaceChildren(...connections.map(connection => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `cf-connection-button${this.selectedConnection === connection.id ? ' active' : ''}`;
            button.dataset.connection = connection.id;
            button.innerHTML = `<span class="cf-connection-line" style="background:${connection.color}"></span><span>${connection.label}</span><small>显示</small>`;
            button.addEventListener('click', () => this.selectConnection(connection.id));
            return button;
        }));
    }

    renderChecks(step) {
        const root = document.getElementById('cf-check-list');
        const checked = this.checks.get(step.id) || new Set();
        root.replaceChildren(...step.checks.map((label, index) => {
            const row = document.createElement('label');
            row.className = 'cf-check-row';
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = checked.has(index);
            input.addEventListener('change', () => {
                if (input.checked) checked.add(index);
                else checked.delete(index);
                this.renderCheckCount(step);
            });
            row.append(input, Object.assign(document.createElement('span'), { textContent: label }));
            return row;
        }));
        this.renderCheckCount(step);
    }

    renderCheckCount(step) {
        const count = this.checks.get(step.id)?.size || 0;
        document.getElementById('cf-check-count').textContent = `${count} / ${step.checks.length}`;
    }

    renderCallouts(step) {
        const root = document.getElementById('cf-callouts');
        root.replaceChildren();
        this.calloutNodes = step.callouts.map((callout, index) => {
            const node = document.createElement('div');
            node.className = `cf-callout ${callout.side || 'right'}`;
            node.textContent = callout.label;
            node.dataset.id = callout.id;
            root.append(node);
            return { node, point: cfPoint(callout.point), side: callout.side || 'right', index, total: step.callouts.length };
        });
    }

    updateTimeline() {
        document.getElementById("cf-timeline").style.setProperty("--step",this.currentStep);
        document.querySelectorAll('#cf-timeline button').forEach((button, index) => {
            button.classList.toggle('active', index === this.currentStep);
            button.classList.toggle('done', index < this.currentStep);
            button.setAttribute('aria-current', index === this.currentStep ? 'step' : 'false');
        });
        document.getElementById('cf-prev').disabled = this.currentStep === 0;
        document.getElementById('cf-next').textContent = this.currentStep === CF_STEPS.length - 1 ? '重来 ↺' : '下一步 →';
    }

    fadePart(group, show) {
        let fade=this.fades.get(group);
        if (!fade) {
            const materials=new Map();
            group.traverse(node=>{
                if (!node.isMesh) return;
                for (const m of [].concat(node.material)) {
                    if (!materials.has(m)) materials.set(m,[m.opacity,m.transparent,m.depthWrite]);
                }
            });
            fade={materials,amount:show?0:1};
            this.fades.set(group,fade);
        }
        fade.show=show;
        group.visible=true;
        group.userData.leaving=!show;
    }

    finishFade(group, show) {
        for(const [m,[opacity,transparent,depthWrite]] of this.fades.get(group).materials) {
            Object.assign(m,{opacity,transparent,depthWrite});
        }
        group.visible=show;
        if (!show) for (const slide of this.slides) {
            if (slide.parent===group) slide.userData.installed=false;
        }
        group.userData.leaving=false;
        this.fades.delete(group);
    }

    retiring(group) {
        const offset=group.userData.installOffset;
        if (offset?.lengthSq() && group.position.distanceTo(group.userData.basePosition)<offset.length()*.64)
            return true;
        return this.slides.some(slide=>slide.parent===group &&
            slide.position.length()<slide.userData.explodedOffset.length()*.64);
    }

    updateFades(delta) {
        for(const [group,fade] of this.fades) {
            // Withdraw before fading. The carrier stays pick-inert during the wait.
            if (!fade.show && this.retiring(group)) continue;
            fade.amount=clamp(fade.amount+Math.min(.05,delta)*(fade.show?4.8:-5.8),0,1);
            if (fade.amount===(fade.show?1:0)) {
                this.finishFade(group,fade.show);
                continue;
            }
            const t=fade.amount;
            for(const [m,[opacity]] of fade.materials) {
                m.transparent=true;
                m.depthWrite=false;
                m.opacity=opacity*t*t*(3-2*t);
            }
        }
    }

    applyPartVisibility(animate = false) {
        const step = cfStep(this.currentStep);
        for (const [id, group] of this.groups) {
            const wasVisible = group.visible;
            const optional = cfPart(id)?.optional;
            const requestedOptional = optional && !['velcro','tape'].includes(id) && step.parts.includes(id);
            group.visible = optional
                ? (requestedOptional || this.selectedPart === id)
                : (group.userData.stage <= this.currentStep || this.selectedPart === id);
            if (id==='motors' && this.selectedPart==='motor-wires') group.visible=true;
            if (id==='battery' && this.selectedPart==='battery-wires') group.visible=true;
            const wanted=group.visible;
            const fading=this.fades.has(group);
            if (group.userData.stage>0 && !['motor-wires','battery-wires'].includes(id)) {
                if (animate && (wanted!==wasVisible || fading)) this.fadePart(group,wanted);
                else if (!animate && fading) this.finishFade(group,wanted);
            }
            if (animate && wanted && !wasVisible && group.userData.stage > 0 && !fading) {
                group.userData.stroke=null;
                group.position.copy(group.userData.basePosition).add(group.userData.installOffset || cfPoint([0, 0, .018]));
            }
        }

        for (const slide of this.slides) {
            if (animate && slide.parent.visible && !slide.userData.installed)
                slide.position.copy(slide.userData.explodedOffset);
            slide.userData.installed=slide.parent.visible;
        }

        this.applyPartTransforms(animate);
    }

    applyPartTransforms(animate = true) {
        this.poseWires?.(this.currentStep, this.exploded, !animate || this.reducedMotion ? 1 : 0);
        this.transformsMoving = false;
        for (const group of [...this.groups.values(), ...this.slides]) {
            const target = group.userData.targetPosition || group.userData.basePosition.clone();
            group.userData.targetPosition = target;
            target.copy(group.userData.basePosition);
            const slide=this.slides.includes(group);
            const leaving=slide ? group.parent.userData.leaving : group.userData.leaving;
            if (leaving) target.add(slide ? group.userData.explodedOffset : group.userData.installOffset);
            else if (this.exploded) target.add(group.userData.explodedOffset);
            if (!animate || this.reducedMotion || !(slide ? group.parent : group).visible) {
                group.position.copy(target);
                group.userData.stroke=null;
            }
            else if (!group.position.equals(target)) this.transformsMoving = true;
            else group.userData.stroke=null;
        }
        document.getElementById('cf-mode-label').textContent = this.exploded ? '拆解模式' : '装配模式';
    }

    updatePartTransforms(delta) {
        const alpha = 1 - Math.exp(-10 * Math.min(delta, .05));
        this.poseWires?.(this.currentStep, this.exploded, this.reducedMotion ? 1 : alpha);
        if (!this.transformsMoving) return;
        const props=this.groups.get('props'), cell=this.groups.get('battery');
        const deck=this.groups.get('battery-holder'), pins=this.groups.get('pins');
        const seated=group=>!group?.visible ||
            group.position.distanceToSquared(group.userData.basePosition)<1e-9;
        const returning=g=>g.userData.targetPosition.equals(g.userData.basePosition);
        const state={
            motorPlugsFree:true, powerFree:true,
            propsClear:!props?.visible || returning(props) || props.position.y>=.006,
            armsSeated:this.slides.every(s=>!s.parent.visible || !returning(s) || seated(s)),
            batteryClear:!cell?.visible || cell.userData.targetPosition.x>=-.030 || cell.position.x<-.030,
            holderSeated:[deck,pins].every(g=>!g?.visible || !returning(g) || seated(g))
        };
        for (const j of this.poseWires?.joints.values() || []) {
            if (j.offset.distanceTo(j.free)>.00035)
                state[j.power?'powerFree':'motorPlugsFree']=false;
        }
        let moving=false;
        for (const group of [...this.groups.values(), ...this.slides]) {
            const target=group.userData.targetPosition;
            if (!target || group.position.equals(target)) continue;
            const arm=this.slides.includes(group);
            if (!(arm ? group.parent : group).visible) {
                group.position.copy(target);
                group.userData.stroke=null;
                continue;
            }
            const outbound=!target.equals(group.userData.basePosition);
            if (carrierBlocked({outbound,arm,prop:group===props,battery:group===cell,
                holder:group===deck,pins:group===pins},state)) {
                moving=true;
                group.userData.stroke=null;
                continue;
            }
            if (moveCarrier(group,target,delta)) moving=true;
        }
        this.transformsMoving = moving;
    }

    updateWireVisibility() {
        if (!this.showWires && this.selectedPart?.endsWith('-wires')) return this.closePart();
        for (const {group, cell, connection} of this.wires.values()) {
            const owner = connection.id === 'battery' ? 'body' :
                connection.part === 'motor-wires' ? 'motors' : connection.part;
            group.visible = this.showWires && !!this.groups.get(owner)?.visible;
            if (cell) cell.visible = this.showWires && this.groups.get('battery').visible;
        }
        this.updateConnectionOverlays();
        this.setConnectionOpacity();
    }

    updateConnectionOverlays() {
        const active = cfStep(this.currentStep).connections;
        for (const [id, entry] of this.connectionOverlays) {
            entry.group.visible = !this.practice.active && this.showWires && !this.exploded && (id !== 'battery' || this.currentStep === 6) && active.includes(id)
                && (this.selectedConnection === id || (!this.selectedConnection && this.currentStep === 2));
            entry.material.opacity = this.selectedConnection
                ? (this.selectedConnection === id ? .96 : .07)
                : .55;
        }
    }

    selectConnection(id) {
        this.selectedConnection = this.selectedConnection === id ? null : id;
        this.setConnectionOpacity();
        this.updateConnectionOverlays();
        this.renderConnections(cfStep(this.currentStep));
        const selected = this.selectedConnection ? CF_CONNECTIONS.find(connection => connection.id === this.selectedConnection) : null;
        if (selected) this.openPart(selected.part);
        else this.closePart();
    }

    setConnectionOpacity() {
        for (const [id, entry] of this.wires) {
            const dimmed = this.selectedConnection && this.selectedConnection !== id;
            for (const material of entry.materials || [entry.material]) {
                if (!material) continue;
                material.opacity = dimmed ? .16 : 1;
                material.transparent = !!dimmed;
                material.depthWrite = !dimmed;

            }
        }
    }

    selectPart(id) {
        this.selectedPart = id;
        this.syncPartSelection();
        this.applyHighlights();
    }

    rememberPick(hit) {
        this.pickedInstance = hit.object.userData.instance;
    }

    beginCloseup(id) {
        const instance = this.pickedInstance ?? (id === 'motor-wires' && this.selectedConnection
            ? Number(this.selectedConnection.slice(1)) : 1);
        this.pickedInstance = null;
        const meshes = [];
        this.model.traverse(node => {
            if (!node.isMesh || node.userData.partId !== id) return;
            if (node.userData.instance && node.userData.instance !== instance) return;
            meshes.push(node);
        });
        if (!meshes.length) return;
        // A wire may be parented to a motor and a chip to the board. Use
        // the same isolated layer for rendering and picking without moving either.
        this.closeup = {
            meshes,
            position: (this.cameraTransition?.position ?? this.camera.position).clone(),
            target: (this.cameraTransition?.target ?? this.controls.target).clone(),
            minDistance: this.controls.minDistance,
            near: this.camera.near
        };
        for (const mesh of meshes) mesh.layers.enable(1);
        for (const light of this.scene.children) if (light.isLight) light.layers.enable(1);
        this.camera.layers.set(1);
        this.raycaster.layers.set(1);
        this.controls.minDistance = .003;
        this.camera.near = .0002;
        this.camera.updateProjectionMatrix();
        document.getElementById('cf-callouts').hidden = true;
    }

    endCloseup() {
        for (const mesh of this.closeup.meshes) mesh.layers.disable(1);
        this.camera.layers.set(0);
        this.raycaster.layers.set(0);
        this.controls.minDistance = this.closeup.minDistance;
        this.camera.near = this.closeup.near;
        this.camera.updateProjectionMatrix();
        document.getElementById('cf-callouts').hidden = false;
        this.closeup = null;
    }

    openPart(id) {
        const part = cfPart(id);
        if (!part) return;
        if (this.closeup && this.selectedPart === id) {
            this.pickedInstance = null;
            this.focusSelection();
            return;
        }
        if (this.playTimer) document.getElementById('cf-play').click();
        if (this.closeup) this.closePart();
        this.clearHoveredPart();
        if (id.endsWith('-wires') && !this.showWires) document.getElementById('cf-wires').click();
        this.setPartsExpanded(false);
        this.setGuide(false);
        document.getElementById('cf-inspector-details').open = false;
        this.selectPart(id);
        if (!ljj) this.beginCloseup(id);
        this.applyPartVisibility(!this.closeup && !this.reducedMotion);
        this.updateWireVisibility();
        const inspector = document.getElementById('cf-part-inspector');
        inspector.classList.add('has-selection');
        inspector.inert=false;
        inspector.parentElement.scrollTop = 0;
        document.getElementById('cf-inspector-eyebrow').textContent = '已选零件';
        document.getElementById('cf-inspector-title').textContent = part.label;
        document.getElementById('cf-inspector-role').textContent = part.role;
        document.getElementById('cf-inspector-details').hidden = false;
        document.getElementById('cf-part-close').hidden = false;
        document.getElementById('cf-dialog-category').textContent = `${part.category}${part.optional ? ' · 教学拓展' : ''}`;
        document.getElementById('cf-dialog-quantity').textContent = `数量 · ${part.quantity}`;
        document.getElementById('cf-dialog-install').textContent = part.install;
        document.getElementById('cf-dialog-fact').textContent = part.fact;
        if (this.closeup) this.focusSelection();
    }

    closePart() {
        const previous = this.closeup;
        if (previous) this.endCloseup();
        if (this.selectedConnection) {
            this.selectedConnection = null;
            this.renderConnections(cfStep(this.currentStep));
        }
        this.selectPart(null);
        this.resetInspector();
        this.applyPartVisibility(!previous && !this.reducedMotion);
        this.updateWireVisibility();
        if (previous) {
            this.transitionCamera(previous.position, previous.target);
            // Closing the inspector also resizes the canvas. Keep the user's zoom.
            this.manualFraming = true;
        }
    }

    resetInspector() {
        const inspector = document.getElementById('cf-part-inspector');
        inspector.classList.remove('has-selection');
        inspector.inert=true;
        // Leave the outgoing text in place while the dock collapses.
        this.syncPartSelection();
    }

    visibleBounds(root = this.model) {
        this.scene.updateMatrixWorld(true);
        const bounds = new THREE.Box3();
        root.traverse(node => {
            if (!node.isMesh || !node.geometry || !node.layers.test(this.camera.layers)) return;
            let ancestor = node;
            while (ancestor && ancestor !== root.parent) {
                if (!ancestor.visible) return;
                ancestor = ancestor.parent;
            }
            if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
            const box = node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
            bounds.union(box);
        });
        if (bounds.isEmpty()) bounds.setFromCenterAndSize(cfPoint([0, 0, .012]), new THREE.Vector3(.08, .025, .08));
        return bounds;
    }

    fitDistance(bounds, direction, fill = .96, minimum = .075, center = bounds.getCenter(new THREE.Vector3())) {
        const verticalFov = THREE.MathUtils.degToRad(this.camera.fov);
        const tangentY = Math.tan(verticalFov / 2);
        const tangentX = tangentY * this.camera.aspect;
        const right = new THREE.Vector3().crossVectors(this.camera.up, direction);
        if (right.lengthSq() < 1e-8) right.crossVectors(new THREE.Vector3(0, 0, -1), direction);
        right.normalize();
        const up = new THREE.Vector3().crossVectors(direction, right).normalize();
        let distance = minimum;
        for (const x of [bounds.min.x, bounds.max.x]) {
            for (const y of [bounds.min.y, bounds.max.y]) {
                for (const z of [bounds.min.z, bounds.max.z]) {
                    const corner = new THREE.Vector3(x, y, z).sub(center);
                    const towardCamera = corner.dot(direction);
                    distance = Math.max(distance,
                        towardCamera + Math.abs(corner.dot(right)) / (tangentX * fill),
                        towardCamera + Math.abs(corner.dot(up)) / (tangentY * fill));
                }
            }
        }
        return clamp(distance, minimum, ljj ? this.controls.maxDistance : .70);
    }

    transitionCamera(position, target, instant = false) {
        this.manualFraming = false;
        if (instant || this.reducedMotion) {
            this.cameraTransition = null;
            this.camera.position.copy(position);
            this.controls.target.copy(target);
            this.controls.update();
            return;
        }
        this.cameraTransition = orbitPath(THREE, this.camera.position, this.controls.target,
            position, target, performance.now());
    }

    updateCameraTransition(now) {
        if (this.cameraTransition?.sample(now, this.camera.position, this.controls.target)) {
            this.cameraTransition = null;
            if (this.refitAfterTransition) {
                this.refitAfterTransition = false;
                if (!this.manualFraming && !this.practice.drag && !this.pointers.size)
                    this.fitCurrentStep(false);
            }
        }
    }

    fitCurrentStep(instant = false, directionOverride = null) {
        // Frame the destination, even when the parts are still moving.
        const pending = [];
        const leaving=[];
        for(const [group,fade] of this.fades) if (!fade.show) {
            leaving.push(group);
            group.visible=false;
        }
        if (this.transformsMoving) {
            for (const group of [...this.groups.values(), ...this.slides]) {
                if (!group.visible || !group.userData.targetPosition) continue;
                pending.push([group, group.position.clone()]);
                group.position.copy(group.userData.targetPosition);
            }
        }
        const bounds = this.visibleBounds();
        const focus = bounds.getCenter(new THREE.Vector3());
        const direction = directionOverride?.clone() || this.camera.position.clone().sub(this.controls.target);
        if (direction.lengthSq() < 1e-10) direction.set(.9, .75, 1);
        direction.normalize();
        // Fit the actual silhouette only when reframing. A world-space box
        // includes empty space around the four diagonal arms and parked blades.
        const right = new THREE.Vector3().crossVectors(this.camera.up, direction).normalize();
        const up = new THREE.Vector3().crossVectors(direction, right);
        const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (this.closeup ? .74 : .90);
        const tanX = tanY * this.camera.aspect;
        const point = new THREE.Vector3();
        let distance = this.closeup ? .004 : .075;
        this.model.traverseVisible(node => {
            if (!node.isMesh || !node.layers.test(this.camera.layers)) return;
            const positions = node.geometry.attributes.position;
            for (let i = 0; i < positions.count; i++) {
                point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).sub(focus);
                distance = Math.max(distance, point.dot(direction) + Math.max(
                    Math.abs(point.dot(right)) / tanX, Math.abs(point.dot(up)) / tanY));
            }
        });
        for(const group of leaving) group.visible=true;
        for (const [group, position] of pending) group.position.copy(position);
        if (pending.length) this.model.updateMatrixWorld(true);
        const targetPos = focus.clone().addScaledVector(direction, distance);
        this.transitionCamera(targetPos, focus, instant);
    }

    focusSelection() {
        // A closeup keeps the current viewing direction: the user clicked a
        // part they could already see, so pan and zoom without swinging the
        // camera around the frame to a preset angle.
        this.fitCurrentStep(false);
    }

    resetView() {
        this.controls.autoRotate = false;
        const rotate = document.getElementById('cf-rotate');
        rotate.classList.remove('active');
        rotate.setAttribute('aria-pressed', 'false');
        this.fitCurrentStep(false, new THREE.Vector3(.45, .83, 1));
    }

    bottomView() {
        this.controls.autoRotate = false;
        document.getElementById('cf-rotate').classList.remove('active');
        document.getElementById('cf-rotate').setAttribute('aria-pressed', 'false');
        this.fitCurrentStep(false, new THREE.Vector3(.22, -1, .18));
    }

    topView() {
        this.controls.autoRotate = false;
        const rotate = document.getElementById('cf-rotate');
        rotate.classList.remove('active');
        rotate.setAttribute('aria-pressed', 'false');
        this.fitCurrentStep(false, new THREE.Vector3(-.005, 1, 0));
    }

    frontView() {
        this.controls.autoRotate = false;
        const rotate = document.getElementById('cf-rotate');
        rotate.classList.remove('active');
        rotate.setAttribute('aria-pressed', 'false');
        this.fitCurrentStep(false, new THREE.Vector3(0, .16, 1));
    }

    sideView() {
        this.controls.autoRotate = false;
        const rotate = document.getElementById('cf-rotate');
        rotate.classList.remove('active');
        rotate.setAttribute('aria-pressed', 'false');
        this.fitCurrentStep(false, new THREE.Vector3(1, .16, 0));
    }

    startPlay() {
        if (this.closeup) this.closePart();
        this.practice.leave();
        this.updateConnectionOverlays();
        this.stopPlay();
        this.playTimer = setInterval(() => {
            if (this.currentStep >= CF_STEPS.length - 1) {
                this.stopPlay();
                const play = document.getElementById('cf-play');
                play.setAttribute('aria-pressed', 'false');
                play.innerHTML = '<span>▶</span><span>播放</span>';
                return;
            }
            this.updateStep(this.currentStep + 1);
        }, 3400);
    }

    stopPlay() {
        if (this.playTimer) clearInterval(this.playTimer);
        this.playTimer = null;
    }

    reset() {
        this.stopPlay();
        this.currentStep = 0;
        this.exploded = false;
        this.showWires = true;
        this.showLabels = false;
        this.selectedPart = null;
        this.selectedConnection = null;
        this.pointers.clear();
        this.pointer = null;
        this.clearHoveredPart();
        for (const set of this.checks.values()) set.clear();
        this.controls.autoRotate = false;
        document.querySelectorAll('.cf-tool').forEach(button => button.classList.remove('active'));
        document.getElementById('cf-wires').classList.add('active');
        document.getElementById('cf-wires').setAttribute('aria-pressed', 'true');
        document.getElementById('cf-explode').setAttribute('aria-pressed', 'false');
        document.getElementById('cf-rotate').setAttribute('aria-pressed', 'false');
        document.getElementById('cf-labels').setAttribute('aria-pressed', 'false');
        document.getElementById('cf-callouts').classList.remove('is-visible');
        document.getElementById('cf-play').setAttribute('aria-pressed', 'false');
        document.getElementById('cf-play').innerHTML = '<span>▶</span><span>播放</span>';
        this.setPartsExpanded(false);
        this.setGuide(false);
        this.applyHighlights();
        this.updateStep(0, { view: new THREE.Vector3(.45, .83, 1) });
    }

    resize() {
        const {clientWidth:w,clientHeight:h} = this.canvas.parentElement;
        if (!w || !h || (w===this.viewWidth && h===this.viewHeight)) return;
        const initial = !this.viewWidth;
        this.viewWidth=w;
        this.viewHeight=h;
        this.camera.aspect=w/h;
        this.camera.updateProjectionMatrix();
        // Let CSS scale the backing store during a drawer transition. Allocate
        // the final WebGL buffers once, without resetting a user's zoom.
        if (initial) this.renderer.setSize(w,h,false);
        clearTimeout(this.resizeTimer);
        this.resizeTimer=setTimeout(()=>{
            this.renderer.setSize(w,h,false);
            if (!this.groups.size || this.manualFraming || this.practice.drag || this.pointers.size) return;
            // The inspector drawer settles while the camera is still gliding.
            // Refitting now would restart the transition's easing mid-flight
            // and read as a stutter, so refit once the camera lands.
            if (this.cameraTransition) { this.refitAfterTransition = true; return; }
            this.fitCurrentStep(false);
        },85);
    }

    updateCallouts() {
        if (!this.showLabels) return;
        const rect = this.canvas.getBoundingClientRect();
        for (const { node, point, side, index, total } of this.calloutNodes) {
            this.tmp.copy(point).project(this.camera);
            const visible = this.tmp.z > -1 && this.tmp.z < 1;
            node.style.display = visible ? 'block' : 'none';
            node.style.left = `${(this.tmp.x * .5 + .5) * rect.width}px`;
            node.style.top = `${(-this.tmp.y * .5 + .5) * rect.height}px`;
            const spread = (index - (total - 1) / 2) * 22;
            const lateral = side === 'left' ? -74 : 74;
            node.style.transform = `translate(calc(-50% + ${lateral}px), calc(-50% + ${spread}px))`;
        }
    }

    animate() {
        requestAnimationFrame(() => this.animate());
        const delta = this.clock.getDelta();
        if (document.hidden) return;
        this.updateCameraTransition(performance.now());
        this.updatePartTransforms(delta);
        this.updateFades(delta);
        const blend=this.reducedMotion ? 1 : 1-Math.exp(-28*delta);
        for(const [m,{target,intensity}] of lightTransitions) {
            m.emissive.lerp(target,blend);
            m.emissiveIntensity+=(intensity-m.emissiveIntensity)*blend;
            if (Math.abs(m.emissiveIntensity-intensity)+Math.abs(m.emissive.r-target.r)
                +Math.abs(m.emissive.g-target.g)+Math.abs(m.emissive.b-target.b)<.004) {
                m.emissive.copy(target);
                m.emissiveIntensity=intensity;
                lightTransitions.delete(m);
            }
        }
        if (!this.practice.drag) {
            if (this.cameraTransition) this.camera.lookAt(this.controls.target);
            else this.controls.update();
        }
        this.floorRing.visible = this.camera.position.y > 0;
        this.practice.update();
        this.updateCallouts();
        this.renderer.render(this.scene, this.camera);
    }
}

const Lab = ljj ? profile.createLab(CrazyflieLab) : CrazyflieLab;
window.cfApp = new Lab();
