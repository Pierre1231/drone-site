const clamp = value => Math.max(0, Math.min(1, value));
export function assemblyProgress(raw, index, count) {
    const stagger = count > 1 ? index / count * 0.45 : 0;
    const value = clamp(raw * 1.45 - stagger);
    return value * value * (3 - 2 * value);
}

export function completedCount(instances) {
    return instances.reduce((sum, instance) => sum + (instance.assemble >= 0.999 ? 1 : 0), 0);
}
