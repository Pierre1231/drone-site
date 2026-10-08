// Opt-in development probe (?profile=1). No visible controls or production sampling.
export function createFrameProbe(canvas) {
    let last = 0;
    let key = '';
    let samples = [];
    return state => {
        const now = performance.now();
        if (state.key !== key) {
            key = state.key;
            samples = [];
            last = now;
            return;
        }
        if (last) samples.push(now - last);
        last = now;
        if (samples.length < 120) return;
        const sorted = [...samples].sort((a, b) => a - b);
        canvas.dataset.frameMetrics = JSON.stringify({
            ...state, fps: +(samples.length * 1000 / samples.reduce((a, b) => a + b, 0)).toFixed(1),
            p95Ms: +sorted[Math.floor(sorted.length * .95)].toFixed(1),
        });
        samples = [];
    };
}
