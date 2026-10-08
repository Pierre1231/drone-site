import * as THREE from '../vendor/three/build/three.module.js';

/** Fit all box corners into an unobstructed rectangle, and shift its screen center. */
export function fitBox(camera, box, rect, direction, coverage = 0.68, points = null) {
    const dir = direction.clone().normalize();
    const center = box.getCenter(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * camera.aspect;
    const availableX = Math.max(rect.width / rect.viewportWidth, 0.08) * coverage;
    const availableY = Math.max(rect.height / rect.viewportHeight, 0.08) * coverage;
    let distance = 0.05;
    if (!points) {
        points = [];
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) points.push(new THREE.Vector3(x, y, z));
    }
    for (const corner of points) {
        const point = corner.clone().sub(center);
        distance = Math.max(distance, point.dot(dir) + Math.abs(point.dot(right)) / (tanH * availableX), point.dot(dir) + Math.abs(point.dot(up)) / (tanV * availableY));
    }
    distance *= 1.08;
    const screenX = (rect.left + rect.width / 2) / rect.viewportWidth * 2 - 1;
    const screenY = 1 - (rect.top + rect.height / 2) / rect.viewportHeight * 2;
    const target = center.clone().addScaledVector(right, -screenX * distance * tanH).addScaledVector(up, -screenY * distance * tanV);
    return { pos: target.clone().addScaledVector(dir, distance), target, center, distance, drift: 0.2 };
}

export function viewportRect({ left = 0, top = 76, right = 0, bottom = 40 } = {}) {
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    return { left, top, width: Math.max(1, width - left - right), height: Math.max(1, height - top - bottom), viewportWidth: width, viewportHeight: height };
}
