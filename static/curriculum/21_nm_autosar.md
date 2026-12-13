---
code: P04 · M21
platform: AUTOSAR CP R25-11 · CAN / CAN FD
time: 85–105 min
prereq: 完成 M20，熟悉 ComM / PduR / CanIf 的配置
---

AUTOSAR Nm 把网络管理标准化成一组状态机、定时器与 NM 报文。CanNm 负责 CAN 通道上的具体行为，NmIf 做多通道抽象，Nm 提供统一 API。理解 Repeat Message、Normal Operation、Ready Sleep 三个子状态以及四个定时器，才能判断“网络为什么还不睡”或“为什么醒得太早”。

## 本模块解决什么问题

- **网络无法进入 Bus Sleep**：定时器、请求状态或 PN 过滤配置不正确。
- **NM 报文周期异常**：NmMsgCycleTime、立即发送次数与主函数周期不匹配。
- **唤醒后状态机卡住**：Repeat Message 未结束、协调者未释放或 NM PDU 配置错误。
- **多通道 NM 不一致**：NmIf 映射错误，某个通道已睡、另一个仍在发。
- **PN 与 NM 冲突**：部分网络过滤把关键 NM 报文滤掉，节点无法参与协调。

## 原理与机制

### CanNm 状态机

```mermaid title="图 21-1 CanNm 状态机（概念）"
stateDiagram-v2
  [*] --> BusSleep
  BusSleep --> NetworkMode: 唤醒 / 网络请求
  state NetworkMode {
    [*] --> RepeatMessage
    RepeatMessage --> NormalOperation: RepeatMessageTime 到期
    NormalOperation --> ReadySleep: 释放网络请求
    ReadySleep --> NormalOperation: 重新请求
  }
  NetworkMode --> PrepareBusSleep: 所有请求释放 / 超时
  PrepareBusSleep --> BusSleep: WaitBusSleepTime 到期
```

- **Repeat Message**：唤醒后快速发送 NM 报文，通知网络并收集节点信息。
- **Normal Operation**：节点需要网络，周期发送 NM 报文。
- **Ready Sleep**：本节点不再需要网络，但仍保持接收；等待其他节点释放。
- **Prepare Bus Sleep**：停止发送，等待总线安静。
- **Bus Sleep**：低功耗，等待唤醒。

### 定时器与报文

| 定时器 | 作用 | 配置注意 |
|---|---|---|
| NmMsgCycleTime | NM 报文周期 | 与总线负载、主函数周期匹配 |
| NmRepeatMessageTime | Repeat Message 持续时间 | 覆盖网络稳定与节点发现 |
| NmTimeoutTime | 接收 NM 报文超时 | 大于最坏网络延迟，避免误判 |
| NmWaitBusSleepTime | 准备睡眠等待 | 保证总线安静与收发器状态 |
| NmImmediateNmTransmissions | 唤醒立即发送次数 | 提高唤醒可靠性，避免风暴 |

CAN NM 报文通常为 8 字节：

```text
Byte 0      Byte 1                 Byte 2..7
Source Node ID | Control Bit Vector | User Data / PN Info
```

控制位向量包含 Repeat Message Request、Active Wakeup、PN 信息等；具体位定义随 AUTOSAR 版本与配置变化 [待核实]。不要手工拼 NM 报文，使用 CanNm 配置与 API。

### 多通道与 NmIf

NmIf 把多个总线通道（CAN、LIN、Ethernet）抽象成统一网络句柄。每个通道有自己的 CanNm 状态机，Nm 负责跨通道协调。多通道项目中要明确：

- 网络句柄与通道映射；
- 通道间的唤醒/休眠依赖；
- 网关是否转发 NM 报文；
- 某个通道故障时的降级策略。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置 / API |
|---|---|---|
| **Nm** | 统一网络管理接口 | `Nm_NetworkRequest`、`Nm_NetworkRelease`、`Nm_GetState` |
| **NmIf** | 多通道抽象 | 网络句柄、通道映射 |
| **CanNm** | CAN NM 状态机与报文 | 定时器、节点 ID、PN |
| **ComM** | 通信模式与用户请求 | 用户映射、Full/No Communication |
| **CanIf / Can** | NM PDU 收发 | NM PDU ID、Rx/Tx 配置 |
| **EcuM** | 唤醒/休眠 | 唤醒源、Sleep 目标 |

CanNm 定时器之间存在约束：NmTimeoutTime 通常大于 NmMsgCycleTime 的若干倍；NmWaitBusSleepTime 要覆盖收发器与总线安静时间。参数不是孤立的，配置评审要一起看。

:::warning NM 不是“心跳”
NM 报文用于网络协调，不是应用层心跳。把 NM 当作节点健康证明，会误判“总线还在、节点已故障”。节点健康需要应用层监控或功能安全机制。
:::

## 工程实现与代码/配置示例

下面的例子通过 Nm 接口申请/释放网络，并读取当前状态用于诊断。

```c title="NmControl.c · 网络请求与状态"
#include "Nm.h"

Std_ReturnType NmControl_Request(void)
{
    return Nm_NetworkRequest(NmConf_Network_Can);
}

void NmControl_Release(void)
{
    (void)Nm_NetworkRelease(NmConf_Network_Can);
}

Std_ReturnType NmControl_GetState(Nm_StateType *state)
{
    if (state == NULL_PTR) {
        return E_NOT_OK;
    }

    return Nm_GetState(NmConf_Network_Can, state);
}
```

CanNm 配置片段（结构示意）：

```xml title="CanNm 定时器配置（结构示意）"
<ECUC-CONTAINER-VALUE>
  <SHORT-NAME>CanNmChannel_0</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
    /AUTOSAR/EcucDefs/CanNm/CanNmChannelConfig
  </DEFINITION-REF>
  <PARAMETER-VALUES>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">
        /AUTOSAR/EcucDefs/CanNm/CanNmChannelConfig/CanNmMsgCycleTime
      </DEFINITION-REF>
      <VALUE>500</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
  </PARAMETER-VALUES>
</ECUC-CONTAINER-VALUE>
```

## 常见工程陷阱与调试技巧

### 陷阱 1：定时器参数互相矛盾

NmTimeoutTime 小于最坏网络延迟导致误判节点丢失；NmWaitBusSleepTime 太短导致收发器未静默。用总线分析仪测实际 NM 周期与超时，结合配置核对。

### 陷阱 2：网络请求不释放

与 M20 相同，但 AUTOSAR 中还要检查 ComM 用户与 Nm 请求是否重复申请。用计数或状态机统一管理，避免多个模块各自申请。

### 陷阱 3：Repeat Message 未按预期结束

NmRepeatMessageTime 过长会延迟进入正常通信；过短可能未完成节点发现。根据网络规模与唤醒策略配置，并在 HIL 上验证唤醒时间。

### 陷阱 4：NmIf 映射错误

多通道项目中，网络句柄映射到错误的 CanNm 通道，导致某个通道永远不睡或无法唤醒。核对 NmIf / CanNm / CanIf 三层配置的通道 ID。

### 陷阱 5：PN 过滤误伤 NM 报文

部分网络过滤把 NM 报文或关键唤醒帧滤掉，节点无法参与协调。核对 PN 掩码、NM PDU 与收发器选择性唤醒配置，保留必要的协调报文。

:::tip 抓一轮完整休眠-唤醒过程
从请求释放开始，记录 NM 报文、ComM 状态、CanNm 状态、收发器模式与电流。单看某一帧无法判断状态机是否按预期推进。
:::

## 自检清单

:::qa CanNm 的 Repeat Message、Normal Operation、Ready Sleep 分别表示什么？
Repeat Message 是唤醒后的快速通告阶段；Normal Operation 表示节点需要网络并周期发送 NM 报文；Ready Sleep 表示本节点不再需要网络但仍保持接收，等待其他节点释放。
:::

:::qa NmMsgCycleTime 与 NmTimeoutTime 应如何配合？
NmTimeoutTime 必须大于最坏网络延迟与若干 NM 周期，避免正常抖动误判超时；同时不能过大，否则节点丢失发现太晚。两者与总线负载、主函数周期一起核算。
:::

:::qa NmIf 在多通道网络管理中的作用是什么？
NmIf 把多个总线通道的 NM 实现抽象成统一网络句柄，向上提供一致的 Nm API，并协调通道间的唤醒/休眠关系。
:::

:::qa 为什么 NM 报文不能当作节点健康心跳？
NM 报文只表明网络协调状态与节点参与情况，不能证明应用功能正常。节点可能 NM 正常但应用任务卡死，需要应用层监控或安全机制。
:::

:::qa 如何定位“网络无法进入 Bus Sleep”？
检查所有网络请求者是否释放、ComM 用户状态、CanNm 定时器、NM 报文是否仍在发送、PN 过滤与收发器模式。用总线分析仪和状态跟踪定位最后保持唤醒的节点。
:::
