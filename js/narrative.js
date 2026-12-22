import * as THREE from '../vendor/three/build/three.module.js';
import { VIEWER_BREAKPOINT, STAGE_NAMES } from './data.js?v=20261018-3';
import { boundsOfInstances, pointsOfInstances } from './catalog.js?v=20261018-3';
import { fitBox, viewportRect } from './framing.js?v=20261018-3';
import { assemblyProgress, completedCount } from './assembly.js?v=20261018-3';

const clamp01 = value => Math.max(0, Math.min(1, value));
const smoothstep = value => value * value * (3 - 2 * value);

export class Narrative {
    constructor(ctx) {
        this.ctx = ctx;
        this.mode = 'narrative';
        this.scroll = window.scrollY;
        this.curTarget = new THREE.Vector3(0, 0.09, 0);
        this.driftTime = 0;
        this.par = { x: 0, y: 0, tx: 0, ty: 0 };
        this.lastCount = -1;
        this.hudCounter = document.getElementById('hud-counter');
        this.hudMode = document.getElementById('hud-mode');
        this.powerLabel = document.getElementById('power-label');
        this.rail = document.getElementById('rail');
        this.totalParts = 0;
        this.snap = { points: [], timer: 0, from: null, lastY: window.scrollY, animating: false, target: 0 };
        this.cards = [...document.querySelectorAll('.stage-card')];
        this.buildRail();
        window.addEventListener('pointermove', event => {
            if (ctx.reducedMotion || ctx.isMobile) return;
            this.par.tx = event.clientX / window.innerWidth * 2 - 1;
            this.par.ty = event.clientY / window.innerHeight * 2 - 1;
        }, { passive: true });
        window.addEventListener('scroll', () => this.onSnapScroll(), { passive: true });
        const cancelSnap = () => { this.snap.animating = false; this.snap.from = null; };
        window.addEventListener('wheel', cancelSnap, { passive: true });
        window.addEventListener('touchstart', cancelSnap, { passive: true });
        document.getElementById('btn-start').onclick = () => this.goToPage(this.snap.points[1]);
        document.getElementById('btn-explore').onclick = () => this.enterDirectory();
        document.getElementById('btn-stage-explore').onclick = () => this.enterDirectory();
        this.measure();
    }

    enterDirectory() {
        // Chapter cards become inert during the scroll, before viewer mode
        // starts. Carry the intended focus across that gap for every entry.
        this.ctx.interactive.focusOnEntry = true;
        this.goToPage(this.metrics.interactive.top);
    }

    buildRail() {
        this.ticks = ['整机介绍', ...STAGE_NAMES, '零件目录'].map((label, index) => {
            const directory = index === STAGE_NAMES.length + 1;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = directory ? 'tick tick-directory' : 'tick';
            const name = document.createElement('span');
            name.className = 'tick-label';
            name.textContent = label;
            name.setAttribute('aria-hidden', 'true');
            const number = document.createElement('span');
            number.textContent = directory ? '→' : String(index).padStart(2, '0');
            button.append(name, number);
            button.setAttribute('aria-label', (index && !directory ? '阶段 ' + index + '：' : '') + label);
            button.onclick = () => directory ? this.enterDirectory() : this.goToPage(this.snap.points[index]);
            this.rail.append(button);
            return button;
        });
    }

    onSnapScroll() {
        const snap = this.snap;
        const y = window.scrollY;
        if (snap.animating) {
            if (Math.abs(y - snap.target) < 3) snap.animating = false;
            snap.lastY = y;
            return;
        }
        if (!snap.timer) snap.from = snap.lastY;
        snap.lastY = y;
        clearTimeout(snap.timer);
        snap.timer = setTimeout(() => this.snapToPage(), 220);
    }

    goToPage(y) {
        if (!Number.isFinite(y)) return;
        clearTimeout(this.snap.timer);
        this.snap.timer = 0;
        this.snap.from = null;
        this.snap.target = Math.min(y, document.documentElement.scrollHeight - window.innerHeight);
        this.snap.animating = true;
        window.scrollTo({ top: this.snap.target, behavior: this.ctx.reducedMotion ? 'instant' : 'smooth' });
    }

    snapToPage() {
        const snap = this.snap;
        snap.timer = 0;
        const y = window.scrollY;
        const dy = y - (snap.from ?? y);
        snap.from = null;
        if (Math.abs(dy) < 6 || this.ctx.reducedMotion || this.mode === 'interactive') return;
        if (snap.points.some(point => Math.abs(point - y) < 24)) return;
        const target = dy > 0 ? snap.points.find(point => point > y + 4) : [...snap.points].reverse().find(point => point < y - 4);
        this.goToPage(target);
    }

    measure() {
        const hero = document.getElementById('sec-hero');
        const sections = [...document.querySelectorAll('.panel.stage')];
        const complete = document.getElementById('sec-complete');
        const interactive = document.getElementById('sec-interactive');
        const vh = window.innerHeight;
        this.metrics = {
            vh,
            hero: { center: hero.offsetTop + hero.offsetHeight / 2 },
            stages: sections.map(section => ({ top: section.offsetTop, height: section.offsetHeight, center: section.offsetTop + section.offsetHeight / 2 })),
            complete: { top: complete.offsetTop, center: complete.offsetTop + complete.offsetHeight / 2 },
            interactive: { top: interactive.offsetTop, center: interactive.offsetTop + interactive.offsetHeight / 2 },
        };
        this.cardPositions = this.cards.map(card => ({ top: card.getBoundingClientRect().top + window.scrollY, height: card.offsetHeight }));
        this.snap.points = [0, ...this.metrics.stages.map(stage => stage.center - vh / 2), complete.offsetTop, interactive.offsetTop];
    }

    onResize() {
        const previousPoints = this.snap.points;
        const previousY = this.snap.animating ? this.snap.target : this.scroll;
        this.measure();
        if (previousPoints.length && previousPoints.some((point, index) => point !== this.snap.points[index])) {
            const y = mapScrollBetweenLayouts(previousY, previousPoints, this.snap.points);
            clearTimeout(this.snap.timer);
            this.snap.timer = 0;
            this.snap.animating = false;
            this.snap.from = null;
            window.scrollTo({ top: y, behavior: 'instant' });
            this.scroll = window.scrollY;
            this.snap.lastY = window.scrollY;
        }
        if (this.ctx.catalog) this.computePoses();
    }

    onModelLoaded() {
        this.totalParts = this.ctx.catalog.total;
        this.measure();
        this.computePoses();
    }

    computePoses() {
        const { ctx } = this;
        const desktop = window.innerWidth >= VIEWER_BREAKPOINT;
        // Labels occupy their full width even when hidden, so hover/focus never
        // changes the camera or lets a chapter label cover the subject.
        const railInset = desktop ? Math.max(60, window.innerWidth - this.rail.getBoundingClientRect().left + 24) : 0;
        const directions = [new THREE.Vector3(0.72, 0.5, 0.68), new THREE.Vector3(1, 0.45, 0.6), new THREE.Vector3(0.32, 1, 0.42), new THREE.Vector3(0.2, 0.4, 1), new THREE.Vector3(-1, 0.28, 0.45)];
        const openingRect = desktop
            ? viewportRect({ left: window.innerWidth * .52, right: railInset, top: window.innerHeight < 550 ? 82 : 110, bottom: 100 })
            : viewportRect();
        const openingBox = desktop ? ctx.catalog.openingBox : ctx.catalog.box.clone().expandByScalar(0.11);
        const poses = [fitBox(ctx.camera, openingBox, openingRect, new THREE.Vector3(0.72, 0.6, 0.8), desktop ? 0.92 : 0.82, desktop ? ctx.catalog.openingPoints : null)];
        poses[0].drift = 0.5;
        ctx.catalog.stages.forEach((instances, index) => {
            const card = this.cards[index].getBoundingClientRect();
            const cardTop = this.cardPositions[index].top - (this.metrics.stages[index].center - this.metrics.vh / 2);
            const rect = desktop
                ? viewportRect({ left: card.right + 24, right: railInset })
                : viewportRect({ top: 82, bottom: Math.max(40, this.metrics.vh - cardTop + 16) });
            const box = boundsOfInstances(instances, true);
            if (index >= 2) box.expandByScalar(index === 4 ? 0.012 : 0.035);
            poses.push(fitBox(ctx.camera, box, rect, directions[index], 0.72));
        });
        this.homePose = fitBox(ctx.camera, ctx.catalog.box, viewportRect({ top: desktop ? 285 : 280, bottom: 80 }), new THREE.Vector3(0.85, 0.65, 1), 0.88, pointsOfInstances(ctx.catalog.instances, true));
        poses.push(this.homePose, this.homePose);
        this.poses = poses;
    }

    samplePose(probe) {
        const centers = [this.metrics.hero.center, ...this.metrics.stages.map(stage => stage.center), this.metrics.complete.center, this.metrics.interactive.center];
        if (probe <= centers[0]) return this.poses[0];
        for (let index = 0; index < centers.length - 1; index++) {
            if (probe <= centers[index + 1] || index === centers.length - 2) {
                const t = smoothstep(clamp01((probe - centers[index]) / (centers[index + 1] - centers[index])));
                return { pos: new THREE.Vector3().lerpVectors(this.poses[index].pos, this.poses[index + 1].pos, t), target: new THREE.Vector3().lerpVectors(this.poses[index].target, this.poses[index + 1].target, t), drift: THREE.MathUtils.lerp(this.poses[index].drift, this.poses[index + 1].drift, t) };
            }
        }
        return this.homePose;
    }

    updateAssembly(sp) {
        if (!this.ctx.catalog) return;
        const vh = this.metrics.vh;
        const probe = sp + vh / 2;
        const heroPresence = clamp01(1 - (probe - this.metrics.hero.center) / vh);
        this.metrics.stages.forEach((stage, index) => {
            const start = stage.center - vh * 0.7;
            const raw = clamp01((probe - start) / (vh * 0.7));
            const approach = clamp01((probe - (start - vh * 0.35)) / (vh * 0.35));
            const instances = this.ctx.catalog.stages[index];
            instances.forEach((instance, j) => {
                instance.assemble = assemblyProgress(raw, j, instances.length);
                instance.presence = Math.max(heroPresence, approach, instance.assemble);
            });
        });
        this.assembledCount = completedCount(this.ctx.catalog.instances);
    }

    setMode(next) {
        if (this.mode === next) return;
        this.mode = next;
        const interactive = next === 'interactive';
        document.body.classList.toggle('interactive-mode', interactive);
        this.ctx.controls.enabled = interactive;
        this.ctx.canvas.style.touchAction = interactive ? 'none' : 'pan-y';
        this.rail.inert = interactive;
        if (interactive) this.ctx.controls.target.copy(this.curTarget);
        this.ctx.interactive.onModeChange(interactive);
    }

    returnToAssembly() {
        this.focusComplete = true;
        this.setMode('narrative');
        this.goToPage(this.metrics.complete.top);
    }

    update(dt) {
        const { ctx } = this;
        if (!this.metrics) return;
        const vh = this.metrics.vh;
        this.scroll += (window.scrollY - this.scroll) * (ctx.reducedMotion ? 1 : 1 - Math.exp(-dt * 7));
        const sp = this.scroll;
        const top = this.metrics.interactive.top;
        const active = this.mode === 'interactive' ? sp > top - vh * 0.25 : sp > top - vh * 0.05;
        this.setMode(active ? 'interactive' : 'narrative');
        const powerCenter = this.metrics.stages[4].center;
        const probePower = sp + vh / 2;
        ctx.ui.powerFocus = this.mode === 'narrative' ? powerFocusAt(probePower, powerCenter, vh) : 0;
        this.updateAssembly(sp);
        if (ctx.catalog && this.assembledCount !== this.lastCount) {
            this.lastCount = this.assembledCount;
            this.hudCounter.textContent = String(this.lastCount).padStart(3, '0') + ' / ' + this.totalParts;
        }
        this.cards.forEach((card, index) => {
            const position = this.cardPositions[index];
            const y = position.top - window.scrollY;
            const visible = y >= 78 && y + position.height <= vh - 24;
            card.classList.toggle('in', visible);
            card.inert = !visible;
        });
        const banner = document.querySelector('.complete-banner');
        const bannerY = this.metrics.complete.top - window.scrollY + banner.offsetTop;
        const bannerVisible = this.assembledCount === this.totalParts && bannerY >= 76 && bannerY + banner.offsetHeight <= vh - 24;
        banner.classList.toggle('in', bannerVisible);
        banner.inert = !bannerVisible;
        if (bannerVisible && this.focusComplete) {
            document.getElementById('btn-explore').focus({ preventScroll: true });
            this.focusComplete = false;
        }
        const probe = sp + vh / 2;
        let activeTick = 0;
        [this.metrics.hero.center, ...this.metrics.stages.map(stage => stage.center)].forEach((center, index) => { if (probe >= center - vh * 0.25) activeTick = index; });
        const chapter = this.mode === 'interactive' ? '零件浏览' : probe >= this.metrics.complete.center - vh * .25 ? '装配完成' : activeTick ? `${String(activeTick).padStart(2, '0')} / 05 · ${STAGE_NAMES[activeTick - 1]}` : '整机介绍';
        if (this.hudMode.textContent !== chapter) this.hudMode.textContent = chapter;
        if (chapter === '装配完成' || this.mode === 'interactive') activeTick = -1;
        this.ticks.forEach((tick, index) => {
            tick.classList.toggle('active', index === activeTick);
            if (index === activeTick) tick.setAttribute('aria-current', 'step');
            else tick.removeAttribute('aria-current');
        });
        this.powerLabel.hidden = true;
        if (this.mode !== 'narrative' || !this.poses) return;
        const pose = this.samplePose(probe);
        this.driftTime += dt;
        const sway = ctx.reducedMotion ? 0 : Math.sin(this.driftTime * Math.PI * 2 / 20) * 0.08 * pose.drift;
        const relative = pose.pos.clone().sub(pose.target);
        const desired = new THREE.Vector3(pose.target.x + relative.x * Math.cos(sway) - relative.z * Math.sin(sway), pose.pos.y, pose.target.z + relative.x * Math.sin(sway) + relative.z * Math.cos(sway));
        this.par.x += (this.par.tx - this.par.x) * (1 - Math.exp(-dt * 4));
        this.par.y += (this.par.ty - this.par.y) * (1 - Math.exp(-dt * 4));
        if (!ctx.reducedMotion && !ctx.isMobile) {
            const right = new THREE.Vector3().crossVectors(pose.target.clone().sub(desired), new THREE.Vector3(0, 1, 0)).normalize();
            desired.addScaledVector(right, this.par.x * relative.length() * 0.025);
            desired.y -= this.par.y * relative.length() * 0.02;
        }
        const damping = ctx.reducedMotion ? 1 : 1 - Math.exp(-dt * 5);
        ctx.camera.position.lerp(desired, damping);
        this.curTarget.lerp(pose.target, damping);
        ctx.camera.lookAt(this.curTarget);
        const battery = ctx.catalog.types.get('电池')?.instances[0];
        if (ctx.ui.powerFocus > .85 && battery?.assemble >= .999) {
            ctx.camera.updateMatrixWorld(true);
            const projected = battery.points.map(point => point.clone().project(ctx.camera));
            const x = (battery.box.getCenter(new THREE.Vector3()).project(ctx.camera).x + 1) * document.documentElement.clientWidth / 2;
            const y = Math.max(...projected.map(point => (1 - point.y) * vh / 2)) + 20;
            this.powerLabel.style.left = `${x}px`;
            this.powerLabel.style.top = `${y}px`;
            this.powerLabel.hidden = false;
        }
    }
}


// Preserve the current chapter and its progress when viewport height changes.
export function mapScrollBetweenLayouts(y, before, after) {
    if (y >= before.at(-1)) return after.at(-1);
    for (let index = 1; index < before.length; index++) {
        if (y <= before[index]) {
            const progress = clamp01((y - before[index - 1]) / (before[index] - before[index - 1]));
            return THREE.MathUtils.lerp(after[index - 1], after[index], progress);
        }
    }
    return 0;
}


/** The cutaway is fully gone before the separate completed-aircraft chapter. */
export function powerFocusAt(probe, center, viewportHeight) {
    const enter = smoothstep(clamp01((probe - (center - viewportHeight * .7)) / (viewportHeight * .35)));
    const exit = smoothstep(clamp01((probe - (center + viewportHeight * .2)) / (viewportHeight * .7)));
    return Math.round(enter * (1 - exit) * 1000) / 1000;
}
