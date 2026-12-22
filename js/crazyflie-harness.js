// Coordinates are glTF Y-up, in metres. Rest geometry comes from the fitted GLB.
const clamp = (x, lo=0, hi=1) => Math.min(hi, Math.max(lo,x));
const smooth = x => clamp(x)**2 * (3 - 2*clamp(x));

// Bind the existing twisted pair to a continuous bend. Reuse its vertices,
// insulation and crimp geometry, including the original fit when seated.
function bindWire(mesh, power, outward) {
    const geometry = mesh.geometry = mesh.geometry.clone();
    const pos = geometry.attributes.position;
    const rest = pos.array.slice();
    const weights = new Float32Array(pos.count * 3);
    // Blender exports the swept tube in continuous cross-section rings.
    // Move a whole section together so the insulation keeps its diameter.
    const sides = mesh.geometry.type === 'TubeGeometry' ? 1 : power ? 12 : 10;
    for (let i=0; i<pos.count; i+=sides) {
        let x=0,y=0,z=0;
        for(let k=i;k<i+sides;k++) {
            x+=pos.getX(k)/sides;
            y+=pos.getY(k)/sides;
            z+=pos.getZ(k)/sides;
        }
        const r=x*outward.x + z*outward.z;
        // The cell lead doubles back under the PCB. Its vertical run carries
        // the horizontal bend, leaving both the exit and the crimp straight.
        // The final clip opens at radius 28.6 mm. Only the last
        // section of motor lead can move once clipped in place.
        const t = power ? clamp((.0208-y)/.012) : clamp((.02845-r)/.0054);
        weights[i*3] = power ? smooth(t)*(.70+.30*smooth((x+.021)/.0056)) : t;
        weights[i*3+1] = power ? smooth((.021-y)/.012) : t;
        weights[i*3+2] = Math.sin(Math.PI*t);
        for(let k=i+1;k<i+sides;k++) weights.copyWithin(k*3,i*3,i*3+3);
    }
    return (delta, sag) => {
        for (let j=0;j<rest.length;j+=3) {
            pos.array[j] = rest[j]+weights[j]*delta.x;
            pos.array[j+1] = rest[j+1]+weights[j+1]*delta.y-sag*weights[j+2];
            pos.array[j+2] = rest[j+2]+weights[j]*delta.z;
        }
        pos.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
    };
}

export function attachHarness(THREE, groups, wires) {
    const joints = new Map();
    const V = THREE.Vector3;
    for (const [id, entry] of wires) {
        const {group, connection} = entry;
        const power = id === 'battery';
        if (!power && connection.part !== 'motor-wires') continue;
        let lead = group;
        if (power) {
            lead = entry.cell = new THREE.Group();
            lead.userData.partId = connection.part;
            for (const child of [...group.children]) {
                if (!child.name.startsWith('board_') && child.name !== 'battery_connector_socket') lead.add(child);
            }
            groups.get('body').add(group);
        }
        groups.get(power ? 'battery' : 'motors').add(lead);
        const [x,y] = connection.points[0];
        const outward = power ? new V(-1,0,0) : new V(x,0,-y).normalize();
        const side = new V(-outward.z,0,outward.x);
        const end = lead.children.find(n => n.name === (power ? 'battery_connector' : id.toUpperCase()+'_motor_connector'));
        const socket = power ? new V(-.01058,.00818,.00645) : outward.clone().multiplyScalar(.0195).setY(.01275);
        const rest = end?.position.clone() ?? socket.clone().addScaledVector(outward,.0025);
        const flexible = [], rigid = [];
        for (const child of lead.children) {
            if (child.geometry && (/_wire_[12]$|_lead$/.test(child.name) || child.geometry.type === 'TubeGeometry')) {
                flexible.push(bindWire(child,power,outward));
            } else if (child.name || child.position.distanceTo(rest)<.006) {
                rigid.push([child,child.position.clone()]);
            }
        }
        const joint = {
            id, lead, socket, rest, power, outward, side, connectAt:power?6:2,
            free:power ? new V(-.0056,0,.0016) : outward.clone().multiplyScalar(.0032).addScaledVector(side,.0046),
            offset:new V(), manual:null, drag:null, fitted:true, initialized:false,
        };
        // Extract axially before moving sideways. Keep the loose motor lead
        // below both retaining hooks and the plug outside the PCB envelope.
        joint.limit = d => {
            const lateral = clamp(d.dot(side),power ? -.003 : -.0047, power ? .003 : .0047);
            const max = power ? .006 : .0016 + lateral*lateral*84;
            const along = clamp(d.dot(outward),0,max);
            const release = smooth(Math.hypot(lateral,along)/.0028);
            const a = Math.max(along, release*(power ? .003 : .001) + (power ? 0 : lateral*lateral*105));
            return outward.clone().multiplyScalar(a).addScaledVector(side,lateral*release);
        };
        joint.paint = () => {
            const d = joint.offset;
            const release = smooth(d.length()/.003);
            const shifted = d.clone();
            shifted.y = -(power ? .0006 : .0023)*release;
            for (const [part,base] of rigid) part.position.copy(base).add(shifted);
            for (const bend of flexible) bend(shifted, release*(power ? .0004 : .00048));
            joint.tip.copy(rest).add(shifted);
        };
        joint.tip = rest.clone();
        joints.set(id,joint);
    }
    const zero = new V();
    const pose = (step, exploded, alpha) => {
        for (const j of joints.values()) {
            j.fitted = !exploded && j.lead.parent.position.lengthSq()<1e-9 && step>=j.connectAt && (j.manual ?? true);
            const target = (!exploded && j.drag) || (j.fitted ? zero : j.free);
            if (j.initialized && j.offset.equals(target)) continue;
            j.initialized=true;
            // A short, frame-rate independent follow keeps sparse pointer
            // events from teleporting the plug across its travel.
            j.offset.lerp(target,j.drag ? 1-(1-alpha)**5 : alpha);
            if (j.offset.distanceToSquared(target)<1e-12) j.offset.copy(target);
            j.paint();
        }
    };
    pose.joints=joints;
    return pose;
}
