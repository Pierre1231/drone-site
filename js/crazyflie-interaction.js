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
