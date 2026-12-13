# 车载 ECU 基础软件全栈培训站点 — 项目规则

## 项目定位
生成一套面向车载 ECU 基础软件工程师的全栈技术培训站点。
受众：具备 C 语言基础、了解 MCU 基本概念、有 1–3 年车载嵌入式经验的工程师。
目标：覆盖从 MCU 外设到功能安全/网络安全的完整知识链，强调“原理→配置→工程陷阱”三层递进。

## 技术栈（固定，不要更换）
- SvelteKit 5 + TypeScript
- @training-framework/core（培训 UI 框架，提供侧边栏、进度追踪、TOC、主题切换）[reference:1]
- Shiki 语法高亮，支持 C / Python（脚本）/ JSON / Markdown
- daisyUI 主题体系，默认深色（dark），可选 light / nord / dracula
- 内容以 Markdown 文件形式存放在 static/curriculum/ 下，每个模块一个 .md 文件[reference:2]

## 视觉与体验规范
- 深色主题为主：背景 #0d1117（GitHub 深色），代码块对比度 ≥ 4.5:1[reference:3]
- 侧边栏：可折叠 Part/Module 两级，当前模块高亮
- 代码块：语言标签 + 复制按钮，行内代码不换行截断
- 所有页面移动端可用：侧边栏在 <768px 时收起为汉堡菜单
- 无动画库依赖，纯 CSS transition，duration ≤ 200ms
- 中文正文行高 ≥ 1.7，代码字号 ≥ 13px

## 课程结构（Part → Module → 页面）
每个 Module 对应一个 Markdown 文件，文件命名：NN_模块标识.md（NN 为两位序号）。
每个模块页面的内容必须包含以下固定小节（缺一不可）：
1. 本模块解决什么问题
2. 原理与机制（含至少 1 张 Mermaid 或 ASCII 架构/时序图）
3. AUTOSAR / 标准中的对应模块与配置要点（如适用）
4. 工程实现与代码/配置示例（C 代码或 ARXML/配置片段）
5. 常见工程陷阱与调试技巧（至少 3 条）
6. 自检清单（5–8 个问题，答案折叠）

## 内容质量约束
- 版本基线：AUTOSAR CP R25-11，MCAL 以英飞凌 AURIX TC3xx / NXP S32K3 为参考芯片平台，CAN 收发器以 TI TCAN 系列为参考[reference:4]
- 凡是“AUTOSAR 模块设计原理”，必须落到具体模块名（如 Adc、Pwm、CanIf、PduR、Com、Dcm、Dem、NvM、EcuM、BswM、Nm、StbM、SecOC、Csm），不可泛泛说“协议栈”
- 诊断部分必须区分 UDS（ISO 14229）与 OBD（ISO 15031 / SAE J1979），说明二者的服务集差异与共存方式[reference:5]
- Bootloader / OTA 必须包含 A/B 双分区标志位机制（Active / Bootable / Success）与回滚流程[reference:6]
- 功能安全部分以 ISO 26262 的 ASIL 分解和安全机制为主线，不堆砌术语
- 网络安全部分覆盖 ISO/SAE 21434、SecOC、HSM、Secure Boot、IDS 五个关键面[reference:7]
- 电机控制部分必须包含 FOC 的 Clarke/Park 变换、电流环/速度环/位置环层级、霍尔偏移标定、预驱死区与电流采样时机[reference:8]

## 生成纪律
- 每次只生成一个 Part（4–6 个模块），生成后暂停，等待确认后再继续
- 不生成虚假标准编号或虚构工具名称；不确定的配置参数用 [待核实] 标注
- Markdown 中图片一律用 Mermaid 代码块或 ASCII 图，不依赖外部图片链接
- 所有 C 代码示例必须可编译语义正确（不要求完整工程，但类型和函数签名必须合理）