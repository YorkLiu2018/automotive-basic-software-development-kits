---
code: P01 · M01
platform: AURIX TC3xx / S32K3
time: 90–120 min
prereq: C 语言、复位与中断的基本概念
---

一块 ECU 上电后的前 10 毫秒，决定了后面十年的现场表现。MCU 架构与启动流程不是“芯片手册里的背景知识”，而是排查偶发复位、通信超时、ADC 漂移和功能安全失效时的第一现场。本模块把启动链、时钟树、中断控制器和内存映射放在同一张图上，建立“从复位向量到 RUN 模式”的确定性心智模型。

## 本模块解决什么问题

- **上电后停在启动代码**：PLL 未锁定、看门狗提前溢出、RAM ECC 未初始化，都会让程序在 `main()` 之前反复复位。
- **时钟配置错误引发系统性偏差**：CAN FD 的位定时、ADC 的采样窗口、SPI 的时序全部以时钟为隐含契约；一个分频系数错了，现象会分散在完全不同的模块里。
- **中断优先级与 ISR 分类不清**：该进 OS 的中断走了 Cat1，或高优先级 ISR 里调用了不可重入函数，最终表现为偶发死锁或栈溢出。
- **链接脚本与内存布局失控**：向量表错位、栈区过小、DMA 缓冲区落在不可缓存区，都是“编译通过、运行随机”的典型来源。

学完本模块，你应当能够独立回答：这颗 MCU 从哪条指令开始执行、每个时钟从哪来、每个中断怎样到达 CPU、每一段内存归谁使用。

## 原理与机制

### 复位之后并不是“重新开始”

复位把 CPU 拉回一个确定的入口，但芯片内部并不是所有东西都同时归零。Boot ROM、用户启动代码、C 运行时、AUTOSAR EcuM 与 OS 各自负责一段，顺序错了就会出现“初始化了但没完全初始化”的状态。

```mermaid title="图 1-1 从复位到 RUN 的分层启动链"
flowchart TD
  A["上电 / 复位事件"] --> B["Boot ROM<br/>基础时钟、启动介质检查"]
  B --> C["用户启动代码<br/>看门狗、PLL、RAM ECC"]
  C --> D["C 运行时<br/>.data / .bss / 栈"]
  D --> E["EcuM_Init<br/>驱动与 BSW 初始化"]
  E --> F["StartOS<br/>任务调度开始"]
  F --> G["BswM / RTE<br/>应用进入 RUN"]
```

启动代码通常在 C 运行时之前完成四类工作：

1. **把芯片带到可预测的时钟状态**：选择振荡器、配置 PLL、等待锁定、切换系统时钟源。
2. **处理复位后的安全默认值**：关闭未使用的模拟通道、配置看门狗窗口、初始化 RAM ECC、清空挂起中断。
3. **建立 C 运行环境**：把 `.data` 从 Flash 搬到 RAM，清零 `.bss`，设置各核栈指针。
4. **为多核建立边界**：主核完成全局初始化后释放从核；从核有自己的栈、MPU 配置和启动屏障。

```mermaid title="图 1-2 启动阶段与责任边界（时序示意）"
sequenceDiagram
  participant R as Reset
  participant S as Startup
  participant E as EcuM
  participant O as OS
  participant B as BswM
  R->>S: 释放复位向量
  S->>S: PLL / WDG / RAM ECC
  S->>E: main() → EcuM_Init()
  E->>E: DriverInitZero / DriverInitOne
  E->>O: StartOS()
  O->>B: Init Task → BswM_Init()
  B-->>O: 进入 RUN 模式
```

### 时钟树：所有外设的隐性契约

时钟树不是“配一个频率”这么简单。外部晶振、内部 RC、PLL、各级分频器和时钟门控共同决定每个外设真正看到的时钟。CAN FD 对振荡器容差尤其敏感：数据段速率越高，位定时对时钟误差的余量越小。ADC 则受采样时钟上限约束，超频会让采样保持电路来不及建立。

```mermaid title="图 1-3 典型 MCU 时钟树（概念示意）"
flowchart LR
  X["外部晶振 / 内部 RC"] --> P["PLL"]
  P --> C["CPU 时钟"]
  P --> B["总线与外设时钟"]
  P --> A["ADC / 定时器时钟"]
  P --> N["CAN / 通信时钟"]
  C --> G1["时钟门控"]
  B --> G2["时钟门控"]
  A --> G3["时钟门控"]
```

工程上要建立三条时钟纪律：

- **先确认参考时钟**：晶振起振失败、负载电容不匹配、内部 RC 精度不足，都会让 PLL 锁定在一个“看起来能用”的错误频率上。
- **锁定后再切换**：PLL 未锁定就切换系统时钟，CPU 可能跑到超规格频率，Flash 等待周期与总线时序全部失配。
- **给失效留后路**：安全相关 ECU 通常配置备份时钟或 limp-home 时钟；主时钟失效时降频运行，而不是直接停摆。具体芯片的时钟监控与切换机制以参考手册为准 [待核实]。

### 中断控制器：从外设请求到 ISR

AURIX TC3xx 使用中断路由器（Interrupt Router）把各 Service Request Node 的请求映射到 CPU 中断；S32K3 基于 Cortex-M7 的 NVIC，使用向量表与优先级寄存器。两者抽象不同，但工程问题相通：**优先级、嵌套、ISR 分类和延迟**。

| 维度 | AURIX TC3xx | S32K3（Cortex-M7） | 工程关注点 |
|---|---|---|---|
| 请求汇聚 | 中断路由器 + SRN | NVIC 向量表 | 外设请求如何映射到 CPU |
| 优先级 | 服务请求优先级 + CPU 优先级 | NVIC 抢占优先级 | 高优先级是否能抢占 |
| 嵌套 | 依配置与 CPU 状态 | 抢占优先级决定 | 临界区长度与栈深度 |
| OS 集成 | Cat1 / Cat2 ISR | Cat1 / Cat2 ISR | Cat2 由 OS 接管，可调用 OS 服务 |

ISR 的响应延迟由三部分组成：外设请求到中断控制器的同步延迟、CPU 完成当前指令与保存上下文的时间、以及更高优先级 ISR 的阻塞时间。**降低平均延迟靠优先级设计，降低最坏延迟靠缩短临界区和避免在 ISR 中做长事务。**

### 内存映射：链接脚本是硬件与软件的合同

启动代码、向量表、栈、堆、DMA 缓冲区和标定数据都必须落在正确的物理区域。下表是概念性划分，具体地址与容量以芯片型号和数据手册为准 [待核实]。

| 区域 | 典型用途 | 工程约束 |
|---|---|---|
| Program Flash | 代码、常量、向量表 | 擦写粒度大，执行时取指带宽有限 |
| Data Flash / EEPROM 模拟 | NvM 数据、故障快照 | 擦写寿命与写放大，需 Fee 管理 |
| 全局 SRAM | `.data`、`.bss`、栈、堆 | 栈溢出最难定位，需填充图案与 MPU 保护 |
| 本地 / 共享 RAM | 多核共享缓冲、DMA 描述符 | 缓存一致性与核间同步 |
| 外设地址空间 | 寄存器、CAN 邮箱、ADC 结果 | 访问宽度与顺序可能影响硬件行为 |

链接脚本至少要明确：向量表放在哪里、每个核的栈多大、DMA 缓冲区是否落在不可缓存区、标定段是否单独对齐。**不要用“链接通过”代替“布局正确”。**

## AUTOSAR / 标准中的对应模块与配置要点

AUTOSAR CP 把上述硬件动作分配到具体模块，而不是让应用直接写寄存器。

| 模块 | 在本主题中的职责 | 配置要点 |
|---|---|---|
| **Mcu** | 时钟、复位、模式与低功耗 | `Mcu_Init`、`Mcu_InitClock`、`Mcu_GetPllStatus`；时钟设置与模式设置分开配置 |
| **EcuM** | 启动阶段编排、复位原因、RUN 请求 | 驱动初始化顺序、启动阶段划分、唤醒源校验 |
| **WdgM / Wdg** | 看门狗监督与硬件喂狗 | 窗口模式、超时时间、启动阶段是否冻结 |
| **OS** | 中断映射、任务与栈 | Cat1/Cat2 ISR、优先级、栈监控、多核启动 |
| **Fls / Fee / NvM** | 启动参数与故障快照的持久化 | 初始化时机、写保护、掉电一致性 |

配置时需要区分 **pre-compile、link-time、post-build** 三种变体：时钟与启动相关参数通常偏 pre-compile；如果项目要求产线写入配置，则要确认 post-build 配置集的加载地址与校验方式。EB tresos 中的具体容器名称随 MCAL 版本变化，应以所用版本的 MCAL 用户手册为准 [待核实]。

:::warning 版本基线
本课程以 AUTOSAR CP R25-11 为基线。不同 MCAL 供应商对 Mcu 容器的命名和可配置项存在差异；迁移项目时先做配置 diff，再谈代码合并。
:::

## 工程实现与代码/配置示例

下面的启动封装展示了三个关键动作：初始化 Mcu、等待 PLL 锁定、在超时后上报 DET 并停在安全状态。示例省略了芯片特定的时钟设置常量，实际项目中它们来自生成的配置。

```c title="Board_Init.c · MCU 启动封装"
#include "Mcu.h"
#include "Det.h"

#define PLL_LOCK_TIMEOUT_LOOPS  (1000000UL)

static Std_ReturnType Board_InitClock(void)
{
    uint32 timeout = PLL_LOCK_TIMEOUT_LOOPS;

    if (Mcu_InitClock(MCU_CLOCK_SETTING_0) != E_OK) {
        return E_NOT_OK;
    }

    /* 锁定是状态，不是一次 API 调用的返回值 */
    while (Mcu_GetPllStatus() != MCU_PLL_LOCKED) {
        if (--timeout == 0U) {
            (void)Det_ReportError(MODULE_ID_MCU, 0U,
                                   MCU_INIT_CLOCK_SID,
                                   MCU_E_PLL_LOCK_TIMEOUT);
            return E_NOT_OK;
        }
    }

    return E_OK;
}

Std_ReturnType Board_Init(void)
{
    if (Mcu_Init(&Mcu_Config) != E_OK) {
        return E_NOT_OK;
    }

    if (Board_InitClock() != E_OK) {
        return E_NOT_OK;
    }

    (void)Mcu_SetMode(MCU_MODE_RUN);
    return E_OK;
}
```

这段代码有两个容易被忽略的点：

- `Mcu_InitClock` 返回 `E_OK` 只代表请求被接受，**不代表 PLL 已经锁定**；锁定必须轮询状态并设置超时。
- 超时后不要继续启动。安全相关系统应进入定义的失效状态，并把错误上报给 Dem 或 DET，而不是“再试一次看看”。

配置侧的一个 ARXML 结构示意如下。真实工程由 EB tresos 生成，参数名与层级以 MCAL 版本为准 [待核实]。

```xml title="Mcu 配置节选（结构示意）"
<ECUC-MODULE-CONFIGURATION-VALUES>
  <SHORT-NAME>Mcu</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-MODULE-DEF">/AUTOSAR/EcucDefs/Mcu</DEFINITION-REF>
  <CONTAINERS>
    <ECUC-CONTAINER-VALUE>
      <SHORT-NAME>McuClockSettingConfig_0</SHORT-NAME>
      <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
        /AUTOSAR/EcucDefs/Mcu/McuClockSettingConfig
      </DEFINITION-REF>
      <SUB-CONTAINERS>
        <ECUC-CONTAINER-VALUE>
          <SHORT-NAME>McuPllSetting</SHORT-NAME>
          <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
            /AUTOSAR/EcucDefs/Mcu/McuClockSettingConfig/McuPllSetting
          </DEFINITION-REF>
        </ECUC-CONTAINER-VALUE>
      </SUB-CONTAINERS>
    </ECUC-CONTAINER-VALUE>
  </CONTAINERS>
</ECUC-MODULE-CONFIGURATION-VALUES>
```

## 常见工程陷阱与调试技巧

### 陷阱 1：PLL 未锁定就切换系统时钟

现象是“有时能启动、有时跑飞”，温度变化后概率上升。根因通常是晶振起振余量不足或 PLL 锁定等待被省略。调试时先把系统时钟输出到 GPIO（若芯片支持时钟输出），用示波器确认频率与稳定性；再检查 PLL 状态轮询是否真的存在。

### 陷阱 2：启动阶段把看门狗关掉，量产后忘记打开

研发阶段为了调试方便冻结看门狗，是最常见的“临时方案永久化”。正确做法是使用独立的调试构建开关，并在发布检查清单中强制核对；生产软件中看门狗冻结只允许出现在受控的调试会话内。

### 陷阱 3：复位原因被覆盖，问题无法定位

很多启动代码在初始化外设时顺手清除了复位状态寄存器，导致后续无法区分上电复位、看门狗复位、软件复位和外部复位。**在启动最早期读取并保存复位原因**，写入 NvM 的启动计数器或故障快照，是排查偶发复位的低成本高收益手段。

### 陷阱 4：向量表与链接脚本错位

S32K3 通过 VTOR 指向向量表；AURIX 的向量表位置与启动模式相关。升级 Flash 分区、启用 Bootloader 或修改链接脚本后，必须重新确认向量表基址与对齐要求。典型现象是“中断一触发就进 HardFault”或跳到了错误的中断服务程序。

### 陷阱 5：栈溢出发生在 ISR，而不是主循环

中断嵌套会增加栈深度；如果栈大小只按主循环估算，最坏情况会在高负载或故障注入时溢出。用栈填充图案（例如 `0xA5`）测量高水位，给最坏嵌套路径留足余量；条件允许时启用 MPU 栈保护或 OS 栈监控。

### 陷阱 6：Cache / MPU 与 DMA 不一致

启用数据缓存后，DMA 写入的缓冲区可能留在缓存里，CPU 读到旧值；或者 CPU 写入的描述符还没写回内存，DMA 已经启动。必须在链接脚本与 MPU 配置中明确共享缓冲区的缓存属性，并按架构要求执行 clean / invalidate 操作。

:::tip 调试顺序
先确认复位原因与时钟，再确认向量表与栈，最后才怀疑应用逻辑。启动问题里，“看起来像应用 bug”的现象，八成在更下面一层。
:::

## 自检清单

:::qa 启动代码为什么必须在 C 运行时之前配置 PLL 和看门狗？
因为 C 运行时的初始化（搬运 `.data`、清零 `.bss`）以及后续 BSW 初始化都依赖稳定的系统时钟；看门狗则必须在可能长时间运行的初始化之前进入受控状态。若顺序颠倒，可能出现搬运未完成就超时复位，或外设时钟超规格。
:::

:::qa Mcu_InitClock 返回 E_OK，是否说明 PLL 已经锁定？
不是。它只表示时钟配置请求被接受。PLL 锁定是一个需要时间并可能失败的状态，必须通过 `Mcu_GetPllStatus()` 轮询并设置超时，超时后进入定义的失效处理。
:::

:::qa Cat1 与 Cat2 中断的核心差异是什么？
Cat1 ISR 不经过 OS，不能调用 OS 服务，延迟更可控但需要应用自己管理；Cat2 ISR 由 OS 接管，可以调用受 OS 保护的服务，但会增加上下文与调度开销。选择依据是实时性、是否需要 OS 服务以及最坏执行时间。
:::

:::qa 为什么 ISR 中不能随意调用不可重入函数或阻塞 API？
ISR 可能抢占任意任务，甚至嵌套其他 ISR。不可重入函数会破坏共享状态；阻塞 API 会让中断上下文无法退出，导致调度器停摆或看门狗复位。ISR 应只做时间确定、无阻塞的短事务。
:::

:::qa 多核启动时，从核需要重复哪些初始化？哪些必须共享？
从核通常需要自己的栈、MPU/缓存配置、局部中断控制器初始化和启动屏障；时钟、看门狗、全局内存布局等由主核统一配置。共享资源必须用自旋锁、核间中断或 OS 提供的多核同步机制保护。
:::

:::qa 为什么要在启动最早期读取复位原因？晚一点读会怎样？
复位状态寄存器可能被后续初始化或用户代码清除；一旦清除，就无法区分上电、看门狗、软件和外部复位。晚读会让偶发复位失去最重要的现场证据，排查只能靠猜测和复现。
:::
