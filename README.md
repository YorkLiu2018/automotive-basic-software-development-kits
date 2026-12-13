# ECU // BSW · 车载 ECU 基础软件全栈讲义

面向车载 ECU 基础软件工程师的全栈培训站点。课程沿“MCU 外设 → CAN / CAN FD → AUTOSAR CP → 网络管理 → 诊断 → 传感器 → 无刷电机控制 → Bootloader / OTA → 功能安全 / 网络安全 → 综合实战”展开，每个模块按 **原理 → 标准映射 → 配置 / 代码 → 工程陷阱 → 自检** 组织。

开发者印签：**刘昌元**

## 直接打开（无需 npm / 无需服务器）

**双击根目录的 [`ECU-BSW-全栈讲义.html`](ECU-BSW-全栈讲义.html)**，或把它拖进浏览器。

全部 45 个模块、73 张 Mermaid 图示、代码高亮、搜索、学习进度、四套主题与全屏阅读均已内嵌在这个单文件里，不依赖 npm、Node、网络或本地服务器。

修改讲义后如需重新生成：`npm run standalone`（仅开发时需要，依赖 Edge / Chrome 与 `playwright-core`）。

## 技术栈

- SvelteKit 5 + TypeScript，`@sveltejs/adapter-static` 构建纯静态站点
- `@training-framework/core`：侧边栏、进度追踪、主题切换、Markdown 渲染
- Shiki 语法高亮（C / XML / JSON / Python / Shell 等），Mermaid 图示
- daisyUI 5 + Tailwind CSS 4，自定义四套主题：`dark`（默认）、`light`、`nord`、`dracula`
- 字体：Overpass Variable / Overpass Mono Variable，中文回退到系统黑体；印签使用系统宋体

## 启动

```sh
npm install
npm run dev       # http://localhost:5173
npm run check     # Svelte / TypeScript 检查
npm run build     # 输出到 build/，可直接部署到静态服务器
npm run preview   # 预览生产构建
```

## 一键提交到 GitHub

```sh
npm run git:auto
npm run git:auto -- "feat: 更新 CAN FD 讲义"
```

脚本会执行 `git add -A`、提交并推送到当前分支的 `origin`。没有变更时不会产生空提交；`node_modules/`、`build/`、`.svelte-kit/` 等由 `.gitignore` 排除。

## 课程结构（45 个模块，全部交付）

| Part | 主题 | 模块范围 |
| --- | --- | --- |
| P01 | MCU 外设与 MCAL 原理 | 01–06：启动、GPIO、ADC、PWM/GPT、SPI/I2C、MCAL 集成 |
| P02 | CAN / CAN FD 总线 | 07–11：物理层、帧与仲裁、CAN FD、CanIf/PduR、故障排查 |
| P03 | AUTOSAR CP 协议栈 | 12–19：架构、Com、诊断栈、NvM、EcuM/BswM、看门狗、OS、StbM |
| P04 | 车载网络管理 | 20–22：NM 基础、AUTOSAR Nm、部分网络 PN |
| P05 | UDS 与 OBD 诊断 | 23–27：UDS 基础、ISO 15765-2、Dcm/Dem、OBD-II、诊断工程 |
| P06 | 传感器原理与信号链 | 28–31：位置、压力、电流/电压、故障诊断 |
| P07 | 无刷电机预驱与控制 | 32–36：BLDC/PMSM、栅极预驱、FOC、无感/霍尔、控制工程 |
| P08 | Bootloader 与 OTA | 37–39：Bootloader 架构、Flash 驱动、A/B 回滚 |
| P09 | 功能安全与网络安全 | 40–43：ISO 26262、软件安全机制、TARA、SecOC/HSM/Secure Boot/IDS |
| P10 | 综合实战与知识串联 | 44–45：端到端案例、全栈自检与进阶 |

全书共 **45 个模块**、**231 个折叠自检问题**、**73 张 Mermaid 图示**、**94 个代码/配置示例**。内容基线为 AUTOSAR CP R25-11，MCAL 参考英飞凌 AURIX TC3xx / NXP S32K3，CAN 收发器参考 TI TCAN 系列；具体芯片寄存器与配置参数以对应手册为准，不确定处标注 `[待核实]`。

## 内容约定

每个模块是 `static/curriculum/` 下的一个 Markdown 文件，文件名 `NN_模块标识.md`。模块必须包含六个固定小节：

1. 本模块解决什么问题
2. 原理与机制（至少 1 张 Mermaid 或 ASCII 图）
3. AUTOSAR / 标准中的对应模块与配置要点
4. 工程实现与代码 / 配置示例
5. 常见工程陷阱与调试技巧（至少 3 条）
6. 自检清单（5–8 个问题，答案折叠）

写作约定：

- 文首 frontmatter 生成模块参数铭牌：

  ```md
  ---
  code: P01 · M01
  platform: AURIX TC3xx / S32K3
  time: 90–120 min
  prereq: C 语言、复位与中断的基本概念
  ---
  ```

- 普通 `##` / `###` 标题由预处理器生成稳定锚点，目录自动可用；标题中不要放行内标记。
- 代码块使用标注语言，可选标题：```` ```c title="Board_Init.c" ````。前端会自动加语言标签与复制按钮。
- 图示使用 Mermaid 围栏，可选图题：```` ```mermaid title="图 1-1 ..." ````。
- 自检答案使用折叠块：

  ```md
  :::qa 问题文本？
  答案文本（可含 Markdown）。
  :::
  ```

- 提示条使用框架原生 `:::note` / `:::tip` / `:::warning` / `:::danger`。
- 版本基线：AUTOSAR CP R25-11；MCAL 参考英飞凌 AURIX TC3xx / NXP S32K3；CAN 收发器参考 TI TCAN 系列。
- 不虚构标准编号与工具名称；不确定的参数用 `[待核实]` 标注。

## 全屏讲授模式

- 页面右下角「全屏讲授」按钮，或键盘 **F**
- 章节切换：**← / →**（PageUp / PageDown、Home / End 同样可用）
- 浏览器全屏：讲授模式内按 **F** 切换；**Esc** 退出
- 讲授模式会隐藏侧栏与目录，保留模块前后跳转、章节进度与开发者印签

## 视觉系统

| Token | 值 | 用途 |
| --- | --- | --- |
| `--color-base-100` | `#0d1117` | 页面底色（GitHub 深色） |
| `--color-primary` | `#f0a63c` | 信号琥珀：当前章节、重点、进度 |
| `--color-secondary` | `#46c5b6` | PCB 青绿：测量、链接、图示辅助 |
| `--seal` | `#b5342a` | 开发者印签朱红 |

设计母题来自车载实验台：示波器网格、总线节点导航、仪器铭牌式信息条、暗色图示窗口。图示与代码块在浅色主题下仍保持暗色“仪器屏”，以保证波形与代码对比度。

## 目录速览

```text
src/
  app.css                   主题、版式、正文与代码块样式
  app.html                  HTML 壳、主题防闪、站点元信息
  lib/
    course.ts               课程配置与 10 个 Part 总图
    markdown-preprocess.ts  Markdown 预处理（锚点 / 代码标签 / Mermaid / QA / 印签）
    enhance-content.ts      代码工具条、Mermaid 渲染、表格滚动
    components/             封面、目录、全屏讲授、印签、侧栏交互
  routes/                   单页应用入口
static/
  curriculum/               课程 Markdown
  favicon.svg
```

## 部署

`npm run build` 后，将 `build/` 目录部署到任意静态文件服务器即可。站点使用 hash 路由（`/#01_mcu_architecture`），无需服务器重写规则。

---

© 2026 刘昌元 · 本讲义用于培训与工程学习，引用标准条文时请以官方发布版本为准。
