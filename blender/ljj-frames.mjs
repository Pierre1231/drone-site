import {motion,pose,weights} from '../js/ljj-motion.js';

const frames=[];
for(const stage of [2,4,5,7]) {
    for(let i=1;i<=20;i++) {
        const phase=stage===7?6:stage-i/20;
        const spread=stage===7?i/20:0;
        const offset=Array.from({length:7},(_,j)=>pose(phase,j,j===3?.65:0,spread).offset);
        frames.push({stage,i,c:motion(phase,spread),offset});
    }
}
const table=key=>Array.from({length:1001},(_,i)=>weights(i/1000,key));
console.log(JSON.stringify({frames,pack:table('PackBoard'),weights:table(),telemetry:table('Telemetry')}));
