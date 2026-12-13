---
code: P03 · M14
platform: AUTOSAR CP R25-11
time: 90–110 min
prereq: 完成 M10 / M13，了解 UDS 服务与 DTC 基本概念
---

诊断栈不是“Dcm 一个模块”，而是 Dcm、Dem、FiM、CanTp、PduR 与应用的协作链：Dcm 负责协议与会话，Dem 负责事件与 DTC 生命周期，FiM 负责在故障时抑制功能。任何一环配置错位，都会出现“服务能进但数据不对”或“DTC 永远不置位”的问题。本模块建立诊断栈的整体心智模型，具体服务细节在 Part 5 展开。

## 本模块解决什么问题

- **诊断请求无响应**：Dcm 会话 / 安全等级 / 寻址方式配置错误，或 CanTp 重组失败。
- **DTC 不置位或无法清除**：Dem 事件未绑定、debounce 逻辑不符合预期、状态位未更新。
- **故障后功能未抑制**：FiM 未配置或应用未查询功能许可，系统仍执行不安全动作。
- **快照 / 扩展数据缺失**：DTC 置位时没有记录环境数据，现场无法复现。
- **清除后故障立即重现**：清除逻辑与事件去抖 / 老化策略冲突。

## 原理与机制

### 诊断栈的分工

```mermaid title="图 14-1 诊断栈的协作关系"
flowchart TB
  TESTER["诊断仪"] --> CAN["CAN / CAN FD"]
  CAN --> CANTP["CanTp"]
  CANTP --> PDUR["PduR"]
  PDUR --> DCM["Dcm"]
  DCM --> DEM["Dem"]
  APP["应用 / 监控 SWC"] --> DEM
  DEM --> FIM["FiM"]
  FIM --> APP
  DEM --> NVM["NvM"]
```

- **Dcm**：解析 UDS 请求，管理会话、安全访问、服务分发、响应组装。
- **Dem**：接收应用上报的事件，执行去抖，维护 DTC 状态、快照、扩展数据、老化。
- **FiM**：把 DTC 状态映射为功能许可/禁止，供应用查询。
- **CanTp / PduR**：把多帧诊断报文送到 Dcm，并把响应发回总线。
- **NvM**：持久化 DTC 与快照，保证掉电后仍可读取。

### 从事件到 DTC

应用监控逻辑发现故障后，调用 `Dem_SetEventStatus` 上报事件。Dem 按配置执行去抖：

- **计数器去抖**：连续失败/通过达到阈值才改变状态。
- **时间去抖**：故障持续/恢复达到时间才改变状态。
- 去抖通过后更新 DTC 状态位，按配置记录快照与扩展数据，必要时触发 FiM 更新。

```mermaid title="图 14-2 事件去抖与 DTC 状态更新"
sequenceDiagram
  participant M as 监控 SWC
  participant D as Dem
  participant F as FiM
  participant N as NvM
  M->>D: Dem_SetEventStatus(FAILED)
  D->>D: 去抖计数 / 计时
  D->>D: 更新 DTC 状态位
  D->>F: 更新功能许可
  D->>N: 写入 DTC / 快照
  M->>D: Dem_SetEventStatus(PASSED)
  D->>D: 恢复计数 / 老化
```

DTC 状态字节的 8 个位（ISO 14229-1）覆盖“本次测试失败、本操作周期失败、待定、确认、清除后未测试、清除后失败、本周期未测试、警告灯请求”等语义。不要自己发明状态位，也不要把“事件失败”直接等同于“DTC 确认”。

### FiM：故障时的功能抑制

FiM 根据 DTC 状态查询功能许可。典型场景：

- 传感器故障 → 禁止闭环控制，进入开环/跛行。
- 通信故障 → 禁止依赖该信号的诊断功能。
- 执行器故障 → 禁止高功率输出。

FiM 只提供“许可/禁止”的判断，不替应用做安全决策。应用必须在每个使用点查询，而不是只在初始化时查一次。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 配置重点 | 常见错误 |
|---|---|---|
| **Dcm** | 会话、安全等级、服务表、DID、例程 | 服务未在会话中使能 |
| **Dem** | 事件、DTC、去抖、快照、老化 | 事件与 DTC 未绑定 |
| **FiM** | 功能、抑制条件、许可查询 | 应用未查询许可 |
| **CanTp** | 分段、流控、超时 | 重组超时导致请求丢失 |
| **NvM** | DTC / 快照块 | 掉电后数据丢失 |
| **PduR** | 诊断 PDU 路由 | 请求到不了 Dcm |

诊断配置与 UDS 服务表、DTC 目录、ODX/CDD 必须同源管理；手工维护多份表，迟早出现“诊断仪读到的 DTC 与代码不一致”。

:::note 标准边界
UDS 服务与 DTC 状态位定义在 ISO 14229 系列；OBD 的 PID、MIL 与就绪状态属于 ISO 15031 / SAE J1979。两套体系共享物理总线，但服务语义与法规要求不同，后续 Part 5 会分别展开。
:::

## 工程实现与代码/配置示例

下面的监控函数对传感器范围做检查，上报 Dem 事件，并在故障时查询 FiM 功能许可。

```c title="SensorMonitor.c · 事件上报与功能许可"
#include "Dem.h"
#include "FiM.h"

extern void SensorControl_EnterOpenLoop(void);

#define SENSOR_MIN_RAW  (200U)
#define SENSOR_MAX_RAW  (3900U)

void SensorMonitor_10ms(uint16 raw)
{
    boolean inRange = (raw >= SENSOR_MIN_RAW) && (raw <= SENSOR_MAX_RAW);
    boolean functionAllowed = FALSE;

    if (inRange) {
        (void)Dem_SetEventStatus(DemConf_Event_SensorRange,
                                 DEM_EVENT_STATUS_PASSED);
    } else {
        (void)Dem_SetEventStatus(DemConf_Event_SensorRange,
                                 DEM_EVENT_STATUS_FAILED);
    }

    (void)FiM_GetFunctionPermission(DemConf_FiM_Function_ClosedLoop,
                                    &functionAllowed);

    if (!functionAllowed) {
        /* 进入开环 / 跛行，而不是继续闭环 */
        SensorControl_EnterOpenLoop();
    }
}
```

Dem 事件 ID、DTC 编号、去抖参数与 FiM 功能 ID 均来自配置生成，不能手写猜测。

## 常见工程陷阱与调试技巧

### 陷阱 1：把事件失败直接当 DTC 确认

事件失败只代表本次检查失败；DTC 需要经过去抖、状态位更新与确认逻辑。诊断仪读到“未确认”并不代表代码没上报，先查 Dem 去抖与操作周期配置。

### 陷阱 2：清除 DTC 后立即重现

`0x14` 清除后，如果故障仍存在，事件会再次失败并在去抖后重新置位。这是正常行为；若希望“清除后本周期不立即重现”，需要按法规/项目要求设计测试条件，而不是屏蔽上报。

### 陷阱 3：FiM 只在初始化查询一次

故障可能在运行中出现，功能许可会变化。每个使用点或每个控制周期查询，确保故障后及时降级；同时避免在高频中断里做复杂查询。

### 陷阱 4：快照数据不足

只记录 DTC 编号，没有电压、温度、车速、原始传感器值，现场无法复现。按 DTC 设计快照与扩展数据，并确认 NvM 写入策略与掉电保护。

### 陷阱 5：诊断请求到达但响应超时

CanTp 重组超时、Dcm 处理时间超过 P2、响应长度超过缓冲都会导致超时。用总线分析仪看流控帧与响应帧，区分传输层与应用层问题。

:::tip DTC 生命周期要画图
把“未测试 → 失败 → 待定 → 确认 → 老化/治愈 → 清除”画成状态图，和 Dem 配置逐项对照。只看代码很难发现去抖与老化参数的组合问题。
:::

## 自检清单

:::qa Dcm、Dem、FiM 三者的职责边界是什么？
Dcm 处理 UDS 协议、会话、安全访问与服务分发；Dem 管理事件去抖、DTC 状态、快照与老化；FiM 把 DTC 状态映射为功能许可。应用负责监控与执行降级动作。
:::

:::qa 事件上报后 DTC 为什么没有立即置位？
Dem 需要按配置执行去抖（计数或时间），达到阈值后才更新 DTC 状态位；还可能受操作周期、使能条件与确认逻辑影响。事件失败不等于 DTC 立即确认。
:::

:::qa FiM 的作用是什么？为什么应用必须主动查询？
FiM 根据 DTC 状态提供功能许可/禁止，帮助系统在故障时进入安全降级。它不替应用执行动作，应用必须在使用点查询许可并执行相应策略。
:::

:::qa DTC 快照与扩展数据有什么区别？
快照记录 DTC 首次/最近置位时的环境数据（电压、温度、车速等）；扩展数据可记录更丰富的上下文或计数。两者都用于现场复现与根因分析，存储与更新策略由 Dem/NvM 配置决定。
:::

:::qa 清除 DTC 后故障再次出现，是否说明清除失败？
不一定。若故障条件仍存在，事件会再次失败并重新置位。清除只清除存储与状态，不修复故障；应按测试条件与去抖逻辑判断是否符合预期。
:::
