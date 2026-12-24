import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {CF_STEPS,cfPart,pose,smooth} from './ljj-steps.js?v=pi5-1';
export * from './ljj-steps.js?v=pi5-1';

import {motion,weights} from './ljj-motion.js?v=pi5-1';

const vec=(...a)=>new THREE.Vector3(...a);
const home=()=>vec(.52,.58,1);
const interior=new Set(['01000A-040-003-CR','01000A-040-004-WC']);
const cutaway=new Set(['电池仓','电池挡板','起落架','起落架杆','铝柱 30']);
const closeups=new Set([1,2,4,5]);
const travel=(a,b,d)=>a+THREE.MathUtils.clamp(b-a,-d,d);
// Raspberry Pi 5 is mounted directly on the avionics deck. External cables
// terminate on its USB-C, USB 3.0 and GPIO UART interfaces.
const connectionContext={
    Phase:['电机','电调'], Supply:['分电板','电调'], Signal:['px4飞控','电调'],
    Regulated:['px4飞控','分电板'], CarrierPower:['分电板','Raspberry_Pi_5'],
    Telemetry:['px4飞控','Raspberry_Pi_5'],
    DepthUSB:['Intel_RealSense_Depth_Camera_D435','Raspberry_Pi_5'],
    Pack:['电池','分电板']
};
function lift(id,stage,box) {
    const y=box.getCenter(vec()).y;
    if(id==='电池') return vec(0,0,-.108);
    if(id==='机架底座') return vec();
    if(id==='六角螺柱') return vec(0,y > .07 ? .036 : .012,0);
    if(stage===0) return vec(0,y<.04?-.058:-.029,0);
    if(stage===3 && y<.06) return vec(0,-.08,0);
    if(id==='铝柱') return vec(0,.026,0);
    if(id==='Raspberry_Pi_5'||id==='摄像头底座') return vec(0,.109,0);
    if(id==='Intel_RealSense_Depth_Camera_D435') return vec(0,.1981,0);
    if(stage===4) return vec(0,.109+Math.max(0,y-.112)*1.55,0);
    if(stage===6) return vec(0,id==='6x3 prop' ? .111 : .138,0);
    return vec(0,[0,.022,.048,.085][stage],0);
}
function opacity(item,alpha) {
    if (alpha===item.alpha) return;
    item.alpha=alpha;
    item.node.visible=alpha>.001;
    if (!item.node.visible) return;
    for(const m of item.materials) {
        m.opacity=alpha;
        if (m.transparent !== (alpha<.999)) {
            m.transparent=alpha<.999;
            m.depthWrite=!m.transparent;
            m.needsUpdate=true;
        }
    }
}

// Split only the XT60 at its physical seam. glTF reverses Blender UV V.
function cableSections(node,id) {
    const sections=[];
    const meshes=[];
    node.traverse(m=>{if(m.isMesh) meshes.push(m);});
    for(const key of id==='Pack'?['Pack','PackBoard']:[id]) {
        const section={key:id==='Signal'?node.name:key,node:new THREE.Group(),materials:[],skins:[]};
        node.add(section.node);
        for(const mesh of meshes) {
            const g=mesh.geometry;
            const {uv,position}=g.attributes;
            let child=mesh;
            if(id==='Pack') {
                const indices=[];
                for(const i of g.index.array) if((uv.getY(i)<.5)===(key==='PackBoard')) indices.push(i);
                if(!indices.length) continue;
                child=mesh.clone();
                child.geometry=g.clone().setIndex(indices);
                child.material=mesh.material.clone();
            }
            section.node.add(child);
            section.materials.push(child.material);
            if(['Pack','Supply','Phase'].includes(key)) continue;
            const attr=child.geometry.attributes.position;
            const blend=new Float32Array(position.count*2);
            for(let i=0;i<position.count;i++) blend.set(weights(uv.getX(i),key),2*i);
            attr.setUsage(THREE.DynamicDrawUsage);
            section.skins.push({g:child.geometry,attr,blend,rest:attr.array.slice()});
        }
        sections.push(section);
    }
    if(id==='Pack') for(const mesh of meshes) mesh.removeFromParent();
    return sections;
}
function bend(section,state,visibility) {
    const {base,tip,bow,alpha}=state;
    section.node.position.set(base[0],base[2],-base[1]).multiplyScalar(.001);
    opacity(section,alpha*visibility);
    if(!section.node.visible || !section.skins.length) return;
    if(section.last && tip.every((v,i)=>section.last.tip[i]===v && section.last.bow[i]===bow[i])) return;
    section.last=state;
    for(const {attr,blend,rest,g} of section.skins) {
        const p=attr.array;
        for(let i=0,j=0;i<p.length;i+=3,j+=2) {
            const w=blend[j]*.001,b=blend[j+1]*.001;
            p[i]=rest[i]+tip[0]*w+bow[0]*b;
            p[i+1]=rest[i+1]+tip[2]*w+bow[2]*b;
            p[i+2]=rest[i+2]-tip[1]*w-bow[1]*b;
        }
        attr.needsUpdate=true;
        g.computeBoundingSphere();
        g.computeBoundingBox();
    }
}

export function createLab(Base) {
    return class LjjLab extends Base {
        createConnectionOverlays() {}
        updateConnectionOverlays() {}
        updateWireVisibility() {
            if (!this.showWires && cfPart(this.selectedPart)?.color) this.closePart();
            this.dirty=true;
        }
        applyPartVisibility() { this.dirty=true; }
        applyPartTransforms() {
            if (this.exploded && this.selectedPart && !cfPart(this.selectedPart).color) this.closePart();
            this.dirty=true;
            document.getElementById('cf-mode-label').textContent=this.exploded?'拆解模式':'装配模式';
        }
        async loadModel() {
            this.controls.minDistance=.009;
            this.camera.near=.0015;
            this.controls.maxDistance=4;
            this.camera.far=6;
            this.camera.updateProjectionMatrix();
            this.floorRing.scale.setScalar(3.8);
            this.renderer.shadowMap.enabled=false;
            this.model.name='WRJ-LJJ';
            this.items=[];
            this.phase=0;
            this.spread=0;
            this.isolate=0;
            this.endpoints=new Set();
            this.cutaway=0;
            this.controls.addEventListener('change',()=>{
                const near=this.camera.position.distanceTo(this.controls.target)<.32;
                if(near!==this.near) { this.near=near; this.dirty=true; }
            });
            const draco=new DRACOLoader().setDecoderPath('./vendor/three/examples/jsm/libs/draco/gltf/');
            draco.preload();
            try {
                const {scene}=await new GLTFLoader().setDRACOLoader(draco).loadAsync('./assets/ljj.glb?v=pi5-2');
                scene.updateMatrixWorld(true);
                for(let node of [...scene.children]) {
                    const loom=!!node.userData.loom;
                    const id=loom?node.name.replace(/\d+$/,''):node.userData.part_name;
                    const part=cfPart(id);
                    if(!part) throw Error('未知组件 '+node.name);
                    part.quantity++;
                    let group=this.groups.get(id);
                    if(!group) {
                        group=new THREE.Group();
                        group.userData.partId=id;
                        this.groups.set(id,group);
                        (loom?this.wireLayer:this.model).add(group);
                    }
                    const box=new THREE.Box3().setFromObject(node);
                    if(loom && node.isMesh) {
                        const root=new THREE.Group();
                        root.name=node.name; root.userData=node.userData;
                        node.userData={}; root.add(node); node=root;
                    }
                    const materials=[];
                    node.traverse(mesh=>{
                        if (!mesh.isMesh) return;
                        mesh.material=mesh.material.clone();
                        materials.push(mesh.material);
                    });
                    group.add(node);
                    const hull=[];
                    if (id==='机架底座'||id==='机架顶板') {
                        const extremes=Array(64).fill(-Infinity);
                        node.traverse(mesh=>{
                            if(!mesh.isMesh) return;
                            const p=vec(), attr=mesh.geometry.attributes.position;
                            for(let i=0;i<attr.count;i++) {
                                p.fromBufferAttribute(attr,i).applyMatrix4(mesh.matrixWorld);
                                const bin=Math.floor((Math.atan2(p.z,p.x)+Math.PI)*32/Math.PI)%64;
                                const r=p.x*p.x+p.z*p.z;
                                if(r>extremes[bin]) { extremes[bin]=r; hull[bin]=p.clone(); }
                            }
                        });
                    }
                    const {stage}=part;
                    // The four upward-facing screws are captive in the top deck.
                    const deckScrew=id.includes('M3X6-C') && box.max.y>.114;
                    const layer=deckScrew ? .65 : ({盖板:.66,摄像头底座:.74,摄像头支架:.85,Intel_RealSense_Depth_Camera_D435:1,
                        Raspberry_Pi_5:.38,机架顶板:.65,分电板:.55,'01000A-010-001-PN':1})[id]??0;
                    const sections=loom?cableSections(node,id):null;
                    this.items.push({id,stage,node,loom,box,hull,materials,layer,sections,base:node.position.clone(),
                        offset:loom?vec():lift(id,stage,box)});
                }
                this.renderPartsList();
                this.loading.classList.add('ready');
                this.loading.textContent='模型已加载';
                this.ready=true;
                const showView=()=>{
                    const id=location.hash.slice(1);
                    const part=cfPart(id);
                    const stage=id==='assembled'?6:id==='vision'?4:this.currentStep;
                    this.updateStep(part?.stage ?? stage,{instant:true});
                    if(part) this.openPart(id);
                };
                showView();
                window.addEventListener('hashchange',showView);
            } catch(error) {
                console.error(error);
                this.loading.textContent='LJJ 加载失败，请刷新页面重试';
                this.loading.classList.add('error');
            } finally { draco.dispose(); }
        }
        renderPartsList() {
            super.renderPartsList();
            document.getElementById('cf-parts-count').textContent='37 种 · 17 组线束';
        }
        updateStep(index,options={}) {
            if(!this.ready) { this.currentStep=index; return; }
            if(options.instant||this.reducedMotion) {
                this.phase=THREE.MathUtils.clamp(index,0,6);
                this.spread=0;
            }
            this.selectedNode=null;
            this.detail=closeups.has(index);
            this.deferFit=!this.spread && index===this.phase-1 && [2,4,5].includes(this.phase);
            this.pendingFit=null;
            super.updateStep(index,options);
            this.deferFit=false;
            this.applyPartTransforms();
            if(options.instant) this.updatePartTransforms(0);
        }
        updatePartTransforms(dt) {
            if(!this.ready) return;
            const old=this.phase, spread=this.spread, iso=this.isolate;
            const tick=this.reducedMotion?10:Math.min(.05,dt);
            const distance=Math.abs(this.phase-this.currentStep);
            this.spread=travel(this.spread,Number(this.exploded && !distance),tick*.57);
            if (!this.spread) this.phase=travel(old,this.currentStep,tick*(.68+Math.max(0,distance-1)*.52));
            if(this.pendingFit && this.phase<=this.currentStep+.54) {
                const view=this.pendingFit;
                this.pendingFit=null;
                if(!this.manualFraming) this.fitCurrentStep(false,view);
            }
            const part=cfPart(this.selectedPart);
            const arrived=part && (part.color ? this.phase>=part.stage : this.phase>=part.stage-.35);
            this.isolate=travel(iso,arrived?1:0,tick*4);
            const prevCut=this.cutaway;
            this.cutaway=travel(prevCut,Number(this.phase>4.06&&this.phase<=5&&this.spread<.49),tick*3);
            if(!this.dirty && prevCut===this.cutaway && old===this.phase && spread===this.spread && iso===this.isolate) return;
            this.dirty=false;
            const separation=this.spread;
            const focus=smooth(this.isolate);
            if(this.selectedPart || !focus) {
                this.highlighted=this.selectedPart;
                this.isolatedNode=this.selectedNode;
                if(this.contextId!==this.highlighted || this.contextNode!==this.selectedNode) {
                    this.contextId=this.highlighted;
                    this.contextNode=this.selectedNode;
                    this.endpoints.clear();
                    const contextIds=new Set(connectionContext[this.highlighted]||[]);
                    for(const wire of this.items) {
                        if(!wire.loom || wire.id!==this.highlighted || (this.selectedNode && wire.node!==this.selectedNode)) continue;
                        for(const end of this.items) {
                            if(end.loom || !contextIds.has(end.id)) continue;
                            if(wire.box.intersectsBox(end.box)) this.endpoints.add(end);
                        }
                    }
                }
            }
            const cables=motion(this.phase,separation);
            const picks=[];
            const contextIds=new Set(connectionContext[this.selectedPart]||[]);
            for(const item of this.items) {
                const {node,stage,layer,id,loom}=item;
                const {offset,alpha}=pose(this.phase,stage,layer,separation);
                node.position.copy(item.base).addScaledVector(item.offset,offset);
                node.userData.leaving=stage>this.currentStep;
                let amount=loom?Number(this.showWires):alpha;
                const selected=this.highlighted===id && (!this.isolatedNode || this.isolatedNode===node);
                if (!selected && (cutaway.has(id)||id.includes('M3X10-N')||id.startsWith('hex nuts')))
                    amount*=1-.89*smooth(this.cutaway);
                if (this.highlighted && !selected && !this.endpoints.has(item)
                    && !(contextIds.has(item.id)&&!item.loom)) amount*=1-focus;
                // Copper windings and internal cores account for 2.6M triangles.
                // Their external housings remain visible at overview distances.
                if (interior.has(id) && (!this.near || this.highlighted) && !selected) amount=0;
                if(loom) {
                    for(const section of item.sections) bend(section,cables[section.key],amount);
                    node.visible=item.sections.some(s=>s.node.visible);
                } else opacity(item,amount);
                if(node.visible && !node.userData.leaving && amount>.15) picks.push(node);
            }
            this.pickTargets=picks;
        }
        setHoveredPart(id,point=null) {
            super.setHoveredPart(this.selectedPart ? null : id,point);
        }
        rememberPick(hit) {
            let node=hit?.object;
            while (node && !node.userData.part_name && !node.userData.loom) node=node.parent;
            this.pickedNode=node;
        }
        openPart(id) {
            if(!this.ready) return;
            const part=cfPart(id);
            if(!part) return;
            if(this.playTimer) document.getElementById('cf-play').click();
            if(part.stage>this.currentStep) this.updateStep(Math.max(this.currentStep,part.stage));
            if(part.color&&!this.showWires) document.getElementById('cf-wires').click();
            // A click on one repeated component should frame that instance.
            // The directory uses a representative instance for close inspection.
            const single=this.items.find(item=>item.id===id);
            this.selectedNode=this.pickedNode || (part.quantity>1 && !part.color ? single?.node : null);
            this.pickedNode=null;
            this.clearHoveredPart();
            super.openPart(id);
            this.focusSelection();
        }
        closePart() {
            this.selectedNode=null;
            const had=!!this.selectedPart;
            super.closePart();
            if(had) this.fitCurrentStep();
        }
        selectConnection(id) { this.openPart(id); }
        focusSelection() {
            const stage=cfPart(this.selectedPart)?.stage;
            const view=({px4飞控:vec(.73,1,.42),Signal:vec(.18,1,-.65),
                Pack:vec(-1,.58,-.27),Regulated:vec(.42,.85,-1),Telemetry:vec(1,.54,.74),
                Raspberry_Pi_5:vec(-.58,1,.42),DepthUSB:vec(-.95,.62,1),CarrierPower:vec(-1,.62,-.45)})[this.selectedPart];
            this.fitCurrentStep(false,view || (stage===undefined?null:vec(...CF_STEPS[stage].view)));
        }
        resetView() {
            this.detail=false;
            super.resetView();
        }
        fitCurrentStep(instant=false,view=null) {
            if(!this.ready) return;
            if(this.deferFit && !instant) {
                this.pendingFit=view;
                this.cameraTransition=null;
                this.manualFraming=false;
                return;
            }
            this.pendingFit=null;
            const detail=this.detail&&!this.selectedPart&&!this.exploded;
            const preview=cfPart(this.selectedPart)?.color && this.exploded ? motion(this.currentStep,1) : null;
            const boxes=[];
            const bounds=new THREE.Box3();
            const contextIds=new Set(connectionContext[this.selectedPart]||[]);
            for(const item of this.items) {
                if(item.stage>this.currentStep || (this.selectedPart
                    ? item.id!==this.selectedPart && !contextIds.has(item.id)
                    : item.loom)) continue;
                if(this.selectedNode && item.id===this.selectedPart && item.node!==this.selectedNode) continue;
                if(detail) {
                    if(this.currentStep===1 && !['电调','分电板'].includes(item.id)) continue;
                    if(this.currentStep===2 && !['px4飞控','电调','分电板'].includes(item.id)) continue;
                    if(this.currentStep===4 && item.stage!==4) continue;
                    if(this.currentStep===5 && !['电池','分电板','电池仓'].includes(item.id)) continue;
                }
                const box=item.box.clone();
                if(preview && item.loom) {
                    for(const section of item.sections) {
                        const {base,tip}=preview[section.key];
                        for(const d of [base,base.map((v,i)=>v+tip[i])])
                            box.union(item.box.clone().translate(vec(d[0],d[2],-d[1]).multiplyScalar(.001)));
                    }
                } else if(this.exploded) box.translate(item.offset);
                if(item.hull.length && !this.selectedPart) {
                    item.hull.forEach(p=>{
                        const v=p.clone();
                        if(this.exploded) v.add(item.offset);
                        boxes.push(new THREE.Box3(v,v));
                    });
                } else boxes.push(box);
                bounds.union(box);
            }
            if(detail && this.currentStep===5) {
                const lead=this.items.find(item=>item.id==='Pack').box;
                boxes.push(lead);
                bounds.union(lead);
            }
            if(!boxes.length) return;
            const focus=bounds.getCenter(vec());
            const direction=(view||this.camera.position.clone().sub(this.controls.target)).normalize();
            if(!direction.lengthSq()) direction.copy(home()).normalize();
            const distance=Math.max(...boxes.map(box=>this.fitDistance(box,direction,this.selectedPart ? .76 : detail ? .78 : .94,this.selectedPart ? .014 : .065,focus)));
            this.transitionCamera(focus.clone().addScaledVector(direction,distance),focus,instant);
        }
        startPlay() {
            if(this.currentStep===CF_STEPS.length-1) this.updateStep(0);
            super.startPlay();
        }
        updateCallouts() {
            if (!this.showLabels) return;
            const layer=document.getElementById('cf-callouts');
            layer.hidden=!!this.selectedPart||!!this.spread||this.phase!==this.currentStep;
            super.updateCallouts();
        }
    };
}
