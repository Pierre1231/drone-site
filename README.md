# WRJ-LJJ 装配序列与零件目录

LJJ 与 Crazyflie 共用七步装配工作区。LJJ 依次展示机架、动力、飞控、顶板、视觉、电池和整机。原五阶段滚动版保留在 [ljj-scroll.html](./ljj-scroll.html)。无需服务器端程序、数据库或打包工具。

## 本地预览

在项目目录启动静态服务器，再打开其地址：

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

访问 http://127.0.0.1:8765/ 。请通过 HTTP 打开，直接双击 HTML 会阻止模块和模型加载。

在 macOS 上也可以直接双击项目根目录的 `start-crazyflie.command`。它会启动仅绑定到 `127.0.0.1` 的本地服务器，并打开 `http://127.0.0.1:8765/crazyflie.html`。保持弹出的终端窗口打开即可。

## LJJ 电子组件与线束

[整机](http://127.0.0.1:8765/ljj.html#assembled) · [从机架开始](http://127.0.0.1:8765/ljj.html)

网页加载 `assets/ljj.glb`。原始 `assets/drone.glb` 保留为重建输入。在项目根目录运行以下命令可生成可编辑的 Blender 场景、网页模型与分层检查图。

```sh
blender -b --python-exit-code 1 -P blender/build_ljj.py
blender -b --python-exit-code 1 -P blender/check_ljj.py
blender -b --python-exit-code 1 -P blender/check_ljj_motion.py
```

机载计算板参考 [树莓派 5 机械图](https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-mechanical-drawing.pdf)。本地改装方案采用纵向安装。树莓派的四根绝缘柱沿用板上 58 × 49 mm 孔距。开窗盖板使用独立的 64 × 84 mm 孔距，机架顶板、底部螺钉和三段 M3 铜柱共轴。螺纹以圆柱简化。D435 背面 USB-C 接蓝色 USB 3.0 上口。飞控按 [PX4 树莓派连接示例](https://docs.px4.io/main/en/companion_computer/pixhawk_rpi) 选用 TELEM2，TX、RX 交叉连接树莓派排针的 10、8 脚，6 脚共地。假设已启用排针 UART，并用独立 5 V 稳压模块经 USB-C 供电。安装孔位、散热、电平和供电能力需按实机确认。

[电调布局](https://savobajic.ca/projects/personal/esc/)、[分电板](https://holybro.com/products/pixhawk-4-power-module-pm07) 和 [软包电池](https://alofthobbies.com/products/tattu-3s-2300mah-45c-xt60) 仅作外观参考。飞控按 [CUAV X7+ Pro 官方外观与尺寸图](https://www.cuav.net/x7-plus-pro/) 重建，保留原 CAD 键名 px4飞控。外形标称 77 × 45.5 × 39 mm，与原始模型包络吻合。[接口图](https://www.cuav.net/wp-content/uploads/images/product/controller/x7-plus-pro/x7-plus-pro-pinouts.webp)用于核对 M1–M4、Power A 与 TELEM2 的飞控侧针位。模型假设模拟电源模块，CAN 模块应另核对 Power C。具体机型、模块与电机映射待实机确认。电池标签、插座及路径为教学示意，具体料号、极性、稳压与电气连接未经实机核对，请勿按图接电。

选中线束后点击拆解，可近看插头离座和装回。电调信号线归电调，Power A 线归分电板，TELEM2 线归树莓派，XT60 两半分别跟随电池和分电板。线材用 Blender 导出的 Cable UV 记录弯曲位置，网页通过同一时间轴正反播放。检查脚本核对装配位线束与两端组件的几何接触、不同线束之间以及与选定结构件之间的相交情况。电池包宽度按托盘留隙收窄约 0.5 mm。脚本还对电池、桨叶、飞控和顶板各取 11 个运动位置核对相关结构。动态检查需安装 Node.js，按网页动画取 80 个姿态，检查可拔线束与选定结构的间隙，排除固定连接及初始插接接触。轨迹为教学演示，未模拟弹性受力。

## Crazyflie 教学原型

[查看整机](http://127.0.0.1:8765/crazyflie.html#assembled) · [从控制板开始装配](http://127.0.0.1:8765/crazyflie.html)

外观参考 Crazyflie 2.1 套件。安装座使用 Bitcraze CF21 机械网格，电池座和排针由仿真网格细化。圆头桨、电机、软包电池和线束按照片与装配关系建模。主板正反面使用用户提供的照片作表面纹理，主要封装单独建模。第 3 步自动切至底视，展示四组黑白线从电机底端经卡钩接入主板。红黑电源线绕过机尾。彩色引导线和模型共用 Blender 导出的坐标。

原型页面按七步展示方向确认、电机安装、走线、排针与电池座、电池固定、桨叶旋向和通电自检。新增部件会按装配方向入位，右侧步骤卡支持20类部件说明、带箭头的连线路径和检查项。画布支持左键拖动旋转、右键拖动平移、滚轮缩放、双指平移与缩放、俯视、爆炸视图和自动播放。仿真网格来源于 Bitcraze `crazyflie-simulation`，机械来源还参考了 Bitcraze `bitcraze-mechanics`。对应的 MIT 与 CC BY-NC-SA 3.0 文本分别保留在 `assets/crazyflie/LICENSE.txt` 和 `assets/crazyflie/MECHANICS-LICENSE.md`。

桌面默认收起零件目录，把主要空间留给三维模型。悬停零件会显示名称和青色高亮，点击后在右侧显示介绍，选中零件使用琥珀色高亮。介绍不使用遮挡模型的弹窗，手机端介绍位于画布下方。标注默认关闭，可按需开启。`Esc` 取消选择，`F` 聚焦当前零件，`R` 恢复视角，左右方向键切换步骤。点击与拖动分别处理，多点触摸和隐藏零件不会误触发介绍。尺寸变化后会根据模型投影重新取景。

`assets/crazyflie/crazyflie-detailed.blend` 是可继续编辑的源文件，保留材质、Cycles 灯光和摄影机。`blender/render_calibration.py` 输出整机俯视和裸板图，`blender/render_optional.py` 检查可选固定件，`blender/render_final.py` 复验最终保存资产。[模型校准记录](artifacts/crazyflie-calibration/CALIBRATION.md) 收录了渲染对照和重建步骤。本版 GLB 为 3,402,488 字节，包含 75,444 个独立网格三角面，复用后共 97,124 面。新版 WRJ-LJJ 工作区位于 `/`，两者共享同一静态站点域名。

## 数据与内容

- `js/catalog.js`：按 WRJ 逻辑节点组织实例，归并所有材质子网格，缓存装配状态包围盒。
- `js/data.js`：内部分类键、阶段关系、12 类说明与 37 种中文名称/用途。
- `js/assembly.js`：实例单位的 stagger 和 HUD 完成计数。
- `js/framing.js`：根据可见区域取景；左右面板、底部抽屉均计入。
- `js/narrative.js`：滚动装配、完成镜头及章节位置保持。
- `js/interactive.js`：分类 → 零件、画布拾取、爆炸/重置、返回装配和响应式抽屉。

模型实际数据：230 个逻辑实例、37 种零件、12 类、302 个零件渲染子网格，另有 17 组展示线束。模型包络尺寸按装配坐标 X/Y/Z 测量，转换为毫米，不能视为厂家性能规格。未知编号结构件保留中性名称和原工程编号。

## 校验

使用 Node.js 运行内置测试，无需安装依赖：

```sh
node --test tests/viewer.test.mjs tests/crazyflie.test.mjs
```

测试从实际 GLB 读取节点和几何 accessor 包络信息，校验数量、分组、材料拾取、尺寸缓存、镜头取景、拖拽、减少动态效果与布局切换。实际 Draco 解码另由浏览器验证。

Crazyflie 测试另外校验步骤引用、四组电机线的起止位置、必需装配节点、双芯线数量、优化预算、点击拖动阈值、隐藏父级拾取和高亮优先级。本地浏览器复验覆盖模型加载、悬停与点击、目录展开、标注、走线、快捷键以及 390 × 844 窄屏布局。

[第二次逐项复核](artifacts/re-audit.md) · [首轮浏览器记录](artifacts/verification.md) · [完整内容映射](artifacts/content-catalog.md)

## 操作与发布

滚动阅读装配，完成后进入目录。拖拽旋转、滚轮/双指缩放；目录选择同型零件，画布点击单个实例。重置恢复整机取景并保留爆炸状态；返回装配清除选择与手动爆炸。窄于1024px使用底部抽屉，可收起以扩大模型区域。

所有本地资源采用相对路径，继续兼容 GitHub Pages 的 `/drone-site/` 路径。分享图为本次本地整机截图，未增加未经确认的性能规格。推送后可在 GitHub Pages 中检查部署状态。

目录按五阶段分组，选中数量与说明来自同一份模型目录；控制区显示实际的组装、展开、爆炸与复原状态。手机分类抽屉为40svh、详情为44svh，收起后保留当前选择名称与数量。高度不超过550px的窄屏默认收起抽屉，手动展开时在右侧显示，以保留模型观察空间。取景计入实际面板、工具栏和页脚位置。

键盘可用 Tab 浏览、Enter/Space 操作、Escape 返回上一层。返回分类恢复到原零件入口，返回装配恢复到探索按钮；键盘焦点在目录中时暂停自动旋转。[Anatomy 展示优化与前后截图](artifacts/anatomy/verification.md)。

能源系统卡片提供“进入零件目录”按钮，也可继续滚动查看整机和完成页；桌面章节导航末尾另有常显的“零件目录”入口。

开发时可在地址加 `?profile=1`，查看画布的 `data-frame-metrics`，每120帧记录平均帧率与p95帧间隔。默认页面不采集这些数据。对照采样应仅保留一个活动渲染页；模拟手机尺寸不等同于真机性能。

电机分类已根据源 STEP 的 EMax Motor / Motor Bearing 装配层级更正。四组电机在模型中拆为64件组成零件；阶段实例数为147 / 73 / 3 / 3 / 5。[修正与验证记录](artifacts/motor-correction.md)。

`js/appearance.js` 负责叙事材质可见性及能源阶段透视，结束后恢复原始材质。[电池可见性修正](artifacts/power-visibility.md)。
