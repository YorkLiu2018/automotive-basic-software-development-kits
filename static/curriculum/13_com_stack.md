---
code: P03 · M13
platform: AUTOSAR CP R25-11 · AURIX TC3xx / S32K3
time: 100–120 min
prereq: 完成 M10 / M12，理解 PDU、信号与周期任务
---

Com 是应用信号与总线 PDU 之间的翻译层：它把多个信号打包进一个 PDU，按发送模式触发，按接收超时监控，并通过 PduR 交给 CanIf 或 CanTp。大多数“信号值不对 / 总线周期抖动 / 超时误报”的问题，都能在 Com 的打包规则、更新位和超时配置里找到根因。

## 本模块解决什么问题

- **信号值错位**：起始位、字节序或长度配置与 DBC/ARXML 不一致，解析出完全不同的值。
- **更新位使用错误**：接收端一直读到旧值，或把未更新的 0 当成有效数据。
- **发送周期抖动**：TxMode 与主函数周期不匹配，报文成组突发。
- **超时误报**：Deadline Monitoring 配置过紧，或接收任务被高优先级任务阻塞。
- **多帧信号丢失**：CanTp 分段与 Com 超时/缓冲不匹配，长报文重组失败。

## 原理与机制

### 信号打包：位是契约

Com 配置把每个信号映射到 PDU 的起始位、长度、字节序、缩放与偏移。发送时按位打包，接收时按位解包。

```text title="信号打包示意（Intel / Little Endian）"
Byte 0        Byte 1        Byte 2
[7 6 5 4 3 2 1 0][7 6 5 4 3 2 1 0][7 6 5 4 3 2 1 0]
|---- Signal A: start 0, len 12 ----|
                  |-- Signal B: start 12, len 4 --|
```

工程上必须核对：

- **起始位编号规则**：不同工具对 bit 0 的定义不同（LSB / MSB），DBC 与 ARXML 的起始位可能差 1。
- **字节序**：Intel（小端）与 Motorola（大端）不能混。
- **缩放 / 偏移**：物理值 = 原始值 × factor + offset，浮点与整数转换会引入舍入。
- **更新位**：接收端用它判断“本次是否更新”，不是数据的一部分。

### 发送模式与超时

Com 支持周期发送、事件发送、混合发送，以及发送截止时间监控（MDT）。典型配置：

| 模式 | 行为 | 适用 |
|---|---|---|
| Periodic | 每个周期发送 | 周期状态、传感器值 |
| Event | 信号更新时发送 | 事件、故障状态 |
| Mixed | 周期 + 事件 | 既要保活又要及时 |
| None | 仅由上层触发 | 诊断/网络管理 |

接收侧有 Deadline Monitoring：在配置时间内没有收到更新，Com 会通知超时或调用回调。超时时间要覆盖最坏总线负载与任务抖动，不能只按理论周期设置。

```mermaid title="图 13-1 Com 发送与 PduR 路由"
sequenceDiagram
  participant A as 应用 SWC
  participant C as Com
  participant P as PduR
  participant I as CanIf
  A->>C: Com_SendSignal
  C->>C: 写入信号 / 置更新位
  C->>P: PduR_ComTransmit
  P->>I: CanIf_Transmit
  I-->>P: TxConfirmation
  P-->>C: Com_TxConfirmation
```

### Signal Group 与一致性

需要原子更新的多个信号应放进同一个 Signal Group。`Com_SendSignalGroup` / `Com_ReceiveSignalGroup` 保证组内信号在同一 PDU 中一致更新；逐个发送可能让接收端看到“半新半旧”的组合。

### CanTp 与长报文

超过 8 字节（或 CAN FD 单帧长度）的诊断/标定数据由 CanTp 分段。Com 不直接处理分段；上层需要关注：

- CanTp 的流控、STmin、Block Size；
- 接收缓冲与 Com PDU 长度；
- 重组超时与 Com 超时的叠加；
- CAN FD 下单帧长度与 TP 参数的变化。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 关键配置 |
|---|---|---|
| **Com** | 信号打包 / 解包、发送模式、超时 | ComSignal、ComIPdu、TxMode、Deadline |
| **PduR** | PDU 路由 | 源/目标模块与 PDU ID |
| **IpduM** | 多路复用 PDU | 选择器字段、容器 PDU |
| **CanTp** | 分段传输 | BS、STmin、超时、FD 长度 |
| **CanIf / Can** | 帧收发 | HTH/HRH、PDU 长度 |
| **Dcm / CanNm** | 诊断 / 网络管理 | 与 Com 共享 PduR 路由 |

Com 配置通常由系统描述（DBC / ARXML）导出；手工改 Com 配置而不同步 DBC，会导致解析与总线定义脱节。工具链版本与 Com 配置文件版本必须一起管理。

:::warning 更新位不是“有效位”
更新位表示“本次周期内信号是否被写入”，接收端处理后通常需要清除或依赖 Com 的访问模式。把更新位当成数据有效性判断，会在周期性发送模式下误判。
:::

## 工程实现与代码/配置示例

下面的例子写入一个车速信号，并读取一个温度信号。应用只操作 Com 信号 ID，不关心位偏移与字节序。

```c title="VehicleSignals.c · Com 信号读写"
#include "Com.h"

Std_ReturnType VehicleSignals_SetSpeed(uint16 speedKph)
{
    uint16 signalValue = speedKph;

    if (Com_SendSignal(ComConf_ComSignal_VehicleSpeed,
                       &signalValue) != E_OK) {
        return E_NOT_OK;
    }

    return E_OK;
}

Std_ReturnType VehicleSignals_GetCoolantTemp(sint16 *tempC)
{
    sint16 signalValue = 0;

    if (tempC == NULL_PTR) {
        return E_NOT_OK;
    }

    if (Com_ReceiveSignal(ComConf_ComSignal_CoolantTemp,
                          &signalValue) != E_OK) {
        return E_NOT_OK;   /* 未更新或超时 */
    }

    *tempC = signalValue;
    return E_OK;
}
```

Signal Group 的原子更新示例：

```c title="VehicleSignals.c · Signal Group 一致性"
Std_ReturnType VehicleSignals_UpdateDynamics(uint16 speed,
                                             sint16 yawRate)
{
    (void)Com_SendSignal(ComConf_ComSignal_SpeedInGroup, &speed);
    (void)Com_SendSignal(ComConf_ComSignal_YawRateInGroup, &yawRate);

    return Com_SendSignalGroup(ComConf_ComSignalGroup_Dynamics);
}
```

## 常见工程陷阱与调试技巧

### 陷阱 1：起始位与字节序错位

信号值“差一点”或“完全不对”，常见于 Intel/Motorola 混用、起始位差 1、长度超出 PDU。用 DBC 工具与 Com 配置逐位对照，抓一帧原始数据手工解包验证。

### 陷阱 2：接收端一直读旧值

忘记处理更新位、Com 主函数未被调度、或 Rx PDU 路由缺失。检查 Com_MainFunctionRx 的周期、PDU 接收回调、信号更新标志。

### 陷阱 3：发送模式与主函数周期不匹配

Com_MainFunctionTx 周期大于信号周期，报文会成组突发；小于硬件能力则增加负载。按总线周期与任务调度统一规划，不要各自为政。

### 陷阱 4：超时时间只按理论周期设置

总线高负载、任务抖动、CanTp 分段都会拉长实际间隔。超时时间要覆盖最坏情况，并区分“暂时未更新”与“通信故障”，避免误报 DTC。

### 陷阱 5：Signal Group 内信号逐个读取

逐个读取可能跨越多个 PDU 更新周期，得到不一致组合。需要原子性的信号必须用 Signal Group，并在接收后一次性处理。

:::tip 用原始帧反推配置
抓一帧总线数据，按 DBC 与 Com 配置分别解包，对比结果。这样能快速定位是“总线数据错”还是“Com 配置错”，避免在应用层反复加补偿。
:::

## 自检清单

:::qa Com 在通信栈中的位置和职责是什么？
Com 位于 PduR 之上、应用/RTE 之下，负责信号打包与解包、发送模式、更新位、超时监控与信号组一致性。它不直接操作 CAN 控制器，也不实现分段传输。
:::

:::qa Intel 与 Motorola 字节序在信号打包中有什么差异？
Intel（小端）信号的位按低字节到高字节排列，Motorola（大端）按高字节到低字节排列；起始位定义与位序不同。混用会导致数值错位，必须与 DBC/ARXML 严格一致。
:::

:::qa 更新位的作用是什么？为什么不能当数据有效性位？
更新位表示本次周期内信号是否被写入，用于接收端判断“是否有新数据”。它不表示信号物理上是否有效；周期性发送或故障值也可能更新，因此有效性需要额外的诊断或状态信号。
:::

:::qa 为什么需要 Signal Group？
多个相关信号需要原子更新，逐个发送可能让接收端看到不一致的组合。Signal Group 把组内信号放在同一 PDU 中一起提交，保证一致性。
:::

:::qa Com 超时时间应该如何设置？
覆盖最坏总线负载、任务抖动、CanTp 分段与重传时间，并留合理余量；同时区分短暂延迟与真实通信故障，避免过紧导致误报、过松导致故障发现太晚。
:::
