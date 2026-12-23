import { magnet } from './crazyflie-motion.js?v=28';
import * as THREE from 'three';

// Drag handles share the camera projection with the actual model. The wire
// solves in the carrier frame, independently of zoom, DPR and view rotation.
export class PlugPractice {
    constructor(lab) {
        this.lab=lab;
        this.layer=document.getElementById('cf-plugs');
        this.button=document.getElementById('cf-practice');
        this.status=document.getElementById('cf-plug-status');
        this.handles=[];
        this.button.onclick=()=> {
            if (this.active) {
                this.leave();
                this.lab.updateConnectionOverlays();
                this.lab.resetView();
            } else this.enter(true);
        };
        window.addEventListener('blur',()=>this.cancel());
        window.addEventListener('keydown',e=>{ if(e.key==='Escape') this.cancel(); });
    }
    configure(step, manual) {
        this.leave();
        const joints=this.lab.poseWires?.joints;
        if (!joints) return;
        for (const j of joints.values()) j.manual=null;
        this.button.hidden=step!==2 && step!==6;
        this.handles=[];
        this.layer.replaceChildren();
        for(const j of joints.values()) {
            if(j.connectAt!==step) continue;
            const label=j.power?'电源':j.id.toUpperCase();
            const socket=document.createElement('span');
            socket.className='cf-socket';
            socket.dataset.socket=j.id;
            const plug=document.createElement('button');
            plug.type='button';
            plug.className='cf-plug';
            plug.dataset.plug=j.id;
            plug.setAttribute('aria-label',label+' 插头');
            plug.title=label+' · 拖动插拔，或按回车';
            const h={j,plug,socket,label};
            this.layer.append(socket,plug);
            this.handles.push(h);
            plug.onpointerdown=e=>this.begin(e,h);
            plug.onpointermove=e=>this.move(e);
            plug.onpointerup=e=>this.end(e);
            plug.onlostpointercapture=plug.onpointercancel=()=>this.cancel();
            plug.onclick=e=>{ if(e.detail===0 && !this.drag) this.commit(h,!j.manual); };
        }
        if(manual && this.handles.length && !this.lab.exploded && this.lab.showWires) this.enter(false);
    }
    enter(reframe) {
        const lab=this.lab;
        if (lab.closeup) lab.closePart();
        if(lab.playTimer) document.getElementById('cf-play').click();
        if(lab.exploded) document.getElementById('cf-explode').click();
        if(!lab.showWires) document.getElementById('cf-wires').click();
        if(lab.controls.autoRotate) document.getElementById('cf-rotate').click();
        if(lab.showLabels) document.getElementById('cf-labels').click();
        this.active=true;
        for(const h of this.handles) h.j.manual=false;
        this.button.setAttribute('aria-pressed','true');
        this.button.classList.add('active');
        this.button.textContent='结束练习';
        this.refresh();
        lab.updateConnectionOverlays();
        if(reframe) lab.bottomView();
    }
    leave() {
        this.cancel();
        this.active=false;
        this.layer.hidden=this.status.hidden=true;
        this.button.setAttribute('aria-pressed','false');
        this.button.classList.remove('active');
        this.button.textContent='插拔练习';
        for(const h of this.handles) h.j.manual=null;
    }
    refresh(message='') {
        const completed=this.handles.filter(h=>h.j.manual).length;
        for(const {j,plug,socket} of this.handles) {
            plug.setAttribute('aria-pressed',String(j.manual));
            socket.hidden=j.manual && j!==this.drag?.h.j;
        }
        this.status.hidden=false;
        this.button.textContent=completed===this.handles.length?'结束练习':'自动接好';
        const action = completed===this.handles.length ? '已接好 · 向外拖动拔出' : '拖动橙圈至绿色接口';
        this.status.textContent=message || action+'  '+completed+'/'+this.handles.length;
    }
    project(v) {
        const p=v.clone().project(this.lab.camera);
        return new THREE.Vector2((1+p.x)*this.width/2,(1-p.y)*this.height/2);
    }
    update() {
        if(!this.active) return;
        const lab=this.lab;
        if(lab.closeup || lab.exploded || !lab.showWires) {
            this.layer.hidden=this.status.hidden=true;
            return;
        }
        if(this.status.hidden) this.refresh();
        const underside=lab.camera.position.y<lab.controls.target.y-.018;
        this.layer.hidden=!underside || !!lab.cameraTransition || lab.transformsMoving;
        if(!underside && !lab.cameraTransition) {
            this.status.textContent='切换底视，继续插拔';
            this.oblique=true;
        } else if(underside && this.oblique) {
            this.oblique=false;
            this.refresh();
        }
        if(this.layer.hidden) return;
        this.width=lab.canvas.clientWidth;
        this.height=lab.canvas.clientHeight;
        for(const h of this.handles) {
            const p=this.project(h.j.tip);
            h.target=this.project(h.j.socket);
            if(h.p?.equals(p) && h.previousTarget?.equals(h.target)) continue;
            h.p=p;
            h.previousTarget=h.target;
            h.plug.style.transform=`translate(${p.x}px,${p.y}px) translate(-50%,-50%)`;
            h.socket.style.transform=`translate(${h.target.x}px,${h.target.y}px) translate(-50%,-50%)`;
        }
    }
    begin(e,h) {
        if(this.drag || e.button!==0 || this.lab.pointers.size) return;
        if(this.lab.controls.autoRotate) document.getElementById('cf-rotate').click();
        e.preventDefault();
        this.lab.controls.enabled=false;
        this.lab.clearHoveredPart();
        h.plug.setPointerCapture(e.pointerId);
        const start=new THREE.Vector2(e.clientX,e.clientY);
        const rect=this.lab.canvas.getBoundingClientRect();
        const grab=this.project(h.j.tip).add(new THREE.Vector2(rect.left,rect.top)).sub(start);
        this.drag={id:e.pointerId,h,start,grab,near:h.j.manual};
        h.plug.classList.add('holding');
        this.refresh(h.label+' · '+(h.j.manual?'向外拖动拔出':'对准绿色接口'));
    }
    move(e) {
        const d=this.drag;
        if(!d || d.id!==e.pointerId) return;
        const {h}=d, {j}=h;
        const rect=this.lab.canvas.getBoundingClientRect();
        const point=new THREE.Vector2(e.clientX-rect.left,e.clientY-rect.top).add(d.grab);
        const distance=point.distanceTo(h.target);
        d.travel=d.start.distanceTo(new THREE.Vector2(e.clientX,e.clientY));
        if(d.travel<3) { j.drag=null; return; }
        const freePoint=this.project(j.rest.clone().add(j.free));
        const radius=Math.min(freePoint.distanceTo(h.target)*.48,
            Math.max(12,Math.min(25,this.project(j.rest).distanceTo(h.target)+8)));
        const pull=magnet(distance,point.distanceTo(this.project(j.rest)),radius,d.near);
        d.near=pull.near;
        const ray=new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(2*point.x/rect.width-1,1-2*point.y/rect.height),this.lab.camera);
        const p=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-j.rest.y),new THREE.Vector3());
        if(!p) return;
        j.drag=j.limit(p.sub(j.rest)).multiplyScalar(pull.freedom);
        h.socket.classList.toggle('ready',d.near);
        const wrong=this.handles.some(other=>other!==h && point.distanceTo(other.target)<radius);
        const hint=h.label+' · '+(wrong?'接口不匹配':d.near?'松开接入':j.manual?'松开拔出':'拖向绿色接口');
        if(this.status.textContent!==hint) this.status.textContent=hint;
    }
    end(e) {
        const d=this.drag;
        if(!d || d.id!==e.pointerId) return;
        this.move(e);
        const changed=d.travel>5;
        this.cancel();
        if(changed) this.commit(d.h,d.near);
    }
    commit(h,connected) {
        h.j.manual=!!connected;
        this.refresh();
        this.lab.updateConnectionOverlays();
    }
    cancel() {
        if(!this.drag) return;
        const {h,id}=this.drag;
        this.drag=null;
        h.j.drag=null;
        h.plug.classList.remove('holding');
        h.socket.classList.remove('ready');
        if(h.plug.hasPointerCapture(id)) h.plug.releasePointerCapture(id);
        this.lab.controls.enabled=true;
        this.refresh();
    }
}
