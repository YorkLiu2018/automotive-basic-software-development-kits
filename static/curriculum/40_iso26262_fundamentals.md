---
code: P09 · M40
platform: ISO 26262:2018 · AUTOSAR CP R25-11
time: 100–120 min
prereq: 完成 Part 3 / Part 7，了解失效模式与安全概念
---

ISO 26262 不是“写更多文档”，而是用风险驱动的方法回答三个问题：**什么可能危害、危害有多严重、用什么机制把风险降到可接受**。ASIL 等级、安全目标、安全机制、ASIL 分解与验证，是把功能安全从口号变成工程约束的主线。

## 本模块解决什么问题

- **ASIL 定级拍脑袋**：严重度、暴露率、可控性评估缺乏依据，安全目标不可验证。
- **安全机制堆砌**：没有对应失效模式与诊断覆盖度，评审无法闭环。
- **ASIL 分解误用**：分解后的独立性假设不成立，实际风险没有降低。
- **FFI 缺失**：不同安全等级/非安全功能干扰安全功能，导致共因失效。
- **验证不足**：只做功能测试，没有故障注入、覆盖率与安全案例。

## 原理与机制

### 安全生命周期与 V 模型

```mermaid title="图 40-1 功能安全生命周期（简化）"
flowchart LR
  ITEM["Item Definition"] --> HARA["HARA<br/>危害分析与风险评估"]
  HARA --> SG["Safety Goals<br/>ASIL"]
  SG --> FSC["功能安全概念 FSC"]
  FSC --> TSC["技术安全概念 TSC"]
  TSC --> IMPL["软硬件实现"]
  IMPL --> VER["验证 / 确认"]
  VER --> CASE["安全案例"]
```

- **Item Definition**：系统边界、功能、接口、运行环境。
- **HARA**：识别危害事件，评估严重度（S）、暴露率（E）、可控性（C），导出 ASIL。
- **Safety Goal**：顶层安全目标，带 ASIL 与安全状态。
- **FSC / TSC**：功能/技术安全概念，分配安全机制到软硬件。
- **验证与确认**：证明机制有效、覆盖失效模式、满足 ASIL 要求。

### ASIL 与分解

ASIL 从 A 到 D，D 最严格；QM 表示质量管理即可。ASIL 分解允许把一个高等级目标分解为多个较低等级要素，但前提是**独立性**：

```text
ASIL D → ASIL B(D) + ASIL B(D)
ASIL D → ASIL C(D) + ASIL A(D)
ASIL D → ASIL D(D) + QM(D)
```

括号表示“以原 ASIL 要求开发”，分解不能降低独立性、共因分析与验证要求。若两个要素共享电源、时钟、软件分区，分解假设可能不成立。

### 安全机制与诊断覆盖度

安全机制是针对失效模式的检测/控制手段，例如：

- 双核锁步、ECC、CRC、MPU、程序流监控；
- 合理性检查、冗余传感器比较、E2E 保护；
- 看门狗、时序监控、安全状态切换。

诊断覆盖度（DC）衡量机制能检测多少失效模式；高 ASIL 需要更高 DC 与更严格的验证。机制不是越多越好，而是与失效模式、FTTI 与安全状态匹配。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 安全相关能力 | 配置要点 |
|---|---|---|
| **WdgM / Wdg** | 程序流/时序监督 | SE、检查点、窗口 |
| **Os** | 内存/时序保护 | MPU、Timing Protection |
| **Dem / FiM** | 故障记录与功能抑制 | 事件、DTC、降级 |
| **E2E** | 通信完整性 | CRC、计数器、超时 |
| **Mcu / Fls** | 时钟/存储安全 | 时钟监控、ECC |
| **Csm / HSM** | 密码与安全启动 | 密钥、签名 |

AUTOSAR 提供机制，但安全目标、ASIL 分配与验证策略必须由项目安全流程定义。不要用“用了 AUTOSAR”代替功能安全论证。

:::warning ASIL 分解不是“打折”
分解要求独立性、共因分析与完整验证。把 ASIL D 直接写成两个 ASIL B 而不证明独立性，是典型的安全案例缺陷。
:::

## 工程实现与代码/配置示例

下面的例子实现一个安全目标监控：传感器值超范围或冗余不一致时，进入安全状态并记录 Dem 事件。机制简单，但展示了“检测—确认—安全状态—记录”的闭环。

```c title="SafetyMonitor.c · 安全目标监控骨架"
#include "Dem.h"

extern void SafetyActuator_EnterSafeState(void);

typedef enum {
    SAFETY_OK = 0,
    SAFETY_DEGRADED,
    SAFETY_FAULT
} SafetyState;

static SafetyState g_safetyState = SAFETY_OK;

SafetyState SafetyMonitor_Update(uint16 primary, uint16 redundant)
{
    boolean rangeFault = (primary < 200U) || (primary > 3900U);
    uint16 diff = (primary > redundant) ? (primary - redundant)
                                        : (redundant - primary);
    boolean redundancyFault = diff > 150U;

    if (rangeFault || redundancyFault) {
        g_safetyState = SAFETY_FAULT;
        (void)Dem_SetEventStatus(DemConf_Event_SafetyGoalViolation,
                                 DEM_EVENT_STATUS_FAILED);
        SafetyActuator_EnterSafeState();
    } else {
        g_safetyState = SAFETY_OK;
        (void)Dem_SetEventStatus(DemConf_Event_SafetyGoalViolation,
                                 DEM_EVENT_STATUS_PASSED);
    }

    return g_safetyState;
}
```

真实实现要包含去抖、FTTI、故障注入与验证证据；示例只展示结构。

## 常见工程陷阱与调试技巧

### 陷阱 1：ASIL 定级缺乏依据

S/E/C 评估没有场景、数据与假设，安全目标无法评审。用 HARA 记录每个参数的 rationale，并覆盖运行模式与环境。

### 陷阱 2：安全机制与失效模式不匹配

堆了 ECC/CRC，却没覆盖卡滞、共因失效或时序错误。从 FMEA/FTA 反推机制，确保诊断覆盖度与 FTTI 匹配。

### 陷阱 3：ASIL 分解独立性不成立

分解要素共享电源/时钟/软件，共因失效未分析。做 DFA（相关失效分析），证明独立性或调整分解。

### 陷阱 4：FFI 缺失

非安全功能占满 CPU/内存，安全功能超时。用 MPU、时序保护、资源预算与分区隔离，验证最坏情况。

### 陷阱 5：验证只做正常工况

没有故障注入、边界与最坏时序测试。按 ASIL 要求做单元/集成/系统验证，保留覆盖率与安全案例证据。

:::tip 从安全目标反推软件架构
先写“系统必须避免什么”，再分配到检测机制、安全状态与验证。架构评审时逐条对照安全目标，比事后补文档有效。
:::

## 自检清单

:::qa HARA 的输出是什么？
识别危害事件，评估严重度、暴露率、可控性，导出安全目标与 ASIL；同时定义安全状态与运行模式。它是功能安全概念的输入。
:::

:::qa ASIL 分解的前提是什么？
分解要素之间必须充分独立，共因/级联失效已分析，且按原 ASIL 要求开发与验证。独立性不成立时分解无效。
:::

:::qa 诊断覆盖度与 FTTI 的关系是什么？
安全机制必须在故障容错时间间隔内检测并响应失效；诊断覆盖度衡量检测能力。机制、去抖与安全状态切换时间共同决定是否满足 FTTI。
:::

:::qa 什么是 FFI（Freedom From Interference）？
防止不同安全等级/非安全功能相互干扰，导致安全功能失效。通过内存保护、时序保护、分区与资源隔离实现并验证。
:::

:::qa 为什么“用了 AUTOSAR”不等于满足功能安全？
AUTOSAR 提供机制与标准接口，但安全目标、ASIL 分配、机制覆盖度与验证证据必须由项目安全流程完成。工具与框架不能替代安全论证。
:::
