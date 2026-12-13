---
code: P09 · M41
platform: ISO 26262 · AUTOSAR CP R25-11
time: 100–120 min
prereq: 完成 M40 / M17 / M18，了解 MPU、CRC 与安全状态
---

功能安全概念最终要落到具体机制：内存保护、程序流监控、RAM/Flash 测试、锁步核、E2E、看门狗与时序保护。每个机制都要回答“检测什么失效、覆盖度多少、响应时间是否满足 FTTI、误报与性能代价是什么”。堆机制不等于安全，机制与失效模式的对应关系才是核心。

## 本模块解决什么问题

- **机制与失效模式脱节**：加了 CRC 却没覆盖数据损坏路径，或 MPU 配置过粗。
- **程序流监控形式化**：检查点不覆盖关键路径，或误报导致频繁降级。
- **RAM/Flash 测试影响实时性**：全量测试阻塞控制任务，或测试覆盖率不足。
- **锁步核假设错误**：锁步只能检测 CPU 核内失效，不能覆盖外设/内存共因。
- **安全状态切换不安全**：进入安全状态过程中产生危险动作或抖动。

## 原理与机制

### 机制分层

```mermaid title="图 41-1 软件安全机制的分层"
flowchart TB
  APP["应用安全监控"] --> E2E["E2E / 合理性 / 冗余"]
  E2E --> OS["OS 内存 / 时序保护"]
  OS --> MCU["锁步 / ECC / 时钟监控"]
  MCU --> HW["硬件安全机制"]
  APP --> WDG["WdgM / 看门狗"]
  WDG --> SAFE["安全状态"]
```

| 机制 | 检测/控制什么 | 典型实现 |
|---|---|---|
| MPU / 内存保护 | 越界访问、任务隔离 | OS 内存保护、区域权限 |
| 程序流监控 | 执行顺序/超时 | 检查点、逻辑监督 |
| RAM 测试 | 位翻转、地址解码失效 | March 测试、ECC |
| Flash 测试 | 代码/常量损坏 | CRC 校验、ECC |
| 锁步核 | CPU 核内瞬态/永久失效 | 双核比较 |
| E2E | 通信数据损坏/丢失/重放 | CRC、计数器、超时 |
| 时序保护 | 任务超时/死锁 | OS Timing Protection |
| 看门狗 | 程序跑飞/阻塞 | 窗口看门狗 + WdgM |

### MPU 与 FFI

MPU 把内存划分为区域，给任务/ISR 配置读/写/执行权限。FFI 要求：

- 安全功能的数据不被非安全任务写；
- 非安全任务不能执行安全代码；
- 栈/堆隔离，越界触发异常；
- 外设寄存器访问受控。

MPU 粒度、对齐与区域数量有限，配置要在覆盖与性能之间权衡。

### RAM/Flash 测试与锁步

- **RAM 测试**：March C 等算法覆盖 stuck-at、耦合故障；启动时全量、运行时切片/后台测试。
- **Flash CRC**：周期性校验代码/常量区；启动时全量，运行时分段。
- **锁步核**：两个核执行相同指令并比较；只能检测核内失效，外设/内存需 ECC/CRC/协议保护补充。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 机制 | 配置要点 |
|---|---|---|
| **Os** | MPU、Timing Protection | 区域、权限、执行预算 |
| **WdgM** | 程序流/时限监督 | SE、检查点、周期 |
| **Crc / Csm** | CRC / 密码校验 | 多项式、范围、周期 |
| **E2E** | 通信保护 | Profile、计数器、超时 |
| **Dem / FiM** | 故障记录/降级 | 事件、安全状态 |
| **Mcu / Fls** | ECC、时钟监控 | 错误注入、阈值 |

安全机制本身也需要验证：故障注入、覆盖率分析、误报率与最坏执行时间。没有验证的机制只是“看起来安全”。

:::warning 安全状态切换也要安全
进入安全状态时突然关断、切换执行器或复位，可能产生新的危险。安全状态切换要有顺序、限速/限流与确认，必要时设计中间降级状态。
:::

## 工程实现与代码/配置示例

下面的例子实现程序流检查点与 Flash CRC 校验骨架。检查点顺序错误或 CRC 失败时进入安全状态。

```c title="SafetyMechanisms.c · 程序流与 CRC 检查"
#include "Crc.h"
#include "Dem.h"

extern void Safety_EnterSafeState(void);

typedef enum {
    FLOW_INIT = 0,
    FLOW_SAMPLE,
    FLOW_CONTROL,
    FLOW_OUTPUT
} FlowStep;

static FlowStep g_flow = FLOW_INIT;

void Safety_Checkpoint(FlowStep expected)
{
    if (g_flow != expected) {
        (void)Dem_SetEventStatus(DemConf_Event_ProgramFlow,
                                 DEM_EVENT_STATUS_FAILED);
        Safety_EnterSafeState();
        return;
    }

    g_flow = (FlowStep)((g_flow + 1) % 4);
}

Std_ReturnType Safety_CheckFlash(void)
{
    uint32 crc;

    crc = Crc_CalculateCRC32((const uint8 *)APP_CODE_START,
                             APP_CODE_LENGTH, 0U, TRUE);

    if (crc != APP_CODE_CRC_EXPECTED) {
        (void)Dem_SetEventStatus(DemConf_Event_FlashCrc,
                                 DEM_EVENT_STATUS_FAILED);
        Safety_EnterSafeState();
        return E_NOT_OK;
    }

    return E_OK;
}
```

MPU 区域与 E2E Profile 由配置生成；示例只展示机制调用点。

## 常见工程陷阱与调试技巧

### 陷阱 1：MPU 区域过粗

一个区域覆盖多个任务，越界无法检测。按任务/数据分区配置最小权限，验证越界触发异常。

### 陷阱 2：RAM 测试阻塞控制环

全量 March 测试耗时过长，控制任务超时。启动全量、运行时切片/后台测试，评估最坏执行时间。

### 陷阱 3：E2E 只加 CRC

没有计数器/超时，重放与丢失检测不到。按 Profile 配置 CRC、计数器、数据 ID 与超时。

### 陷阱 4：锁步核覆盖过度假设

锁步只比较 CPU 核，外设/内存/时钟共因仍需 ECC、CRC、时钟监控。做 DFA 明确覆盖边界。

### 陷阱 5：安全状态切换引入新风险

直接切断输出可能导致机械冲击/失控。设计分级降级、限速/限流与切换确认，验证切换过程。

:::tip 用故障注入证明机制有效
对 RAM/Flash/MPU/程序流/E2E 注入故障，验证检测时间、安全状态与恢复。没有故障注入证据，机制只是“配置存在”。
:::

## 自检清单

:::qa MPU 与 FFI 的关系是什么？
MPU 通过区域权限隔离任务/数据，防止非安全功能写安全数据或执行安全代码，是实现 FFI 的关键机制；还需要时序/资源隔离与验证。
:::

:::qa 锁步核能覆盖哪些失效？不能覆盖哪些？
锁步核比较两个 CPU 核的执行结果，能检测核内瞬态/永久失效；不能覆盖外设、内存、时钟、电源共因，需要 ECC/CRC/监控补充。
:::

:::qa RAM/Flash 测试如何兼顾覆盖率与实时性？
启动时全量测试，运行时切片/后台测试；按安全分析确定覆盖范围与周期，评估最坏执行时间与对控制环的影响。
:::

:::qa E2E 保护通常包含哪些要素？
CRC、计数器、数据 ID、超时与状态机；用于检测数据损坏、丢失、重放与错序。Profile 选择取决于通信与安全要求。
:::

:::qa 安全状态切换为什么需要设计？
切换过程可能产生新的危险（突然关断、机械冲击）。需要分级降级、限速/限流、确认与验证，确保切换本身安全。
:::
