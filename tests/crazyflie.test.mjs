import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { CF_ROUTES } from '../js/crazyflie-routes.js';
import { CF_CONNECTIONS, CF_PARTS, CF_STEPS } from '../js/crazyflie-data.js';
import { advancePointer, findPickableId, highlightColor, pointerIsClick, prepareCloseups } from '../js/crazyflie-interaction.js';


function readGLB() {
    const bytes = readFileSync(new URL('../assets/crazyflie/crazyflie-detailed.glb', import.meta.url));
    const jsonLength = bytes.readUInt32LE(12);
    return {
        bytes,
        document: JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')),
    };
}


test('Crazyflie steps, parts and connection references are complete', () => {
    const partIds = new Set(CF_PARTS.map(part => part.id));
    assert.equal(partIds.size, CF_PARTS.length);
    const connectionIds = new Set(CF_CONNECTIONS.map(connection => connection.id));
    assert.equal(connectionIds.size, CF_CONNECTIONS.length);
    for (const step of CF_STEPS) {
        for (const part of step.parts) assert.ok(partIds.has(part), `${step.id}: ${part}`);
        for (const connection of step.connections) assert.ok(connectionIds.has(connection), `${step.id}: ${connection}`);
    }
    for (const connection of CF_CONNECTIONS) {
        assert.ok(partIds.has(connection.part));
        assert.ok(connection.points.length >= 2);
        for (const point of connection.points) {
            assert.equal(point.length, 3);
            assert.ok(point.every(Number.isFinite));
        }
    }
    const finalStep = CF_STEPS.at(-1);
    for (const optional of ['velcro', 'tape', 'usb-cable', 'short-pins']) {
        assert.ok(!finalStep.parts.includes(optional), `${optional} must stay out of the standard final assembly`);
    }
});


test('Motor teaching paths run from each motor to its matching connector', () => {
    for (const [index, sx, sy] of [[1, 1, -1], [2, -1, -1], [3, -1, 1], [4, 1, 1]]) {
        const connection = CF_CONNECTIONS.find(item => item.id === `m${index}`);
        const start = connection.points[0];
        const end = connection.points.at(-1);
        assert.ok(Math.abs(Math.hypot(start[0], start[1]) - .0442) < 1e-7);
        assert.ok(Math.abs(start[0] - sx * .03125412) < 1e-6 && Math.abs(start[1] - sy * .03125412) < 1e-6);
        assert.ok(Math.abs(end[0] - sx * .01378858) < 1e-6);
        assert.ok(Math.abs(end[1] - sy * .01378858) < 1e-6);
        assert.ok(start[2] < end[2]);
        assert.deepEqual(connection.points, CF_ROUTES[`m${index}`]);
    }
});


test('Optimized GLB keeps every assembly group and excludes the preview studio', () => {
    const { bytes, document } = readGLB();
    const nodes = new Set(document.nodes.map(node => node.name));
    for (const name of [
        'CF_BODY', 'CF_MOTORS', 'CF_MOUNTS', 'CF_PINS', 'CF_BATTERY_HOLDER',
        'CF_BATTERY', 'CF_BATTERY_WIRES', 'CF_FOAM', 'CF_WIRES', 'CF_PROPS',
        'CF_VELCRO', 'CF_TAPE', 'CF_USB_CABLE', 'CF_SHORT_PINS',
        'STM32F405_main_MCU', 'nRF51822_radio_MCU', 'BMI088_IMU',
        'BMP388_pressure_sensor', 'integrated_motor_driver', 'USB_micro_B_shell',
        'short_header_1_pin_10', 'short_header_2_pin_10', 'service_usb_a_shell',
    ]) assert.ok(nodes.has(name), name);
    for (let index = 1; index <= 4; index++) {
        assert.ok(nodes.has(`M${index}_wire_1`));
        assert.ok(nodes.has(`M${index}_wire_2`));
        assert.ok(!nodes.has(`M${index}_wire_3`));
    }
    assert.ok(![...nodes].some(name => name?.startsWith('Preview_')));
    const triangles = document.meshes.reduce((total, mesh) => total + mesh.primitives.reduce((sum, primitive) => {
        return sum + (primitive.indices === undefined ? 0 : document.accessors[primitive.indices].count / 3);
    }, 0), 0);
    assert.ok(triangles > 50000 && triangles < 100000, `triangle count ${triangles}`);
    assert.ok(bytes.length < 4 * 1024 * 1024, `GLB size ${bytes.length}`);
    assert.equal(statSync(new URL('../assets/crazyflie/crazyflie-detailed.glb', import.meta.url)).size, bytes.length);
});


test('Canvas clicks are separated from OrbitControls drags', () => {
    const pointer = { id: 7, x: 100, y: 100, moved: false };
    advancePointer(pointer, { clientX: 103, clientY: 104 });
    assert.equal(pointer.moved, false);
    assert.equal(pointerIsClick(pointer, { pointerId: 7, clientX: 103, clientY: 104 }), true);
    advancePointer(pointer, { clientX: 112, clientY: 104 });
    assert.equal(pointer.moved, true);
    assert.equal(pointerIsClick(pointer, { pointerId: 7, clientX: 112, clientY: 104 }), false);
    assert.equal(pointerIsClick(pointer, { pointerId: 8, clientX: 100, clientY: 100 }), false);
    assert.equal(pointerIsClick(null, { pointerId: 7, clientX: 100, clientY: 100 }), false);
});


test('Picking walks up to a visible assembly group and ignores hidden parts', () => {
    const hiddenRoot = { visible: false, userData: { partId: 'battery' }, parent: null };
    const hiddenMesh = { visible: true, userData: { partId: 'battery' }, parent: hiddenRoot };
    const visibleRoot = { visible: true, userData: { partId: 'motors' }, parent: null };
    const visibleGroup = { visible: true, userData: {}, parent: visibleRoot };
    const visibleMesh = { visible: true, userData: {}, parent: visibleGroup };
    assert.equal(findPickableId([{ object: hiddenMesh }, { object: visibleMesh }]), 'motors');
    assert.equal(findPickableId([{ object: hiddenMesh }]), null);
    visibleGroup.visible = false;
    assert.equal(findPickableId([{ object: visibleMesh }]), null);
});


test('Hover and selection highlights have distinct, stable priority', () => {
    assert.equal(highlightColor('motors', 'motors', null), 0x79d7ff);
    assert.equal(highlightColor('motors', null, 'motors'), 0xffc36c);
    assert.equal(highlightColor('motors', 'motors', 'motors'), 0xffc36c);
    assert.equal(highlightColor('body', 'motors', 'battery'), null);
});

test('Crazyflie closeups keep a full header row, paired blades and hubs, and the selected motor lead', async () => {
    const {fixture, mesh} = await import('./cf-geometry.mjs');
    const {Group, Box3} = await import('../vendor/three/build/three.module.js');
    const {groups, wires} = fixture();
    for (const id of ['mounts', 'pins', 'props', 'tape']) groups.set(id, new Group());
    const pins = groups.get('pins');
    pins.add(mesh('official_long_pin_headers'), mesh('official_long_pin_headers', 1));
    groups.get('props').add(mesh('M1_CCW'), mesh('M1_hub'), mesh('M2_CW'), mesh('M2_hub'));
    groups.get('body').add(mesh('IC_tinned_leads'), mesh('BMP388_port'));
    prepareCloseups(groups, wires);
    for (const instance of [1, 2]) {
        const row = pins.children.filter(node => node.userData.instance === instance);
        assert.equal(row.length, 2);
        for (const section of row) {
            const box = new Box3().setFromObject(section);
            assert.ok(box.min.x < -.009 && box.max.x > .009);
            assert.ok(instance === 1 ? box.min.z > .009 : box.max.z < -.009);
        }
        const prop = groups.get('props').children.filter(node => node.userData.instance === instance);
        assert.deepEqual(prop.map(node => node.name), instance === 1 ? ['M1_CCW','M1_hub'] : ['M2_CW','M2_hub']);
        assert.ok(wires.get('m'+instance).group.children.every(node => node.userData.instance === instance));
    }
    const body = groups.get('body');
    assert.equal(body.getObjectByName('BMP388_port').userData.partId, 'pressure');
    const legs = body.children.filter(node => node.name === 'IC_tinned_leads');
    assert.deepEqual(legs.map(node => node.userData.partId).sort(), ['body','drivers','mcu','radio']);
});

test('Each fitted prop shares its motor axis and each teaching route ends at its board socket', () => {
    const { document } = readGLB();
    const positions = new Map(document.nodes.map(node => [node.name, node.translation]));
    for (let i = 1; i <= 4; i++) {
        const [x, , z] = positions.get(`official_motor_${i}`);
        const rotor = `M${i}_${i % 2 ? 'CCW' : 'CW'}`;
        for (const name of [rotor, `M${i}_hub`, `motor_${i}_shaft`]) {
            const [px, , pz] = positions.get(name);
            assert.ok(Math.hypot(px - x, pz - z) < 1e-6, name);
        }
        const [rx, ry, rz] = CF_ROUTES[`m${i}`].at(-1);
        const [sx, sy, sz] = positions.get(`M${i}_socket`);
        // Blender Z-up to glTF Y-up.
        assert.ok(Math.hypot(sx - rx, sy - rz, sz + ry) < 1e-6, rotor);
    }
});

test('Wire ends follow their carrier through installation, unplugging and explosion', async () => {
    const {fixture, rings} = await import('./cf-geometry.mjs');
    const {groups,wires,pose}=fixture();
    const power = wires.get('battery');
    const roots = new Map();
    for(const joint of pose.joints.values()) {
        for(const part of joint.lead.children.filter(m=>/_wire_[12]$|_lead$/.test(m.name))) {
            roots.set(part,rings(part)[0]);
        }
    }
    assert.equal(roots.size,10);
    assert.equal(power.group.parent,groups.get('body'));
    assert.equal(power.cell.parent,groups.get('battery'));
    assert.equal(power.group.children.length,3);
    assert.equal(power.cell.children.length,7);
    assert.equal(CF_PARTS.find(p=>p.id==='motor-wires').stage,1);
    assert.equal(CF_PARTS.find(p=>p.id==='battery-wires').stage,0);
    for (const step of [0,1,2,3,4,5,6,5,2,1,6]) {
        for (const exploded of [false,true]) {
            pose(step,exploded,1);
            for (const [id, wire] of wires) {
                const lead = wire.cell || wire.group;
                const plugged = !exploded && step >= (id==='battery' ? 6 : 2);
                assert.equal(lead.parent,groups.get(wire.cell?'battery':'motors'));
                const joint=pose.joints.get(id);
                assert.equal(joint.tip.distanceTo(joint.rest)<1e-7,plugged);
                for(const part of lead.children) {
                    if(roots.has(part)) assert.ok(rings(part)[0].distanceTo(roots.get(part))<1e-7);
                }
            }
        }
    }
});

test('Both motor wire centrelines clear the clips throughout a connection cycle', async () => {
    const {fixture,mesh,rings}=await import('./cf-geometry.mjs');
    const {Raycaster}=await import('../vendor/three/build/three.module.js');
    const {pose}=fixture();
    const ray=new Raycaster();
    for (const joint of pose.joints.values()) {
        if (joint.power) continue;
        const mount=mesh('CF21_mount_'+joint.id[1]);
        const pair=joint.lead.children.filter(o=>o.name.includes('_wire_'));
        assert.equal(pair.length,2);
        for(let frame=0;frame<=10;frame++) {
            joint.drag=joint.free.clone().multiplyScalar(frame/10);
            pose(6,false,1);
            for(const conductor of pair) {
                const path=rings(conductor);
                let length=0;
                for(let k=1;k<path.length;k++) {
                    const segment=path[k].clone().sub(path[k-1]);
                    ray.far=segment.length();
                    length+=ray.far;
                    ray.set(path[k-1],segment.normalize());
                    assert.equal(ray.intersectObject(mount).length,0,conductor.name+' at '+frame);
                }
                assert.ok(length>.029 && length<.031);
            }
        }
    }
});

test('Moving power plug and insulation clear the board-side conductors', async () => {
    const {fixture,rings}=await import('./cf-geometry.mjs');
    const {Box3}=await import('../vendor/three/build/three.module.js');
    const {pose,wires}=fixture();
    const joint=pose.joints.get('battery');
    const fixed=wires.get('battery').group.children.filter(m=>m.name.endsWith('_lead')).flatMap(rings);
    const moving=joint.lead.children.filter(m=>m.name.endsWith('_lead'));
    for(const side of [-1,0,1]) {
        for(let i=0;i<=10;i++) {
            joint.drag=joint.limit(joint.free.clone().addScaledVector(joint.side,side*.015)).multiplyScalar(i/10);
            pose(6,false,1);
            const box=new Box3().setFromObject(joint.lead.getObjectByName('battery_connector'));
            for (const a of fixed) assert.ok(box.distanceToPoint(a)>.00067);
            for(const lead of moving) {
                const path=rings(lead);
                for(const a of fixed) for(const b of path) assert.ok(a.distanceTo(b)>.0012);
                const length=path.slice(1).reduce((sum,b,k)=>sum+b.distanceTo(path[k]),0);
                assert.ok(length>.021 && length<.0235);
            }
        }
    }
});

test('A view change arcs around the drone and can reverse from the current frame', async()=>{
    const T=await import('../vendor/three/build/three.module.js');
    const {orbitPath}=await import('../js/crazyflie-motion.js');
    const V=T.Vector3;
    const eye=new V(.01,.19,.02), focus=new V(0,.01,0);
    const start=eye.clone(), center=focus.clone();
    const end=new V(.021,-.16,.03), target=new V(.002,.015,0);
    const motion=orbitPath(T,eye,focus,end,target,0);
    for(let i=0;i<=60;i++) {
        motion.sample(motion.duration*i/60,eye,focus);
        assert.ok(eye.distanceTo(focus)>.17);
        if(i===30) {
            const before=eye.clone();
            const reverse=orbitPath(T,eye,focus,start,center,100);
            reverse.sample(100,eye,focus);
            assert.ok(before.distanceTo(eye)<1e-10);
        }
    }
    assert.ok(end.distanceTo(eye)<1e-10 && target.distanceTo(focus)<1e-10);
});

test('Fading parts cannot intercept clicks on newly visible parts',()=>{
    const hidden={visible:true,userData:{partId:'props',leaving:true}};
    const visible={visible:true,userData:{partId:'body'}};
    assert.equal(findPickableId([{object:hidden},{object:visible}]),'body');
});

test('Plug attraction is continuous across the capture boundary and resists jitter', async()=>{
    const {magnet}=await import('../js/crazyflie-motion.js');
    assert.equal(magnet(0,15,20,false).freedom,0);
    assert.equal(magnet(40,40,20,false).freedom,1);
    assert.equal(magnet(21,20,20,false).near,false);
    assert.equal(magnet(21,20,20,true).near,true);
    assert.equal(magnet(24,20,20,true).near,false);
    for(let d=1;d<40;d++) {
        const before=magnet(d-1,40,20,true).freedom;
        const after=magnet(d,40,20,false).freedom;
        assert.ok(after>=before && after-before<.08);
    }
});

test('carrier reversals keep the displayed pose and settle at every frame rate',async()=>{
    const {Vector3}=await import('../vendor/three/build/three.module.js');
    const {moveCarrier}=await import('../js/crazyflie-motion.js');
    const home=new Vector3(),away=new Vector3(-.035,0,0);
    const positions=[30,60,120].map(fps=>{
        const g={position:home.clone(),userData:{}};
        for(let i=0;i<fps/5;i++) moveCarrier(g,away,1/fps);
        const x=g.position.x;
        for(const next of [home,away,home]){
            const pose=g.position.clone();
            moveCarrier(g,next,0);
            assert.ok(g.position.equals(pose));
            moveCarrier(g,next,1/fps);
        }
        for(let i=0;i<fps;i++) moveCarrier(g,home,1/fps);
        assert.ok(g.position.equals(home));
        return x;
    });
    assert.ok(Math.max(...positions)-Math.min(...positions)<1e-10);
});

test('unplug before extraction and seat supports before refitting',async()=>{
    const {carrierBlocked}=await import('../js/crazyflie-motion.js');
    for(const [part,key,outbound] of [['arm','motorPlugsFree',true],['arm','propsClear',true],
        ['battery','powerFree',true],['holder','batteryClear',true],['pins','batteryClear',true],
        ['prop','armsSeated',false],['battery','holderSeated',false]]){
        const flags={outbound,[part]:true},state={propsClear:true,motorPlugsFree:true};
        assert.equal(carrierBlocked(flags,{...state,[key]:false}),true);
        assert.equal(carrierBlocked(flags,{...state,[key]:true}),false);
    }
});
