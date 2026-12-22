// Interpolate around the subject. A straight line between opposing views
// passes through the board and triggers OrbitControls' near-distance clamp.
export function orbitPath(THREE, camera, center, destination, focus, startedAt) {
    const from = new THREE.Spherical().setFromVector3(camera.clone().sub(center));
    const to = new THREE.Spherical().setFromVector3(destination.clone().sub(focus));
    // Near a pole, retain the previous heading instead of spinning the board.
    if (Math.sin(to.phi)<.01) to.theta=from.theta;
    const turn = Math.atan2(Math.sin(to.theta-from.theta), Math.cos(to.theta-from.theta));
    const arc = Math.hypot(turn*Math.sin((from.phi+to.phi)/2),to.phi-from.phi);
    const duration = Math.min(710, 300 + arc*150 + 100*Math.abs(Math.log(to.radius/from.radius)));
    const start = center.clone();
    const sphere = new THREE.Spherical();
    return {
        duration, startedAt, position:destination.clone(), target:focus.clone(),
        sample(now, eye, target) {
            const t=Math.max(0,Math.min(1,(now-startedAt)/duration));
            const u=t*t*(3-2*t);
            target.lerpVectors(start,focus,u);
            const radius=from.radius+(to.radius-from.radius)*u;
            // Leave a little more clearance while crossing a wide diagonal.
            sphere.set(radius*(1+Math.min(.10,arc*.05)*Math.sin(Math.PI*u)),
                from.phi+(to.phi-from.phi)*u,from.theta+turn*u);
            eye.setFromSpherical(sphere).add(target);
            return t===1;
        }
    };
}

// The same continuous pull curve applies in both directions. Only the
// acceptance threshold depends on whether we already entered the socket.
export function magnet(distance, seatedDistance, radius, engaged) {
    const ratio=Math.min(distance, seatedDistance/.7)/Math.max(radius,1);
    const u=Math.max(0,Math.min(1,(ratio-.60)/.95));
    return {near:ratio<=(engaged ? 1.16 : 1), freedom:u*u*(3-2*u)};
}

// Advance from the displayed pose, even if the user reversed mid-stroke.
// The remaining distance determines the duration of a partial return.
export function moveCarrier(group, target, dt) {
    const data=group.userData;
    if (group.position.equals(target)) {
        data.stroke=null;
        return false;
    }
    if (!data.stroke?.end.equals(target)) {
        const travel=group.position.distanceTo(target);
        data.stroke={start:group.position.clone(),end:target.clone(),time:0,
            duration:Math.min(.50,.12+1.95*Math.sqrt(travel))};
    }
    const stroke=data.stroke;
    stroke.time+=Math.min(dt,.05);
    const t=Math.min(1,stroke.time/stroke.duration);
    if (t===1) {
        group.position.copy(target);
        data.stroke=null;
        return false;
    }
    group.position.lerpVectors(stroke.start,target,t*t*(3-2*t));
    return true;
}

export function carrierBlocked({outbound,arm,prop,battery,holder,pins},state) {
    if (outbound) {
        if (arm) return !state.motorPlugsFree || !state.propsClear;
        if (battery) return !state.powerFree;
        if (holder || pins) return !state.batteryClear;
    } else {
        if (prop) return !state.armsSeated;
        if (battery) return !state.holderSeated;
    }
    return false;
}
