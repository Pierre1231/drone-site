// 零件分类表（与 GLB 中 part_name 对应）
export const CATEGORY_MAP = {
  "电机": [
    "01000A-010-001-PN",
    "01000A-040-001-SC",
    "01000A-040-001-UE",
    "01000A-040-002-LE",
    "01000A-040-003-CR",
    "01000A-040-004-WC",
    "01000A-040-005-MR",
    "01000A-040-006-RW",
    "01000A-040-007-CM",
    "01000A-050-001-BH",
    "01000A-050-002-BC",
    "01000A-050-004-SW"
  ],
  "桨叶": [
    "6x3 prop"
  ],
  "电调": [
    "电调"
  ],
  "飞控": [
    "px4飞控"
  ],
  "计算平台": [
    "TX2_NX",
    "Nano_and_Xavier_Carrier"
  ],
  "双目相机": [
    "Intel_RealSense_Depth_Camera_D435",
    "摄像头底座",
    "摄像头支架"
  ],
  "电池": [
    "电池",
    "电池仓",
    "电池挡板"
  ],
  "分电板": [
    "分电板"
  ],
  "机架": [
    "机架底座",
    "机架顶板",
    "盖板"
  ],
  "起落架": [
    "起落架",
    "起落架杆"
  ],
  "支柱": [
    "铝柱",
    "六角螺柱",
    "铜柱M3_15",
    "铜柱M3_20",
    "铜柱M3_6",
    "铝柱 30"
  ],
  "紧固件": [
    "hexagon socket button head screws gb_GB_SOCKET_TYPE7 M3X6-C",
    "hexagon socket button head screws gb_GB_SOCKET_TYPE7 M3X10-N",
    "hex nuts, style 1-grades ab gb_GB_FASTENER_NUT_SNAB1 M3-N"
  ]
};

export function classify(partName) {
    for (const [cat, keys] of Object.entries(CATEGORY_MAP)) {
        if (keys.includes(partName)) return cat;
    }
    return '其他';
}

// 装配序列：12 个已知分类 + 未分类兜底 → 5 个阶段
export const STAGES = [
  { id: 'airframe',   cats: ['机架', '支柱', '紧固件', '起落架', '其他'] },
  { id: 'propulsion', cats: ['电机', '电调', '分电板', '桨叶'] },
  { id: 'avionics',   cats: ['飞控', '计算平台'] },
  { id: 'perception', cats: ['双目相机'] },
  { id: 'power',      cats: ['电池'] },
];

export function stageIndexOf(category) {
    const i = STAGES.findIndex(s => s.cats.includes(category));
    return i >= 0 ? i : 0;
}

export const STAGE_NAMES = ['机架骨架', '动力系统', '航电核心', '视觉感知', '能源系统'];
export const VIEWER_BREAKPOINT = 1024;

export const CATEGORY_META = {
    '紧固件': { name: '紧固件', description: '螺钉与螺母将结构件锁定在一起。这里统计的是每一件紧固件，不是安装点数量。' },
    '支柱': { name: '支柱', description: '支柱连接不同层的板件，维持安装间距，为电子设备和机架提供支撑。' },
    '机架': { name: '机架', description: '底座、顶板、盖板与其他结构件组成整机主体，承载动力、航电和能源系统。' },
    '电池': { name: '电池与固定件', description: '一件电池、一件电池仓与三件挡板组成能源安装结构，五件零件并不代表五块电池。' },
    '桨叶': { name: '桨叶', description: '四件桨叶安装在电机上，将电机的旋转转化为整机推力。' },
    '电机': { name: '电机', description: '四组电机分别驱动四件桨叶。源模型将电机拆分为主体、内部部件、轴承组成件和桨叶固定帽；目录按组成零件计数，选择本分类可查看四组完整电机。', assemblyReference: '01000A-040-001-UE' },
    '电调': { name: '电调', description: '四件电子调速器连接控制与动力系统，分别调节各电机的驱动。' },
    '起落架': { name: '起落架', description: '两件起落架与两件起落架杆组成落地支撑，让机身与地面保持距离。' },
    '双目相机': { name: '深度相机与安装件', description: '一台 D435 深度相机通过底座和支架安装在机身前方，三件零件共同组成视觉安装系统。' },
    '计算平台': { name: '计算模组与载板', description: 'TX2 NX 模组与载板组成一套机载计算平台。模组承担计算，载板提供安装与接口承载。' },
    '飞控': { name: '飞控', description: '飞行控制板承担姿态控制，与动力及机载计算系统配合。原模型标识不作为硬件型号确认。' },
    '分电板': { name: '分电板', description: '分电板将能源系统接入各用电部件，是电池与动力电子设备之间的电源分配节点。' },
    '其他': { name: '其他零件', description: '尚未归入已知系统的模型零件。' },
};

const part = (name, description, measure = false) => ({ name, description, measure });
export const PART_META = {
    '01000A-010-001-PN': part('桨叶固定帽', '位于桨叶上方的固定件，用于固定桨叶。源模型将其纳入电机装配组；它是电机的配套零件，不代表电机主体。'),
    '6x3 prop': part('螺旋桨', '安装在电机输出端的桨叶。原模型名称中的 6×3 保留作工程标识，不作为已核实的尺寸规格。'),
    '电调': part('电子调速器', '接收控制指令并调节电机驱动，与对应的无刷电机配合工作。'),
    'px4飞控': part('CUAV X7+ Pro 飞控', '参考型号，待实机确认。飞控根据传感器数据调整姿态，通过信号线向电调发送指令。'),
    'TX2_NX': part('Jetson TX2 NX 计算模组', '源模型键名为 TX2_NX。官方模块是黑色 PCB、中央处理器、LPDDR4 和 260 针金手指接口，安装在 A203 V2 载板上。', true),
    'Nano_and_Xavier_Carrier': part('Seeed A203 V2 载板', '黑色 A203 V2 载板提供 TX2 NX 的 260 针 SO-DIMM 插座、USB、HDMI、网口、M.2 和扩展接口。', true),
    'Intel_RealSense_Depth_Camera_D435': part('D435 深度相机', '机身前方的双目深度视觉部件，通过底座与支架固定在整机上。', true),
    '摄像头底座': part('摄像头底座', '承接相机安装结构，将视觉组件连接到机架。'),
    '摄像头支架': part('摄像头支架', '固定相机位置，与底座共同组成视觉组件的安装结构。'),
    '电池': part('电池', '整机的能源部件，置于电池仓内，由挡板结构固定。', true),
    '电池仓': part('电池仓', '容纳电池并提供其在机身上的安装位置。'),
    '电池挡板': part('电池挡板', '围绕电池仓布置的固定部件，整机包含三件同型挡板。'),
    '分电板': part('分电板', '连接能源输入与用电部件，承担机载电源分配。'),
    '机架底座': part('机架底座', '机架主体的底部承载结构，为其他结构与系统提供安装基础。'),
    '机架顶板': part('机架顶板', '机架主体上方的板件，与支柱及底座组成分层安装空间。'),
    '盖板': part('盖板', '覆盖机身局部安装区域的板件，属于机架主体结构。'),
    '01000A-050-001-BH': part('电机轴承部件 01', '属于源模型的电机轴承装配组，每组电机包含两件同型部件；具体部件名称保留待工程确认。'),
    '01000A-050-002-BC': part('电机轴承部件 02', '属于源模型的电机轴承装配组，每组轴承包含两件同型部件；具体部件名称保留待工程确认。'),
    '01000A-050-004-SW': part('电机部件 09', '属于源模型的电机装配组，每组电机包含一件同型部件；具体部件名称保留待工程确认。'),
    '起落架': part('起落架', '支撑整机落地的结构，整机包含两件同型起落架。'),
    '起落架杆': part('起落架杆', '与起落架共同组成落地支撑结构。'),
    '铝柱': part('铝柱', '模型标注为铝柱的层间支撑部件，用于维持板件间距。'),
    '六角螺柱': part('六角螺柱', '用于层间支撑与连接的六角柱状部件。'),
    '铜柱M3_15': part('M3×15 铜柱', '模型标注为 M3×15 的铜柱，用于分层结构连接与支撑。'),
    '铜柱M3_20': part('M3×20 铜柱', '模型标注为 M3×20 的铜柱，用于分层结构连接与支撑。'),
    '铜柱M3_6': part('M3×6 铜柱', '模型标注为 M3×6 的短铜柱，用于局部安装间距支撑。'),
    '铝柱 30': part('铝柱 30', '原模型标注为铝柱 30 的支撑件，具体尺寸含义以工程源文件为准。'),
    'hexagon socket button head screws gb_GB_SOCKET_TYPE7 M3X6-C': part('M3×6 圆头内六角螺钉', '模型标注为 M3×6 的紧固件，用于连接机架与安装部件。'),
    'hexagon socket button head screws gb_GB_SOCKET_TYPE7 M3X10-N': part('M3×10 圆头内六角螺钉', '模型标注为 M3×10 的紧固件，用于连接机架与安装部件。'),
    'hex nuts, style 1-grades ab gb_GB_FASTENER_NUT_SNAB1 M3-N': part('M3 六角螺母', '与螺钉配合锁定连接位置，属于紧固件分类。'),
};
CATEGORY_MAP['电机'].filter(key => key.startsWith('01000A-040-')).forEach((key, i) => {
    PART_META[key] = part(`电机部件 ${String(i + 1).padStart(2, '0')}`, '属于源模型的 EMax Motor 电机装配组，每组电机包含一件同型部件。具体部件名称尚未确认，可通过模型位置和工程编号辨认。');
});
