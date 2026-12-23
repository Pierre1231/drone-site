// Reversible assembly clock. Coordinates here use the source CAD axes (mm).
export const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const ramp=(x,a,b)=>smooth((x-a)/(b-a));
export function pose(phase,stage,layer,spread) {
    const wiring=[1,2,4,5].includes(stage);
    const delay=wiring ? 0 : layer*.34;
    const progress=stage===0?1:ramp(phase-stage+1,delay,wiring?.54:delay+.55);
    const opening=ramp(spread,.49,1);
    return {offset:1-progress+progress*opening,alpha:smooth(progress*3)};
}

// The welded power train moves as a unit. Detached control tails stay
// with their ESCs; the XT60 is two independently moving cable halves.
export function motion(phase,spread) {
    const motor=pose(phase,1,0,spread);
    const deck=pose(phase,4,0,spread);
    const pack=pose(phase,5,0,spread);
    const disconnect=stage=>Math.max((stage-phase)/.46,spread/.49);
    const fc=disconnect(2),aux=disconnect(4),battery=disconnect(5);
    const up=ramp(fc,0,.45),back=ramp(fc,.39,1);
    const lift=ramp(aux,0,.46),clear=ramp(aux,.4,1);
    const split=ramp(battery,0,.55),park=ramp(battery,.48,1);
    const power=[0,0,22*motor.offset];
    const carrier=[0,0,109*deck.offset];
    const camera=[0,0,198.1*deck.offset];
    const lead=(base,alpha,tip=[0,0,0],bow=[0,0,0])=>({base,alpha,tip,bow});
    return {
        Phase:lead(power,motor.alpha), Supply:lead(power,motor.alpha),
        ...Object.fromEntries([-1,1,-1,1].map((side,i)=>['Signal'+i,
            lead(power,motor.alpha,[0,24*back,8*up-5*back],
                [side*(i<2?2:3.2)*back,7*back,1.3*up])])),
        Regulated:lead(power,motor.alpha,[-4*back,11*back,6*up-7*back],[-4*back,2*back,-1*up]),
        Pack:lead([0,108*pack.offset,0],pack.alpha),
        PackBoard:lead(power,motor.alpha,[-29*park,10*split+7*park,-power[2]],[4*park,1*split,-.25*power[2]]),
        Telemetry:lead(carrier,deck.alpha,[8*clear,-38*clear,8*lift],[2*clear,-5*clear,0]),
        CarrierPower:lead(carrier,deck.alpha,[-7*clear,-18*clear,7*lift],[-1*clear,-4*clear,0]),
        DepthUSB:lead(camera,deck.alpha,[13*lift,0,0],[2*lift,1*lift,0])
    };
}
export function weights(t,key) {
    const w=key==='PackBoard'?ramp(t,.62,.98):ramp(t,.09,.93);
    return [w,4*w*(1-w)];
}
