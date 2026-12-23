import {classify, PART_META} from './data.js?v=pi5-1';

export const CF_SPECS = [
    {label:'机型',value:'WRJ-LJJ'}, {label:'零件',value:'230 件'}, {label:'线束',value:'17 组'}
];
export const CF_SOURCES = [
    {label:'CUAV X7+ Pro',href:'https://www.cuav.net/x7-plus-pro/'},
    {label:'X7+ Pro 接口图',href:'https://www.cuav.net/wp-content/uploads/images/product/controller/x7-plus-pro/x7-plus-pro-pinouts.webp'},
    {label:'Raspberry Pi 5',href:'https://www.raspberrypi.com/products/raspberry-pi-5/'},
    {label:'分电板',href:'https://holybro.com/products/pixhawk-4-power-module-pm07'},
    {label:'旧版滚动展示',href:'./ljj-scroll.html'}
];
const rows = [
    ['机架','底架与起落架','辨认底板、电池仓和四个电机安装位。','底板承载动力系统，起落架在下方留出电池空间。',[.52,.69,1],['底板',0,0,58],['起落架',-58,-75,22]],
    ['动力','电机与电调','每个电调通过三根相线连接一台电机。','分电板把电力分到四个电调。沿机臂查看红黑线和黑色三相线。',[.18,1,.36],['电调',56,-56,62],['分电板',0,72,67]],
    ['飞控','飞控与信号线','沿黑白线查看飞控与四个电调的连接。','以 CUAV X7+ Pro 为参考。银色上盖朝上，绿色插座在机头一端，黑白线接到后部排针。',[.08,1,.25],['飞控',0,0,98],['信号线',-28,30,77]],
    ['顶板','支柱与防护圈','合上顶板，检查线束是否避开支柱。','上下防护圈由铝柱连接。拆解后可以从侧面观察层间空间。',[.48,.53,1],['顶板',0,0,110],['支柱',-38,-38,84]],
    ['视觉','树莓派 5 与相机','查看树莓派 5、USB 线束和双目相机。','D435 接蓝色 USB 3.0 口，PX4 的 TELEM2 接 GPIO 串口。分电板经独立稳压模块为树莓派 USB-C 口供电。',[-.82,.57,1],['相机',0,-24,170],['树莓派 5',0,0,127]],
    ['电池','电池与主电源线','从底部观察电池仓和黄色插头。','粗线连接分电板，旁边的白色小插头是电池平衡接口。',[1,-.36,-.49],['电池',0,0,38],['主电源',0,98,42]],
    ['整机','桨叶与整机检查','检查桨叶与防护圈的间距。','关闭走线可对比机械结构。点击零件查看细节，按 Esc 返回整机。',[.52,.58,1],['桨叶',97,-97,80],['相机',0,-24,170]]
];
export const CF_CONNECTIONS = [
    ['Phase','电调 → 电机',1,'#aebdca'],['Supply','分电板 → 电调',1,'#ef7458'],
    ['Signal','飞控 → 电调',2,'#e1dbca'],['Regulated','分电板 → 飞控',2,'#f3b65d'],
    ['CarrierPower','稳压供电 → 树莓派 5 USB-C',4,'#fb7761'],['Telemetry','PX4 TELEM2 ↔ 树莓派 5 GPIO UART',4,'#f1c56d'],
    ['DepthUSB','D435 → 树莓派 5 USB 3.0',4,'#9ab4cc'],['Pack','电池 → 分电板',5,'#f37752']
].map(([id,label,stage,color])=>({id,label,stage,color,part:id}));
export function stageOf(id) {
    if (id==='01000A-010-001-PN'||id==='6x3 prop') return 6;
    if (id==='电池') return 5;
    if (id==='盖板'||id.startsWith('铜柱')) return 4;
    if (['机架顶板','铝柱'].includes(id)||id.includes('M3X6-C')) return 3;
    if (id==='六角螺柱') return 1;
    return ({电机:1,电调:1,分电板:1,飞控:2,计算平台:4,双目相机:4})[classify(id)]??0;
}
export const CF_STEPS=rows.map(([tab,title,subtitle,detail,view,...marks],i)=>({
    id:i,kicker:'0'+(i+1)+' / 07 · '+tab,tab,title,subtitle,detail,view,
    callouts:marks.map(([label,...xyz],n)=>({label,id:n,side:n?'left':'right',point:xyz.map(v=>v/1000)})),
    note:'LJJ 树莓派 5 改装预览。接口与布线为示意，请勿据此实机接电。',
    checks:marks.map(([name])=>'找到'+name+'的位置'),
    parts:Object.keys(PART_META).filter(id=>stageOf(id)===i),
    connections:CF_CONNECTIONS.filter(c=>c.stage===i||i===6).map(c=>c.id)
}));
const wireRoles={
    Signal:'后排 M1–M4 白线接信号，黑线接地。电机顺序仅作示意。',
    Regulated:'Power A 为六针模拟电源口。两根地线、两根采样线和两根稳压供电线。',
    Telemetry:'本方案使用 TELEM2。白线从飞控 TX 接树莓派 10 脚 RX，黄线从飞控 RX 接 8 脚 TX，黑线接 6 脚共地。实机需核对 3.3 V 电平和针序，并启用排针 UART。',
    DepthUSB:'从 D435 背面的 USB-C 口沿机身左侧走线，接树莓派 5 蓝色双层 USB 3.0 上口。',
    CarrierPower:'分电板经独立 5 V 稳压模块接树莓派 USB-C 电源口。实机需核对稳压输出、USB-C 供电能力和相机负载。',
    Pack:'黄色 XT60 连接主电源。白色平衡插头收在主线旁，保持未插接。'
};
export const CF_PARTS=CF_STEPS.flatMap(step=>step.parts.map(id=>({
    id,label:PART_META[id].name,shortLabel:PART_META[id].name,category:classify(id),
    role:PART_META[id].description,install:step.detail,fact:id==='px4飞控' ? 'CUAV 标称 77 × 45.5 × 39 mm，103 g。机上具体型号待确认。' : step.note,stage:step.id,quantity:0
}))).concat(CF_CONNECTIONS.map(c=>({
    ...c,category:'线束',quantity:0,role:wireRoles[c.id]??rows[c.stage][3],install:rows[c.stage][2],fact:CF_STEPS[c.stage].note
})));
export const cfPart=id=>CF_PARTS.find(part=>part.id===id);
export const cfStep=index=>CF_STEPS[index];

export {smooth,pose} from './ljj-motion.js?v=pi5-1';
