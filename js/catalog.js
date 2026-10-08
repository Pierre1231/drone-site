import * as THREE from '../vendor/three/build/three.module.js';
import { classify, stageIndexOf, STAGES, CATEGORY_META, PART_META } from './data.js?v=20261008-14';

/** Build once, before any assembly/explosion offsets. Each node is one instance. */
export function buildCatalog(meshes) {
    const byNode = new Map();
    const types = new Map();
    const categories = new Map();
    const stages = STAGES.map(() => []);
    for (const mesh of meshes) {
        const node = mesh.userData.partNode;
        if (!node) throw new Error('零件网格缺少逻辑节点');
        let instance = byNode.get(node);
        if (!instance) {
            const partKey = mesh.userData.partName;
            const category = classify(partKey);
            instance = { id: node.uuid, node, partKey, category, meshes: [], stage: stageIndexOf(category), assemble: 0, presence: 1 };
            byNode.set(node, instance);
            stages[instance.stage].push(instance);
            if (!types.has(partKey)) {
                const meta = PART_META[partKey] || { name: '未命名零件', description: '此模型零件尚待工程归类。' };
                types.set(partKey, { partKey, category, ...meta, instances: [] });
            }
            types.get(partKey).instances.push(instance);
            if (!categories.has(category)) categories.set(category, { key: category, ...CATEGORY_META[category], instances: [], types: [] });
            categories.get(category).instances.push(instance);
        }
        instance.meshes.push(mesh);
        mesh.userData.instance = instance;
    }
    for (const type of types.values()) categories.get(type.category).types.push(type);
    for (const category of categories.values()) {
        if (category.assemblyReference) category.assemblyCount = types.get(category.assemblyReference)?.instances.length;
    }
    const instances = [...byNode.values()];
    for (const instance of instances) {
        instance.box = boundsOfInstances([instance]);
        instance.points = pointsOfInstances([instance]);
    }
    const box = boundsOfInstances(instances);
    // Cache the actual initial scatter geometry, including each node's rotation/scale.
    const openingPoints = [];
    for (const mesh of meshes) {
        const offset = (mesh.userData.explodeDir || new THREE.Vector3()).clone()
            .multiplyScalar((mesh.userData.explodeDist || 0) * 1.5)
            .applyMatrix3(new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld));
        openingPoints.push(...pointsOfInstances([{ meshes: [mesh] }]).map(point => point.add(offset)));
    }
    const openingBox = new THREE.Box3().setFromPoints(openingPoints);
    for (const type of types.values()) {
        // An individual instance, never the spread of all repeated parts.
        if (type.measure) type.dimensions = dimensionsOf(type.instances[0].box);
    }
    for (const category of categories.values()) category.box = boundsOfInstances(category.instances);
    return { instances, types, categories, stages, box, openingPoints, openingBox, dimensions: dimensionsOf(box), total: instances.length };
}

export function pointsOfInstances(instances, assembled = false) {
    const points = [];
    for (const instance of instances) {
        if (assembled && instance.points) { points.push(...instance.points); continue; }
        for (const mesh of instance.meshes) {
            mesh.updateWorldMatrix(true, false);
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            const box = mesh.geometry.boundingBox;
            for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
                points.push(new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld));
            }
        }
    }
    return points;
}

export function boundsOfInstances(instances, assembled = false) {
    const box = new THREE.Box3();
    for (const instance of instances) {
        if (assembled && instance.box) box.union(instance.box);
        else for (const mesh of instance.meshes) box.expandByObject(mesh);
    }
    return box;
}

export function dimensionsOf(box) {
    return box.getSize(new THREE.Vector3()).toArray().map(value => Math.round(value * 1000));
}

export function dimensionText(dimensions) {
    return `约 ${dimensions.join(' × ')} mm`;
}
