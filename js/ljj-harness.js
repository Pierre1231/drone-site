// Looms live in assembled world coordinates. Keep them out of part counts,
// selection bounds and explosion vectors.
export function bindHarness(model, catalog) {
    const bundles = [];
    model.traverse(node => {
        if (!node.userData.loom) return;
        const ends = node.userData.loom;
        const instances = ends.flatMap(key => catalog.categories.get(key).instances);
        const materials = [];
        node.traverse(child => {
            if (!child.isMesh) return;
            child.material = child.material.clone();
            child.material.transparent = true;
            child.material.depthWrite = false;
            materials.push(child.material);
        });
        node.visible = false;
        bundles.push({ node, ends, instances, materials, opacity: 0 });
    });
    return (dt, ui, selection, reduced) => {
        for (const bundle of bundles) {
            const { node, ends, instances, materials } = bundle;
            const seated = instances.every(p => p.assemble >= .999 && p.presence >= .99);
            const relevant = !selection || ends.includes(selection);
            const focus = ends.includes('电池') ? 1 : 1 - .94 * (ui.powerFocus || 0);
            const target = seated && ui.explodeProgress < .001 ? focus * (relevant ? 1 : .035) : 0;
            if (target === bundle.opacity) continue;
            // Remove static wires as soon as their sockets separate.
            const step = reduced || !target ? 1 : dt * 4;
            bundle.opacity += Math.max(-step, Math.min(step, target - bundle.opacity));
            node.visible = bundle.opacity > .001;
            for (const mat of materials) {
                mat.opacity = bundle.opacity;
                const transparent = bundle.opacity < .999;
                if (mat.transparent !== transparent) {
                    mat.transparent = transparent;
                    mat.depthWrite = !transparent;
                    mat.needsUpdate = true;
                }
            }
        }
    };
}
