import * as THREE from '../vendor/three/build/three.module.js';
import { STAGE_NAMES, VIEWER_BREAKPOINT } from './data.js?v=20261008-14';
import { boundsOfInstances, dimensionText, pointsOfInstances } from './catalog.js?v=20261008-14';
import { fitBox, viewportRect } from './framing.js?v=20261008-14';

const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};

export class Interactive {
    constructor(ctx) {
        this.ctx = ctx;
        ctx.interactive = this;
        this.selectedPart = null;
        this.selectedCategory = null;
        this.selectedType = null;
        this.navItems = new Map();
        this.camAnim = null;
        this.lastInteract = -1;
        this.isExploded = false;
        this.manuallyAdjusted = false;
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();
        this.pointer = null;
        this.sidebar = document.getElementById('sidebar');
        this.panel = document.getElementById('info-panel');
        this.viewerUI = document.getElementById('viewer-ui');
        this.bind();
        this.onResize();
    }

    bind() {
        const { ctx } = this;
        ctx.canvas.addEventListener('pointerdown', event => {
            if (!ctx.controls.enabled) return;
            this.camAnim = null;
            this.manuallyAdjusted = true;
            this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, multiple: !!this.pointer };
            this.markInteract();
        });
        ctx.canvas.addEventListener('pointermove', event => {
            if (this.pointer && Math.hypot(event.clientX - this.pointer.x, event.clientY - this.pointer.y) > 6) this.pointer.moved = true;
        });
        ctx.canvas.addEventListener('pointercancel', () => { this.pointer = null; });
        ctx.canvas.addEventListener('pointerup', event => {
            const down = this.pointer;
            this.pointer = null;
            if (down && down.id === event.pointerId && !down.moved && !down.multiple && Math.hypot(event.clientX - down.x, event.clientY - down.y) <= 6) this.onClick(event);
        });
        ctx.canvas.addEventListener('wheel', () => {
            if (!ctx.controls.enabled) return;
            this.camAnim = null;
            this.manuallyAdjusted = true;
            this.markInteract();
        }, { passive: true });
        document.getElementById('btn-explode').onclick = () => {
            this.markInteract();
            this.isExploded = !this.isExploded;
            ctx.ui.explodeTarget = this.isExploded ? 1 : 0;
            document.getElementById('btn-explode').textContent = this.isExploded ? '组装视图' : '爆炸视图';
            document.getElementById('btn-explode').setAttribute('aria-pressed', String(this.isExploded));
            this.pendingRefit = true;
        };
        document.getElementById('btn-reset').onclick = () => this.showWhole();
        document.getElementById('btn-whole').onclick = () => this.showWhole();
        document.getElementById('btn-return').onclick = () => this.ctx.narrative.returnToAssembly();
        document.getElementById('btn-drawer').onclick = () => {
            this.sidebar.classList.toggle('collapsed');
            this.syncDrawer();
            this.refit(true);
        };
        document.getElementById('btn-fullscreen').onclick = async () => {
            try {
                if (document.fullscreenElement) await document.exitFullscreen();
                else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
                else throw new Error('Fullscreen unavailable');
            } catch {
                const status = document.getElementById('viewer-status');
                status.textContent = '当前浏览器无法进入全屏，可继续在页面中查看。';
                clearTimeout(this.statusTimer);
                this.statusTimer = setTimeout(() => { status.textContent = ''; }, 6000);
            }
        };
        document.addEventListener('fullscreenchange', () => {
            const active = !!document.fullscreenElement;
            const button = document.getElementById('btn-fullscreen');
            button.textContent = active ? '退出全屏' : '全屏';
            button.setAttribute('aria-pressed', String(active));
        });
        this.viewerUI.addEventListener('keydown', event => {
            if (event.key === 'Escape' && ctx.controls.enabled) {
                if (this.selectedType) this.selectCategory(this.selectedCategory);
                else this.showWhole();
            }
        });
    }

    onModelLoaded() {
        const list = document.getElementById('part-list');
        list.replaceChildren();
        const groups = [...this.ctx.catalog.categories.values()].sort((a, b) => b.instances.length - a.instances.length);
        for (const category of groups) {
            const button = element('button', 'part-item');
            button.type = 'button';
            button.dataset.category = category.key;
            button.setAttribute('aria-pressed', 'false');
            const count = category.assemblyCount ? `${category.assemblyCount} 组 · ${category.instances.length} 件` : category.instances.length + ' 件';
            button.append(element('span', 'part-name', category.name), element('span', 'part-count', count));
            button.onclick = () => this.selectCategory(category.key);
            list.append(button);
            this.navItems.set(category.key, button);
        }
        document.getElementById('model-size').textContent = '模型包络 · ' + dimensionText(this.ctx.catalog.dimensions);
        this.lastInteract = performance.now();
        // Browser scroll restoration can enter viewer mode before the GLB is ready.
        if (this.ctx.controls.enabled) this.refit();
    }

    markInteract() {
        this.lastInteract = performance.now();
        document.getElementById('hint').classList.add('fade');
    }

    visibleRect() {
        if (!this.narrow) {
            return viewportRect({ left: 300, right: this.panel.hidden ? 20 : 340, top: 110, bottom: 84 });
        }
        const sidebarHeight = this.sidebar.getBoundingClientRect().height;
        const footer = document.getElementById('footer').getBoundingClientRect();
        const footerHeight = Math.max(0, window.innerHeight - footer.top);
        return viewportRect({ top: 120, bottom: sidebarHeight + Math.min(footerHeight, footer.height) + 16 });
    }

    focusBox() {
        if (this.selectedPart) return boundsOfInstances(this.selectedPart);
        return this.isExploded ? boundsOfInstances(this.ctx.catalog.instances) : this.ctx.catalog.box;
    }

    refit(preserveDirection = false) {
        if (!this.ctx.catalog || !this.ctx.controls.enabled) return;
        const direction = preserveDirection ? this.ctx.camera.position.clone().sub(this.ctx.controls.target) : new THREE.Vector3(0.85, 0.65, 1);
        const box = this.focusBox();
        const instances = this.selectedPart || this.ctx.catalog.instances;
        const points = pointsOfInstances(instances, !this.isExploded);
        const pose = fitBox(this.ctx.camera, box, this.visibleRect(), direction, this.selectedPart ? 0.78 : 0.9, points);
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        this.ctx.controls.minDistance = Math.max(0.04, sphere.radius + sphere.center.distanceTo(pose.target) + 0.012);
        this.ctx.controls.maxDistance = Math.max(2, pose.distance * 3);
        this.flyTo(pose.pos, pose.target);
    }

    flyTo(toPos, toTarget, duration = 0.8) {
        if (this.ctx.reducedMotion) {
            this.ctx.camera.position.copy(toPos);
            this.ctx.controls.target.copy(toTarget);
            this.ctx.camera.lookAt(toTarget);
            this.camAnim = null;
            return;
        }
        this.camAnim = { fromPos: this.ctx.camera.position.clone(), fromTarget: this.ctx.controls.target.clone(), toPos: toPos.clone(), toTarget: toTarget.clone(), t: 0, duration };
    }

    highlight(instances, category) {
        this.restoreMaterials();
        this.selectedPart = instances;
        this.selectedCategory = category;
        const selectedMeshes = new Set(instances.flatMap(instance => instance.meshes));
        for (const mesh of this.ctx.parts) {
            if (!selectedMeshes.has(mesh)) {
                if (!mesh.userData.dimMat) {
                    const material = mesh.userData.originalMat.clone();
                    material.transparent = true;
                    material.opacity = 0.12;
                    material.depthWrite = false;
                    material.forceSinglePass = true;
                    mesh.userData.dimMat = material;
                }
                mesh.material = mesh.userData.dimMat;
            }
        }
        this.ctx.renderer.shadowMap.needsUpdate = true;
        this.navItems.forEach((button, key) => {
            button.classList.toggle('active', key === category);
            button.setAttribute('aria-pressed', String(key === category));
        });
    }

    restoreMaterials() {
        this.ctx.parts.forEach(mesh => { mesh.material = mesh.userData.originalMat; });
    }

    clearSelection() {
        this.restoreMaterials();
        this.selectedPart = this.selectedCategory = this.selectedType = null;
        this.navItems.forEach(button => {
            button.classList.remove('active');
            button.setAttribute('aria-pressed', 'false');
        });
        this.panel.hidden = true;
        this.sidebar.dataset.view = 'categories';
        this.ctx.renderer.shadowMap.needsUpdate = true;
        this.syncDrawer();
    }

    showWhole() {
        const previousCategory = this.selectedCategory;
        const restoreFocus = this.panel.contains(document.activeElement);
        this.markInteract();
        this.clearSelection();
        this.manuallyAdjusted = false;
        this.sidebar.classList.remove('collapsed');
        this.syncDrawer();
        this.refit();
        if (restoreFocus) (this.navItems.get(previousCategory) || document.getElementById('btn-drawer')).focus({ preventScroll: true });
    }

    makeButton(text, action, className = 'text-button') {
        const button = element('button', className, text);
        button.type = 'button';
        button.onclick = action;
        return button;
    }

    row(label, value) {
        const row = element('div', 'info-row');
        row.append(element('span', '', label), element('span', '', value));
        return row;
    }

    beginPanel(title, description, backLabel, backAction) {
        const previousFocus = this.panel.contains(document.activeElement);
        this.panel.replaceChildren();
        const navigation = element('div', 'info-navigation');
        navigation.append(this.makeButton(backLabel, backAction), this.makeButton('查看整机', () => this.showWhole()));
        this.panel.append(navigation, element('h2', 'info-title', title), element('p', 'info-description', description));
        this.panel.hidden = false;
        this.sidebar.classList.remove('collapsed');
        this.sidebar.dataset.view = 'details';
        this.syncDrawer();
        this.panel.scrollTop = 0;
        if (previousFocus || this.narrow) navigation.firstElementChild.focus({ preventScroll: true });
    }

    selectCategory(key) {
        const category = this.ctx.catalog.categories.get(key);
        if (!category) return;
        this.markInteract();
        this.highlight(category.instances, key);
        this.selectedType = null;
        this.beginPanel(category.name, category.description, '← 分类目录', () => this.showWhole());
        this.panel.dataset.selection = 'category';
        this.panel.dataset.category = key;
        this.panel.append(this.row('分类零件数', category.instances.length + ' 件'), this.row('零件种类', category.types.length + ' 种'), this.row('装配阶段', STAGE_NAMES[category.instances[0].stage]));
        if (category.assemblyCount) this.panel.append(this.row('整机电机数量', category.assemblyCount + ' 组'), this.row('每组组成零件', category.instances.length / category.assemblyCount + ' 件'));
        this.panel.append(element('h3', 'info-section-title', '包含零件'));
        const list = element('div', 'type-list');
        for (const type of category.types) {
            const button = this.makeButton('', () => this.selectType(type.partKey), 'type-item');
            button.dataset.partKey = type.partKey;
            button.append(element('span', '', type.name), element('span', 'part-count', type.instances.length + ' 件'));
            list.append(button);
        }
        this.panel.append(list);
        this.manuallyAdjusted = false;
        this.refit(true);
    }

    selectType(partKey, instance = null) {
        const type = this.ctx.catalog.types.get(partKey);
        if (!type) return;
        this.markInteract();
        this.highlight(instance ? [instance] : type.instances, type.category);
        this.selectedType = partKey;
        this.beginPanel(type.name, type.description, '← 返回分类', () => this.selectCategory(type.category));
        this.panel.dataset.selection = instance ? 'instance' : 'type';
        this.panel.dataset.partKey = partKey;
        this.panel.dataset.highlightedMeshes = this.selectedPart.reduce((sum, selected) => sum + selected.meshes.length, 0);
        this.panel.append(this.row('所属分类', this.ctx.catalog.categories.get(type.category).name), this.row('装配阶段', STAGE_NAMES[type.instances[0].stage]), this.row('整机同型数量', type.instances.length + ' 件'), this.row('当前选中', (instance ? 1 : type.instances.length) + ' 件'));
        if (type.dimensions) {
            this.panel.append(element('h3', 'info-section-title', '模型包络尺寸'), element('p', 'measurement', dimensionText(type.dimensions)), element('p', 'info-note', '按装配坐标轴 X × Y × Z 测量，数值来自模型几何，非厂家规格。'));
        }
        const details = element('details', 'engineering-details');
        details.append(element('summary', '', '原模型名称 / 工程编号'), element('p', 'engineering-code', partKey));
        this.panel.append(details);
        this.manuallyAdjusted = false;
        this.refit(true);
    }

    selectPart(mesh) {
        const instance = mesh.userData.instance;
        if (instance) this.selectType(instance.partKey, instance);
    }

    onClick(event) {
        if (!this.ctx.controls.enabled) return;
        const rect = this.ctx.canvas.getBoundingClientRect();
        this.mouse.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
        this.raycaster.setFromCamera(this.mouse, this.ctx.camera);
        const hits = this.raycaster.intersectObjects(this.ctx.parts, false).filter(hit => hit.object.visible);
        if (hits.length) this.selectPart(hits[0].object);
        else this.showWhole();
    }

    syncDrawer() {
        const collapsed = this.narrow && this.sidebar.classList.contains('collapsed');
        const button = document.getElementById('btn-drawer');
        button.textContent = collapsed ? '打开零件目录 ↑' : '零件目录 · 收起 ↓';
        button.setAttribute('aria-expanded', String(!collapsed));
        document.getElementById('sidebar-body').inert = collapsed || !this.ctx.controls.enabled;
        const listHidden = this.narrow && this.sidebar.dataset.view === 'details';
        document.getElementById('part-list').inert = listHidden || collapsed || !this.ctx.controls.enabled;
    }

    onResize() {
        const wasNarrow = this.narrow;
        this.narrow = window.innerWidth < VIEWER_BREAKPOINT;
        const destination = this.narrow ? document.getElementById('detail-slot') : this.viewerUI;
        if (this.panel.parentElement !== destination) {
            const focused = this.panel.contains(document.activeElement) ? document.activeElement : null;
            destination.append(this.panel);
            focused?.focus({ preventScroll: true });
        }
        if (!this.narrow) this.sidebar.classList.remove('collapsed');
        this.syncDrawer();
        if (this.ctx.controls.enabled) {
            // Refit in the same viewing direction; layout changes don't reset the orbit.
            this.refit(this.manuallyAdjusted || wasNarrow === this.narrow);
        }
    }

    onModeChange(active) {
        this.viewerUI.inert = !active;
        this.camAnim = null;
        this.pointer = null;
        if (active) {
            this.lastInteract = performance.now();
            this.showWhole();
            document.getElementById('hint').classList.remove('fade');
        } else {
            this.ctx.ui.explodeTarget = this.ctx.ui.explodeProgress = 0;
            this.isExploded = false;
            this.pendingRefit = false;
            this.ctx.controls.autoRotate = false;
            document.getElementById('btn-explode').textContent = '爆炸视图';
            document.getElementById('btn-explode').setAttribute('aria-pressed', 'false');
            this.clearSelection();
        }
        this.syncDrawer();
    }

    update(dt) {
        const { ctx } = this;
        const difference = ctx.ui.explodeTarget - ctx.ui.explodeProgress;
        ctx.ui.explodeProgress = Math.abs(difference) > 0.001 ? ctx.ui.explodeProgress + difference * (ctx.reducedMotion ? 1 : 1 - Math.exp(-dt * 5)) : ctx.ui.explodeTarget;
        if (!ctx.controls.enabled) return;
        if (this.pendingRefit && ctx.ui.explodeProgress === ctx.ui.explodeTarget) {
            this.pendingRefit = false;
            this.refit(true);
        }
        if (this.camAnim) {
            this.camAnim.t += dt;
            const k = Math.min(this.camAnim.t / this.camAnim.duration, 1);
            const ease = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
            ctx.camera.position.lerpVectors(this.camAnim.fromPos, this.camAnim.toPos, ease);
            ctx.controls.target.lerpVectors(this.camAnim.fromTarget, this.camAnim.toTarget, ease);
            if (k >= 1) this.camAnim = null;
        }
        ctx.controls.autoRotate = !ctx.reducedMotion && !this.selectedPart && !this.camAnim && performance.now() - this.lastInteract > 15000;
        ctx.controls.update();
    }
}
