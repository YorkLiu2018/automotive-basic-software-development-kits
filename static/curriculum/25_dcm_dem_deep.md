---
code: P05 · M25
platform: AUTOSAR CP R25-11 · ISO 14229-1
time: 100–120 min
prereq: 完成 M14 / M23，理解 UDS 服务与 DTC 基本概念
---

Dcm 是诊断服务的“前台”，Dem 是故障事件的“后台”。前台负责会话、安全、服务表与响应；后台负责去抖、状态位、快照、老化与清除。两者配置分离，但通过 DTC 状态与诊断服务紧密耦合。把 Dcm 服务表和 Dem 事件表放在一起评审，是诊断集成最有效的手段。

## 本模块解决什么问题

- **服务在错误会话可用 / 不可用**：Dcm 服务表与会话/安全等级配置错位。
- **DTC 状态位不符合诊断规范**：去抖、操作周期、老化与确认逻辑组合错误。
- **清除后状态异常**：0x14 清除与 Dem 状态机、NvM 写回冲突。
- **快照数据不完整**：DTC 置位时未采集关键环境量，现场无法复现。
- **诊断响应时间超标**：Dcm 处理 / Dem 查询 / NvM 写入阻塞主函数。

## 原理与机制

### Dcm 的三层结构

```mermaid title="图 25-1 Dcm 的 DSL / DSD / DSP 分层"
flowchart TB
  COM["CanTp / PduR"] --> DSL["DSL<br/>会话、安全、寻址、定时"]
  DSL --> DSD["DSD<br/>服务表、子功能、权限"]
  DSD --> DSP["DSP<br/>DID / 例程 / 数据实现"]
  DSP --> APP["应用 / Dem / NvM"]
```

- **DSL（Diagnostic Session Layer）**：会话、安全访问、P2/P2*、请求/响应缓冲。
- **DSD（Diagnostic Service Dispatcher）**：服务表，决定服务在哪个会话/安全等级可用、调用哪个处理函数。
- **DSP（Diagnostic Service Processing）**：DID 读写、例程控制、DTC 读取等具体实现。

服务表是诊断行为的“权限矩阵”；任何新增服务都要同时更新服务表、DID/例程定义、ODX/CDD 与测试用例。

### Dem 的 DTC 生命周期

```mermaid title="图 25-2 Dem 事件到 DTC 的生命周期"
stateDiagram-v2
  [*] --> NotTested
  NotTested --> Pending: 去抖后失败
  Pending --> Confirmed: 满足确认条件
  Confirmed --> Aging: 连续通过 / 老化条件
  Aging --> NotTested: 老化完成
  Pending --> Passed: 去抖后通过
  Confirmed --> Confirmed: 再次失败
  Confirmed --> NotTested: 0x14 清除
```

DTC 状态字节的 8 个位（ISO 14229-1）包括：

- testFailed
- testFailedThisOperationCycle
- pendingDTC
- confirmedDTC
- testNotCompletedSinceLastClear
- testFailedSinceLastClear
- testNotCompletedThisOperationCycle
- warningIndicatorRequested

位名与具体实现可能略有差异，但语义必须与诊断规范一致。**事件失败 ≠ DTC 确认**，中间隔着去抖、操作周期与确认条件。

### 去抖、老化与快照

- **去抖**：计数器或时间窗口，过滤瞬时抖动；阈值与步长决定灵敏度。
- **老化（Aging）**：DTC 连续多个操作周期通过后自动清除，避免历史故障永久占用。
- **治愈（Healing）**：状态位由失败恢复为通过，但不一定立即删除 DTC。
- **快照 / 扩展数据**：DTC 置位时的电压、温度、车速、原始信号等，按配置采集与更新。
- **清除**：0x14 清除 DTC 与相关状态；是否立即重新置位取决于故障是否仍存在。

## AUTOSAR / 标准中的对应模块与配置要点

| 配置对象 | 关键点 | 常见错误 |
|---|---|---|
| Dcm 服务表 | 服务、会话、安全等级 | 服务在错误会话开放 |
| Dcm DID / 例程 | 长度、读写权限 | 长度/字节序不一致 |
| Dcm 定时器 | P2 / P2*、S3 | 与诊断仪不匹配 |
| Dem 事件 | 事件 ID、DTC、去抖 | 事件未绑定 DTC |
| Dem 操作周期 | 周期开始/结束 | 状态位不更新 |
| Dem 快照 | 数据项、触发条件 | 采集缺失/覆盖 |
| Dem 老化 | 老化周期、阈值 | 故障永久不消失或过早清除 |
| NvM | DTC / 快照持久化 | 掉电丢失 |

:::warning 状态位不是“故障等级”
DTC 状态位描述测试与确认过程，不是严重度。严重度、警告灯与功能抑制由项目规范与 FiM 决定，不能只看 confirmedDTC。
:::

## 工程实现与代码/配置示例

下面的例子在满足使能条件时上报事件，并读取 DTC 状态用于诊断仪查询。实际 Dem API 与状态类型以版本为准 [待核实]。

```c title="DemMonitor.c · 事件上报与状态查询"
#include "Dem.h"

void DemMonitor_10ms(uint16 raw, boolean voltageValid)
{
    Dem_EventStatusType status;

    if (!voltageValid) {
        /* 使能条件不满足：不更新事件，避免误报 */
        return;
    }

    status = (raw < 200U || raw > 3900U)
                 ? DEM_EVENT_STATUS_FAILED
                 : DEM_EVENT_STATUS_PASSED;

    (void)Dem_SetEventStatus(DemConf_Event_RangeCheck, status);
}

Std_ReturnType DemMonitor_GetStatus(Dem_DtcStatusByteType *status)
{
    if (status == NULL_PTR) {
        return E_NOT_OK;
    }

    return Dem_GetStatusOfDTC(DemConf_Dtc_RangeCheck, status);
}
```

DID 读取处理函数应只返回规范定义的数据，不做阻塞操作；耗时数据由后台任务准备缓存。

## 常见工程陷阱与调试技巧

### 陷阱 1：服务表权限过宽

在默认会话开放写 DID / 例程，诊断仪误操作即可改变 ECU 状态。按最小权限原则配置服务表，安全相关服务要求解锁与条件检查。

### 陷阱 2：去抖参数与故障特性不匹配

瞬时干扰被确认成 DTC，或真实间歇故障被过滤掉。用故障注入与路谱数据调整阈值/时间，覆盖冷启动、电压跌落与 EMC 场景。

### 陷阱 3：老化 / 治愈与法规冲突

不同法规对 DTC 老化、清除后重现、永久 DTC 有不同要求。先确定法规与 OEM 规范，再配置 Dem 老化与 0x14 行为，不能套用默认值。

### 陷阱 4：快照采集阻塞诊断

DTC 置位时同步采集大量数据，导致诊断响应超时。快照由 Dem 在后台采集/缓存，Dcm 只读结果；必要时限制数据量与采集频率。

### 陷阱 5：清除与 NvM 写回竞争

0x14 清除后，NvM 仍把旧 DTC 写回，导致“清除后故障又出现”。协调 Dem 清除、NvM 写回与操作周期，确认写入顺序与缓存一致性。

:::tip 画一张 DTC 状态位时序图
把事件失败、去抖、操作周期、确认、老化、清除画在同一时间轴，对照 Dem 配置与诊断仪读取结果。比单独看状态位定义更容易发现组合问题。
:::

## 自检清单

:::qa Dcm 的 DSL、DSD、DSP 分别负责什么？
DSL 负责会话、安全、寻址与定时；DSD 负责服务表与权限分发；DSP 负责 DID、例程、DTC 等具体服务实现。三层分工让协议与业务解耦。
:::

:::qa 事件失败后 DTC 为什么会经历 Pending 而不是直接 Confirmed？
Dem 需要按去抖、操作周期与确认条件判断故障是否真实稳定。Pending 表示已检测到失败但尚未满足确认条件，避免瞬时干扰直接成为确认 DTC。
:::

:::qa DTC 老化与治愈的区别是什么？
治愈是状态位从失败恢复为通过；老化是连续多个操作周期通过后自动删除 DTC/释放存储。治愈不等于立即清除历史记录。
:::

:::qa 快照数据应该在什么时候采集？
按 Dem 配置在 DTC 首次/最近置位时采集，记录电压、温度、车速、原始信号等环境量；采集应在后台完成，避免阻塞诊断响应。
:::

:::qa 清除 DTC 时要注意哪些交互？
协调 Dem 状态机、NvM 写回、FiM 功能许可与操作周期，确保清除后不会立即写回旧值；同时符合法规对永久 DTC 与重现的要求。
:::
