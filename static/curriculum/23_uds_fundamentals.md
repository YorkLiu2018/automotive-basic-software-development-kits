---
code: P05 · M23
platform: ISO 14229-1 · AUTOSAR CP R25-11
time: 90–110 min
prereq: 完成 M14 / M24 前置可先读本模块，了解 CAN 诊断报文
---

UDS（Unified Diagnostic Services，ISO 14229）是 ECU 诊断的统一语言：读故障、读数据、刷写、例程控制、安全访问都通过一套服务与负响应码完成。它的难点不在服务数量，而在**会话、安全等级、寻址方式与时间参数**的组合约束。理解这些约束，才能解释“为什么诊断仪发了请求却没有正响应”。

## 本模块解决什么问题

- **请求无响应**：物理/功能寻址、会话、安全等级或 P2 超时配置不匹配。
- **服务被拒绝**：NRC 0x22 / 0x33 / 0x7F 等负响应没有正确解读。
- **读 DIDs 数据错位**：DID 长度、字节序或会话权限错误。
- **刷写流程卡住**：34/36/37 服务顺序、安全访问或电压条件不满足。
- **诊断仪与 ECU 时间参数不一致**：P2 / P2* 与 TesterPresent 周期不匹配。

## 原理与机制

### 服务分类

UDS 服务按功能可分为：

| 类别 | 典型服务 | 用途 |
|---|---|---|
| 会话 / 复位 | 0x10、0x11、0x3E | 会话控制、ECU 复位、保持连接 |
| 故障诊断 | 0x14、0x19、0x85 | 清除/读取 DTC、控制 DTC 设置 |
| 数据访问 | 0x22、0x2E、0x2F | 读/写 DID、输入输出控制 |
| 安全访问 | 0x27 | 种子-密钥解锁 |
| 例程控制 | 0x31 | 自检、标定、执行器测试 |
| 传输 / 刷写 | 0x34、0x35、0x36、0x37 | 下载、上传、数据传输、退出 |
| 通信控制 | 0x28 | 禁止/恢复收发 |

具体服务子功能、DID 与例程 ID 由项目诊断规范定义，不能只按标准猜。

### 会话、安全与时间

- **默认会话**：基本诊断，权限最低。
- **扩展会话**：允许写 DID、例程、部分刷写前置操作。
- **编程会话**：刷写相关服务。
- **安全访问**：0x27 先请求种子，再发送密钥；不同安全等级对应不同权限。

```mermaid title="图 23-1 UDS 会话与安全访问（概念）"
stateDiagram-v2
  state "默认会话" as S_DEFAULT
  state "扩展会话" as S_EXTENDED
  state "编程会话" as S_PROGRAMMING
  state "已解锁" as S_UNLOCKED
  [*] --> S_DEFAULT
  S_DEFAULT --> S_EXTENDED: 10 03
  S_DEFAULT --> S_PROGRAMMING: 10 02
  S_EXTENDED --> S_DEFAULT: 10 01 或 S3 超时
  S_PROGRAMMING --> S_DEFAULT: 复位或 S3 超时
  S_EXTENDED --> S_UNLOCKED: 27 种子密钥
  S_UNLOCKED --> S_EXTENDED: 权限保持
```

**P2** 是 ECU 收到请求到开始响应的最长时间；**P2\*** 是发送 0x78（responsePending）后允许的延长时间。典型值分别为 50 ms 与 5000 ms 量级，但必须按项目规范配置 [待核实]。诊断仪在 P2 内没收到响应会重试或报超时。

### 负响应码 NRC

负响应格式为 `7F <SID> <NRC>`。常见 NRC：

| NRC | 含义 | 常见原因 |
|---|---|---|
| 0x10 | generalReject | 一般拒绝 |
| 0x11 | serviceNotSupported | 服务未实现 |
| 0x12 | subFunctionNotSupported | 子功能/参数不支持 |
| 0x13 | incorrectMessageLength | 长度错误 |
| 0x22 | conditionsNotCorrect | 条件不满足（电压、会话、车速等） |
| 0x31 | requestOutOfRange | DID/例程/参数越界 |
| 0x33 | securityAccessDenied | 未解锁 |
| 0x35 | invalidKey | 密钥错误 |
| 0x36 | exceedNumberOfAttempts | 尝试次数超限 |
| 0x37 | requiredTimeDelayNotExpired | 延迟未到 |
| 0x78 | responsePending | 处理中，稍后响应 |

看到 NRC 先查“会话/安全/条件/长度”，再怀疑服务实现。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置要点 |
|---|---|---|
| **Dcm** | 服务解析、会话、安全、响应 | 服务表、DID、例程、会话权限 |
| **Dem** | DTC 与事件 | 0x14 / 0x19 数据源 |
| **CanTp** | 多帧传输 | 长度、流控、超时 |
| **PduR / CanIf** | 诊断报文路由 | 物理/功能寻址 |
| **NvM** | 故障与配置持久化 | 刷写参数、DTC |
| **BswM / EcuM** | 刷写模式与复位 | 编程会话、复位原因 |

Dcm 的服务表决定“哪个服务在哪个会话/安全等级可用”。安全访问的种子-密钥算法通常由 HSM 或供应商安全库实现，不要自己发明弱算法。

:::note UDS 与 OBD 的边界
UDS 面向维修与工程诊断，服务集覆盖 0x10–0x3E 等；OBD 面向排放法规，使用 0x01–0x0A 模式与 PID。两者可以在同一 CAN 总线上共存，但寻址、DTC 格式与法规要求不同，后续 M26 展开。
:::

## 工程实现与代码/配置示例

下面的例子是应用侧 DID 读取处理函数的骨架。Dcm 通过配置的 callout / RTE 端口调用它；返回值与长度必须严格匹配 DID 定义。

```c title="DidHandler.c · 读取 DID"
#include "Std_Types.h"

Std_ReturnType App_ReadDid(uint16 did, uint8 *data, uint16 *length)
{
    if ((data == NULL_PTR) || (length == NULL_PTR)) {
        return E_NOT_OK;
    }

    switch (did) {
    case 0xF190:   /* VIN 示例 */
        if (*length < 17U) {
            return E_NOT_OK;
        }
        (void)App_GetVin(&data[0]);
        *length = 17U;
        return E_OK;

    case 0xF187:   /* 零件号示例 */
        if (*length < 10U) {
            return E_NOT_OK;
        }
        (void)App_GetPartNumber(&data[0]);
        *length = 10U;
        return E_OK;

    default:
        return E_NOT_OK;   /* 由 Dcm 转换为 NRC 0x31 */
    }
}
```

Dcm 配置片段通常包含 DID、长度、读/写权限、会话与安全等级；具体容器名以工具为准 [待核实]。

## 常见工程陷阱与调试技巧

### 陷阱 1：会话与安全顺序错误

在默认会话直接写 DID 或读受保护数据，必然返回 0x33/0x22。按诊断规范先进入扩展会话、解锁安全等级，再执行操作；同时注意 S3 超时后会话回默认。

### 陷阱 2：P2 / P2* 与处理时间不匹配

ECU 处理超过 P2 却未发送 0x78，诊断仪会超时。长操作要正确使用 responsePending，并确保 TesterPresent 保持会话；不要靠延长诊断仪超时掩盖。

### 陷阱 3：DID 长度与字节序

DID 数据长度、字节序、编码（ASCII/BCD）与规范不一致，诊断仪解析错误。用 ODX/CDD 与 ECU 实现逐字节对照，写单元测试覆盖边界长度。

### 陷阱 4：功能寻址与物理寻址混用

功能寻址广播请求，多个 ECU 可能同时响应；刷写/安全访问必须使用物理寻址。CanTp / CanIf 的地址配置要匹配诊断仪。

### 陷阱 5：TesterPresent 与 S3 超时

诊断仪停止发送 0x3E 超过 S3，ECU 回默认会话，后续服务被拒。确认 S3 时间与 TesterPresent 周期，长操作期间保持会话。

:::tip 先看 NRC，再看数据
负响应码比日志更能说明问题。把 NRC 与当前会话、安全等级、条件检查一起记录，能快速排除“权限/条件”类问题。
:::

## 自检清单

:::qa UDS 的默认、扩展、编程会话有什么权限差异？
默认会话权限最低，用于基本读取；扩展会话允许更多写/例程操作；编程会话用于刷写相关服务。具体服务权限由 Dcm 服务表配置。
:::

:::qa P2 与 P2* 分别表示什么？
P2 是 ECU 收到请求到开始响应的最长时间；P2* 是发送 0x78 responsePending 后允许的延长响应时间。超时会导致诊断仪重试或报错。
:::

:::qa 负响应 7F 33 通常意味着什么？
securityAccessDenied，表示当前安全等级不足。需要先执行 0x27 种子-密钥解锁，并确认会话与权限配置。
:::

:::qa 为什么刷写相关服务必须使用物理寻址？
功能寻址会广播给多个 ECU，多个节点同时响应/进入编程会话会造成总线冲突与状态混乱。刷写、复位、安全访问应针对单一 ECU 物理寻址。
:::

:::qa 如何避免 TesterPresent 超时导致会话丢失？
按 S3 时间配置合理的 0x3E 周期，长操作期间保持发送；在 ECU 侧正确配置 S3 超时与默认会话回退，避免诊断仪与 ECU 时间参数不一致。
:::
