export function pointerIsClick(pointer, event, threshold = 6) {
    return !!pointer
        && pointer.id === event.pointerId
        && !pointer.moved
        && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) <= threshold;
}

export function advancePointer(pointer, event, threshold = 6) {
    if (pointer && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > threshold) pointer.moved = true;
    return pointer;
}

export function findPickableId(hits) {
    for (const hit of hits) {
        let object = hit.object;
        let partId = null;
        let visible = true;
        while (object) {
            if (!object.visible || object.userData?.leaving) {
                visible = false;
                break;
            }
            if (!partId && object.userData?.partId) partId = object.userData.partId;
            object = object.parent;
        }
        if (visible && partId) return partId;
    }
    return null;
}

export function highlightColor(partId, hoveredId, selectedId) {
    if (partId === selectedId) return 0xffc36c;
    if (partId === hoveredId) return 0x79d7ff;
    return null;
}

// The detailed GLB batches soldered legs and both rows of long headers
// by material. Split only these small meshes, keeping each triangle intact.
function splitMesh(mesh, field, classify) {
    const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const positions = source.attributes.position;
    const sections = new Map();
    for (let i = 0; i < positions.count; i += 3) {
        const key = classify(positions.getX(i), positions.getY(i), positions.getZ(i));
        if (!sections.has(key)) sections.set(key, []);
        sections.get(key).push(i);
    }
    for (const [key, starts] of sections) {
        const section = mesh.clone(false);
        section.geometry = new source.constructor();
        for (const [name, attr] of Object.entries(source.attributes)) {
            const width = attr.itemSize * 3;
            const values = new attr.array.constructor(starts.length * width);
            starts.forEach((first, index) => {
                const offset = first * attr.itemSize;
                values.set(attr.array.subarray(offset, offset + width), index * width);
            });
            section.geometry.setAttribute(name, new attr.constructor(values, attr.itemSize, attr.normalized));
        }
        section.material = mesh.material.clone();
        section.userData[field] = key;
        mesh.parent.add(section);
    }
    mesh.removeFromParent();
}

export function prepareCloseups(groups, wires) {
    const body = groups.get('body');
    const details = {
        STM32F405_laser_mark: 'mcu', radio_mark: 'radio', BMP388_port: 'pressure',
        USB_opening: 'usb-port', USB_tongue: 'usb-port', USB_retention: 'usb-port'
    };
    body.traverse(node => {
        const id = details[node.name.replace(/\.?\d{3}$/, '')];
        if (id) node.userData.partId = id;
    });
    const legs = body.getObjectByName('IC_tinned_leads');
    if (legs) {
        // The STM32 is underneath. The radio sits between the regulator
        // and the motor driver on the top face (glTF metres, Y up).
        splitMesh(legs, 'partId', (x, y) => {
            if (y < .015) return 'mcu';
            if (x > .005) return 'drivers';
            return x < -.005 ? 'body' : 'radio';
        });
    }
    // The fallback STL combines all four arms into one mesh per part.
    for (const id of ['motors', 'mounts']) {
        const mesh = groups.get(id).children[0];
        if (!mesh?.isMesh || mesh.userData.instance) continue;
        splitMesh(mesh, 'instance', (x, y, z) => {
            if (z > 0) return x > 0 ? 1 : 2;
            return x > 0 ? 4 : 3;
        });
    }
    const headers = [];
    groups.get('pins').traverse(node => { if (node.isMesh) headers.push(node); });
    for (const mesh of headers) splitMesh(mesh, 'instance', (x, y, z) => z > 0 ? 1 : 2);
    for (const node of groups.get('short-pins')?.children ?? []) {
        node.userData.instance = Number(node.name.split('_')[2]);
    }
    for (const node of groups.get('tape').children) {
        node.userData.instance = node.position.x > 0 ? 1 : 2;
    }
    for (const node of groups.get('props').children) {
        const motor = node.userData.propId || node.name.split('_')[0];
        node.traverse(child => { child.userData.instance = Number(motor.slice(1)); });
    }
    for (const {group, connection} of wires.values()) {
        if (connection.part !== 'motor-wires') continue;
        group.traverse(node => {
            node.userData.partId = connection.part;
            node.userData.instance = Number(connection.id.slice(1));
        });
    }
}
