import * as THREE from '../vendor/three/build/three.module.js';
import {readFileSync} from 'node:fs';
import {CF_CONNECTIONS} from '../js/crazyflie-data.js';
import {attachHarness} from '../js/crazyflie-harness.js';

const bytes=readFileSync(new URL('../assets/crazyflie/crazyflie-detailed.glb',import.meta.url));
const end=20+bytes.readUInt32LE(12);
const gltf=JSON.parse(bytes.subarray(20,end));
function read(i) {
    const a=gltf.accessors[i], v=gltf.bufferViews[a.bufferView];
    const Type=({5126:Float32Array,5123:Uint16Array,5125:Uint32Array})[a.componentType];
    return new Type(bytes.buffer,bytes.byteOffset+end+8+v.byteOffset+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1)).slice();
}
export function mesh(name, primitive = 0) {
    const n=gltf.nodes.find(n=>n.name===name);
    const p=gltf.meshes[n.mesh].primitives[primitive];
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(read(p.attributes.POSITION),3));
    g.setIndex(new THREE.BufferAttribute(read(p.indices),1));
    const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    m.name=name;
    if(n.translation)m.position.fromArray(n.translation);
    if(n.rotation)m.quaternion.fromArray(n.rotation);
    m.updateMatrixWorld();
    return m;
}
export function fixture() {
    const groups=new Map(['body','motors','battery'].map(id=>[id,new THREE.Group()]));
    const wires=new Map();
    for(const connection of CF_CONNECTIONS.filter(c=>c.part.endsWith('-wires'))) {
        const group=new THREE.Group();
        const name=connection.id.toUpperCase();
        const root=connection.id==='battery'?'CF_BATTERY_WIRES':'CF_WIRES';
        for(const i of gltf.nodes.find(n=>n.name===root).children) {
            const part=gltf.nodes[i].name;
            if(root==='CF_BATTERY_WIRES'||part.startsWith(name+'_')) group.add(mesh(part));
        }
        wires.set(connection.id,{connection,group});
    }
    return {groups,wires,pose:attachHarness(THREE,groups,wires)};
}
export function rings(lead) {
    const p=lead.geometry.attributes.position;
    const sides=lead.name.endsWith('_lead')?12:10;
    const result=[];
    for(let i=0;i<p.count;i+=sides) {
        const center=new THREE.Vector3();
        for(let k=0;k<sides;k++) center.add(new THREE.Vector3().fromBufferAttribute(p,i+k));
        result.push(center.divideScalar(sides));
    }
    return result;
}
