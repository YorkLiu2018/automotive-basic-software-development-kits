---
code: P02 · M10
platform: AURIX TC3xx / S32K3
time: 80–100 min
prereq: 完成 M08 / M09，了解 AUTOSAR 分层与 PDU 概念
---

在 AUTOSAR 里，应用看到的不是“CAN 帧”，而是信号、PDU 和诊断/网络管理消息。CanIf 负责把控制器邮箱抽象成统一的收发接口，PduR 负责把 PDU 路由到正确的上层模块。收发失败经常不是 CAN 控制器的问题，而是 PDU ID、路由路径或缓冲区配置没有对齐。

## 本模块解决什么问题

- **发送成功但对方收不到**：CanIf Tx PDU 映射错、ID 配置错或 PduR 路由缺失。
- **接收中断进了，数据没到 Com**：CanIf Rx PDU 没有绑定到正确的 PduR 目标。
- **发送缓冲溢出**：高周期报文叠加，CanIf 队列满，返回 `CANIF_E_NO_BUFFER`。
- **Tx 确认被误用**：把“写入邮箱成功”当作“对方已收到”，缺少应用层确认机制。
- **动态 ID / 多帧场景配置混乱**：CanIf 的静态 PDU 表与运行时 ID 不匹配。

## 原理与机制

### 分层与职责

```mermaid title="图 10-1 CAN 通信栈的分层与路由"
flowchart TB
  APP["应用 SWC"] --> RTE["RTE"]
  RTE --> COM["Com"]
  COM --> PDUR["PduR"]
  DCM["Dcm"] --> PDUR
  CANTP["CanTp"] --> PDUR
  CANNM["CanNm"] --> PDUR
  PDUR --> CANIF["CanIf"]
  CANIF --> CAN["Can Driver"]
  CAN --> BUS["CAN 控制器 / 总线"]
```

| 模块 | 层级 | 职责 |
|---|---|---|
| **Can** | MCAL | 控制器、邮箱、位定时、硬件收发 |
| **CanIf** | ECU 抽象 | 控制器抽象、Tx 缓冲、PDU 收发回调 |
| **PduR** | 服务层 | 按 PDU ID 路由到 Com / Dcm / CanTp / CanNm |
| **Com** | 服务层 | 信号打包、超时、更新位 |
| **CanTp** | 服务层 | 多帧分段与重组 |
| **CanNm** | 服务层 | 网络管理报文 |
| **Dcm** | 服务层 | 诊断请求 / 响应 |

CanIf 把硬件对象（HOH / HRH / HTH）映射成逻辑 PDU；PduR 再按配置把 PDU 交给上层。**每一层都有自己的 ID**，集成时最重要的是保证“CanIf PDU ID → PduR 路由 → 上层 PDU ID”三者的映射一致。

### 发送路径

```mermaid title="图 10-2 一次 CAN 发送的调用路径"
sequenceDiagram
  participant C as Com
  participant P as PduR
  participant I as CanIf
  participant D as Can Driver
  C->>P: PduR_ComTransmit(PduId, data)
  P->>I: CanIf_Transmit(CanIfTxPduId, data)
  I->>I: 写入 Tx 缓冲 / 选择 HTH
  I->>D: Can_Write(Hth, Can_PduType)
  D-->>I: 发送确认
  I-->>P: TxConfirmation
  P-->>C: Com_TxConfirmation
```

关键点：

- CanIf 可能有发送缓冲，`CanIf_Transmit` 返回成功只表示 PDU 被接受，不等于已上总线。
- 发送确认回来后才释放缓冲；如果上层在确认前复用同一缓冲区，会造成数据竞争。
- 高优先级 / 周期报文应放在独立 HTH 或独立缓冲，避免被低优先级大报文阻塞。

### 接收路径

```mermaid title="图 10-3 一次 CAN 接收的调用路径"
sequenceDiagram
  participant D as Can Driver
  participant I as CanIf
  participant P as PduR
  participant U as Com / Dcm / CanNm
  D->>I: CanIf_RxIndication(Mailbox, PduInfo)
  I->>I: 按 HRH / Rx PDU 匹配
  I->>P: PduR_CanIfRxIndication(PduId, data)
  P->>U: 路由到目标模块
```

接收侧要明确：邮箱过滤器、HRH 映射、Rx PDU ID、PduR 目标模块。任何一层缺失都会出现“中断有、数据无”或“数据进了错误的模块”。

## AUTOSAR / 标准中的对应模块与配置要点

| 配置对象 | 关键字段 | 常见错误 |
|---|---|---|
| CanIf Controller | 控制器 ID、模式 | 控制器未启动就发送 |
| CanIf HTH / HRH | 硬件对象句柄、控制器 | HTH 与 Can 配置不一致 |
| CanIf Tx PDU | CanIf Tx PDU ID、Can ID、长度 | ID 或长度与 Com 不一致 |
| CanIf Rx PDU | CanIf Rx PDU ID、HRH、上层 PDU | 路由目标缺失 |
| CanIf Buffer | 缓冲大小、优先级 | 缓冲过小导致丢帧 |
| PduR Routing Path | 源 PDU、目标模块、目标 PDU | 路径未使能 / ID 错位 |

CanIf 还承担控制器模式切换、Bus-off 通知、Tx 超时等职责；CanSM 通过这些接口管理总线状态。具体容器名以所用 BSW 版本为准 [待核实]。

:::warning 不要绕过 PduR 直接调用 CanIf
在集成调试时直接调用 `CanIf_Transmit` 可以快速验证链路，但量产应用应通过 Com / PduR 发送，否则会绕过信号打包、超时和路由策略，造成维护灾难。
:::

## 工程实现与代码/配置示例

下面的例子展示一次 CanIf 层发送。`CanIfTxPduId` 必须与 CanIf 配置中的 Tx PDU 一一对应，不能直接填 Can ID。

```c title="CanIfTx.c · 通过 CanIf 发送 PDU"
#include "CanIf.h"

Std_ReturnType CanIf_SendRaw(CanIfTxPduIdType txPduId,
                             const uint8 *data,
                             uint8 length)
{
    PduInfoType pdu;

    if (data == NULL_PTR) {
        return E_NOT_OK;
    }

    pdu.SduDataPtr = (uint8 *)data;
    pdu.SduLength = length;
    pdu.MetaDataPtr = NULL_PTR;

    return CanIf_Transmit(txPduId, &pdu);
}
```

一个简化的 CanIf / PduR 配置关系如下。真实工程由配置工具生成，PDU ID 不要手写猜测。

```xml title="CanIf / PduR 路由关系（结构示意）"
<ECUC-CONTAINER-VALUE>
  <SHORT-NAME>CanIfTxPdu_Status</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
    /AUTOSAR/EcucDefs/CanIf/CanIfInitCfg/CanIfTxPduCfg
  </DEFINITION-REF>
  <PARAMETER-VALUES>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">
        /AUTOSAR/EcucDefs/CanIf/CanIfInitCfg/CanIfTxPduCfg/CanIfTxPduId
      </DEFINITION-REF>
      <VALUE>0</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
  </PARAMETER-VALUES>
</ECUC-CONTAINER-VALUE>
```

对应的 PduR 路由要指向 Com 的 Tx PDU；如果路由路径未使能，CanIf 发送成功也不会到达 Com。

## 常见工程陷阱与调试技巧

### 陷阱 1：CanIf PDU ID 与 PduR 路由不一致

最常见的“发送无效果”。核对三张表：CanIf Tx PDU 表、PduR 路由表、Com Tx PDU 表；用调试器在 `CanIf_Transmit` 入口打印 PDU ID，与配置表逐项对照。

### 陷阱 2：Tx 缓冲溢出

高负载时 CanIf 返回 `CANIF_E_NO_BUFFER`，上层若忽略返回值会丢帧。按最坏总线负载估算缓冲深度，监控溢出计数，并区分“暂时忙”与“配置不足”。

### 陷阱 3：把 Can_Write 成功当成对方收到

CAN 是广播且无应用层确认；发送成功只代表帧被控制器接受。需要端到端确认时，使用应用层应答、E2E 保护或诊断确认，而不是依赖 Tx 回调。

### 陷阱 4：接收侧 HRH 与过滤器配置错误

邮箱过滤器把帧收进了错误的 HRH，CanIf 找不到匹配的 Rx PDU，数据被丢弃。用分析仪确认 ID，再核对 Can 控制器过滤器、HRH 映射和 CanIf Rx PDU 表。

### 陷阱 5：动态 ID 场景绕过静态表

部分项目使用动态 CAN ID（如诊断响应）。CanIf 静态 PDU 表可能不支持运行时改 ID；需要确认驱动能力，使用专用接口或预配置多个 PDU，不要直接改控制器寄存器绕过协议栈。

:::tip 用 PDU 计数器做链路定位
在 Can_Write、CanIf_Transmit、PduR 路由入口、Com 接收回调分别加计数器，能快速判断帧丢在哪一层。比只看总线上有没有帧更高效。
:::

## 自检清单

:::qa CanIf 与 PduR 的职责边界是什么？
CanIf 负责控制器抽象、HTH/HRH 映射、Tx 缓冲与收发回调；PduR 负责按 PDU ID 把数据路由到 Com、Dcm、CanTp、CanNm 等上层模块。CanIf 不解析信号，PduR 不操作硬件。
:::

:::qa CanIf_Transmit 返回 E_OK 是否代表报文已经发送到总线？
不代表。它只表示 PDU 已被 CanIf 接受（可能进入缓冲）。真正上总线要等 Can 驱动写入邮箱并完成仲裁/发送；发送确认通过回调返回。应用层确认需要额外机制。
:::

:::qa 接收路径中 HRH 与 Rx PDU 的关系是什么？
HRH 是硬件接收对象的抽象，CanIf 根据 HRH 与过滤器匹配 Rx PDU，再把 PDU 交给 PduR。HRH 映射或 Rx PDU 配置错误会导致帧被丢弃或路由到错误模块。
:::

:::qa 为什么高优先级报文需要独立 Tx 缓冲 / HTH？
共享缓冲时，低优先级大报文可能占满队列，导致高优先级报文排队延迟或丢失。独立 HTH 或独立缓冲可以保证关键报文的实时性。
:::

:::qa 如何定位“总线上有帧但 Com 收不到”的问题？
按接收路径逐层检查：控制器过滤器与 HRH、CanIf Rx PDU 匹配、PduR 路由目标、Com Rx PDU / 信号配置。用计数器或调试断点确认数据到达哪一层，再核对配置表。
:::
