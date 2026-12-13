---
code: P05 · M24
platform: ISO 15765-2 · CAN / CAN FD
time: 90–110 min
prereq: 完成 M23 前置可先读本模块，理解 CAN 帧与 PCI 概念
---

UDS 消息可能只有几个字节，也可能长达几 MB；CAN 单帧只有 8 字节（CAN FD 最多 64 字节）。ISO 15765-2（CAN TP）用单帧、首帧、连续帧和流控帧把长消息切分、重组，并用心跳式的流控与定时器保证收发双方不失控。诊断刷写失败，很多根因就在 STmin、Block Size 和序列号。

## 本模块解决什么问题

- **长诊断响应超时**：首帧发出后没有收到流控，或 Block Size / STmin 不匹配。
- **重组数据错位**：连续帧序列号回绕处理错误、padding 被当成数据。
- **刷写速度异常慢**：STmin 配置过大，或每帧等待流控。
- **CAN FD 单帧长度错误**：仍按经典 CAN 的 7 字节规则处理。
- **寻址方式不匹配**：普通/扩展/混合寻址配置不同，请求到不了 Dcm。

## 原理与机制

### 四种帧类型

| 类型 | PCI 高 4 位 | 作用 | 关键字段 |
|---|---|---|---|
| 单帧 SF | 0x0 | 一帧装下完整消息 | SF_DL |
| 首帧 FF | 0x1 | 多帧消息的第一帧 | FF_DL |
| 连续帧 CF | 0x2 | 后续数据 | SN（序列号） |
| 流控帧 FC | 0x3 | 接收方控制发送节奏 | FS、BS、STmin |

```text title="经典 CAN 帧格式（8 字节）"
SF:  [0x0L][data ...][padding]
FF:  [0x1H][0xLL][data ...]        FF_DL = 12 bit
CF:  [0x2N][data ...][padding]     SN = 0..15 循环
FC:  [0x3S][BS][STmin][padding]    S=0 CTS / 1 WAIT / 2 OVFLW
```

CAN FD 支持更长的单帧与更大的首帧长度，需使用 ISO 15765-2:2016 的扩展长度规则；不能把经典 CAN 的 7 字节上限直接套用 [待核实具体 FD 配置]。

### 多帧传输流程

```mermaid title="图 24-1 多帧诊断响应的传输"
sequenceDiagram
  participant T as 诊断仪
  participant E as ECU
  T->>E: 请求（可能 SF 或 FF/CF）
  E->>T: FF（总长度 + 首段数据）
  T->>E: FC（CTS, BS, STmin）
  E->>T: CF 0
  E->>T: CF 1 ...
  Note over T,E: 每 BS 帧后等待下一次 FC
  E-->>T: 完整响应
```

- **FF_DL** 告诉接收方总长度；接收方据此分配缓冲。
- **BS** 表示发送方在等待下一次流控前可连续发送的帧数；BS=0 表示不再需要流控。
- **STmin** 是连续帧之间的最小间隔；0x00–0x7F 为毫秒，0xF1–0xF9 为 100–900 微秒。
- **FS**：CTS 继续发送、WAIT 等待、OVFLW 缓冲不足。

### 定时器与寻址

ISO 15765-2 定义了 N_As、N_Ar、N_Bs、N_Br、N_Cs、N_Cr 等网络层定时器，分别约束发送/接收确认、流控等待与连续帧间隔。参数过紧会误超时，过松会拖慢刷写。

寻址方式：

- **Normal addressing**：CAN ID 直接标识连接，数据场全是 PCI + 数据。
- **Extended addressing**：数据场第一个字节是目标地址，后面才是 PCI + 数据。
- **Mixed addressing**：结合 CAN ID 与地址字节，常用于远程诊断。

诊断仪与 ECU 必须使用相同的寻址方式，否则 PCI 会被解析错位。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 / 配置 | 职责 | 关键点 |
|---|---|---|
| **CanTp** | 分段、重组、流控、定时器 | BS、STmin、N_As/N_Bs/N_Cr、FD 长度 |
| **PduR** | 诊断 PDU 路由 | 物理/功能寻址、目标 Dcm |
| **CanIf / Can** | 帧收发 | 诊断 CAN ID、padding、FD |
| **Dcm** | 应用层协议 | 请求/响应长度、P2 |
| **CanTp Rx/Tx NSdu** | 连接配置 | 地址、长度、超时 |

CanTp 的通道配置把“诊断 CAN ID / 地址”映射到 NSdu。物理寻址与功能寻址通常各有一套配置；刷写使用物理寻址，功能寻址用于广播读取。

:::warning 流控不是可选项
接收方必须按配置发送 FC；发送方必须等待 FC 再发 CF。缺少 FC 处理会导致首帧后停摆，表现为诊断仪一直等待或报 N_Bs 超时。
:::

## 工程实现与代码/配置示例

下面的例子是一个简化的接收状态机，用于理解 SF/FF/CF 的 PCI 解析。量产应使用 CanTp，不要自己实现完整 ISO 15765-2。

```c title="TpParser.c · 简化的 PCI 解析"
#include "Std_Types.h"

void TpParser_Deliver(const uint8 *data, uint16 length);

typedef enum {
    TP_RX_IDLE = 0,
    TP_RX_WAIT_CF
} TpRxState;

static TpRxState g_tpState = TP_RX_IDLE;
static uint16 g_tpRemaining = 0U;
static uint8 g_tpNextSn = 1U;

void TpParser_Rx(const uint8 *data, uint8 length)
{
    uint8 pciType;
    uint8 sn;

    if ((data == NULL_PTR) || (length == 0U)) {
        return;
    }

    pciType = (uint8)(data[0] >> 4);

    if (pciType == 0x0U) {
        /* 单帧：低 4 位为长度（经典 CAN 上限 7） */
        uint8 sfLen = (uint8)(data[0] & 0x0FU);
        if (sfLen <= (uint8)(length - 1U)) {
            TpParser_Deliver(&data[1], sfLen);
        }
    } else if (pciType == 0x1U) {
        g_tpRemaining = ((uint16)(data[0] & 0x0FU) << 8) | data[1];
        g_tpNextSn = 1U;
        g_tpState = TP_RX_WAIT_CF;
        /* 发送 FC 的时机由 CanTp 处理 */
    } else if (pciType == 0x2U) {
        sn = (uint8)(data[0] & 0x0FU);
        if ((g_tpState == TP_RX_WAIT_CF) && (sn == g_tpNextSn)) {
            g_tpNextSn = (uint8)((g_tpNextSn + 1U) & 0x0FU);
            /* 追加数据，递减 g_tpRemaining */
        }
    }
}
```

长度、padding、FD 扩展与流控由 CanTp 配置处理；这段代码只用于说明 PCI 结构。

## 常见工程陷阱与调试技巧

### 陷阱 1：STmin 设置过大

刷写速度上不去，误以为 CAN 带宽不足。检查 CanTp / 诊断仪的 STmin，按接收能力与总线负载调小；CAN FD 下注意微秒级 STmin 的兼容性。

### 陷阱 2：Block Size 与流控不匹配

发送方按 BS=0 连续发，接收方却在等待 FC；或 BS 过大导致接收缓冲溢出。核对双方 BS 与缓冲深度，抓流控帧确认。

### 陷阱 3：序列号回绕错误

CF 的 SN 在 0–15 循环，15 后回到 0。实现中忘记取模会导致后续帧被丢弃，表现为长响应在固定长度处失败。

### 陷阱 4：padding 被当成有效数据

经典 CAN 帧常用 0xCC/0xAA 填充，接收方必须按 FF_DL 截断；把 padding 拼进数据会导致长度和 CRC 错误。

### 陷阱 5：CAN FD 仍按 7 字节规则

CAN FD 单帧可以更长，首帧长度编码也不同。确认 CanTp 支持 FD 并配置正确的最大长度，不能只改控制器波特率。

:::tip 抓一次完整多帧交互
用分析仪同时看 PCI、SN、FC、BS、STmin 与时间间隔。只看到“最后一帧失败”不能定位问题，传输是一个协商过程。
:::

## 自检清单

:::qa 单帧、首帧、连续帧、流控帧的 PCI 如何区分？
PCI 高 4 位：0x0 单帧、0x1 首帧、0x2 连续帧、0x3 流控帧。接收方先看高 4 位，再按类型解析长度、序列号或流控参数。
:::

:::qa STmin 与 Block Size 分别控制什么？
STmin 控制连续帧之间的最小时间间隔；Block Size 控制发送方在等待下一次流控前可连续发送的帧数。两者共同决定吞吐与接收缓冲压力。
:::

:::qa 连续帧序列号为什么要循环？
SN 只有 4 位，范围 0–15；超过 15 后回到 0。接收方按循环序列检查连续性，错误序列会导致重组失败。
:::

:::qa CAN FD 对 ISO 15765-2 有什么影响？
CAN FD 单帧可承载更多数据，首帧长度编码也支持更大值，减少分段数量；但仍需遵循 ISO 15765-2:2016 的扩展规则与流控/定时器。
:::

:::qa 扩展寻址与普通寻址的差异是什么？
扩展寻址在数据场增加目标地址字节，CAN ID 不再唯一标识连接；普通寻址直接由 CAN ID 标识。双方寻址方式必须一致，否则 PCI 解析错位。
:::
