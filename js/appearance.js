/** Original materials remain authoritative, including their native transparency. */
export function applyNarrativeAppearance(mesh, presence, powerFocus = 0) {
    const original = mesh.userData.originalMat;
    // A temporary cutaway, confined to the power chapter. The battery stays solid.
    const key = mesh.userData.partName;
    const focusedOpacity = key === '电池' ? 1 : key === '电池仓' ? .20 : key === '电池挡板' ? .35 : .04;
    const visibility = presence * (1 - powerFocus * (1 - focusedOpacity));
    original.opacity = mesh.userData.baseOpacity * visibility;
    const transparent = mesh.userData.baseTransparent || visibility < 0.999;
    if (original.transparent !== transparent) {
        original.transparent = transparent;
        original.needsUpdate = true;
    }
    original.depthWrite = (mesh.userData.baseDepthWrite ?? true) && visibility >= .999;
    mesh.castShadow = visibility > 0.6;
}
