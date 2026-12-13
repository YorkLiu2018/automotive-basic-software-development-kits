---
code: P04 · M20
platform: AUTOSAR CP R25-11 · CAN / CAN FD
time: 70–90 min
prereq: 完成 Part 2，了解 ECU 休眠、唤醒与整车暗电流
---

车载网络管理（NM）解决一个看似简单、实际很难的问题：**整车什么时候可以一起睡，谁有资格把网络叫醒，醒来后如何避免所有节点同时打满总线**。NM 设计不好，轻则暗电流超标、蓄电池亏电，重则关键节点被无关报文反复唤醒。

## 本模块解决什么问题

- **整车无法休眠**：某个节点一直请求网络，暗电流超标。
- **误唤醒 / 唤醒风暴**：总线上的噪声或周期报文让所有 ECU 反复启动。
- **休眠过早**：节点在诊断/刷写/关键任务未完成时进入睡眠，功能中断。
- **唤醒后通信不同步**：节点各自启动，总线负载瞬间升高或状态不一致。
- **直接 / 间接 NM 混用**：网络行为不可预测，故障定位困难。

## 原理与机制

### 网络管理的目标

NM 的核心是协调网络内节点的“保持 awake / 允许 sleep”状态，通常通过 NM 报文或应用报文活动判断网络需求。目标包括：

- 所有需要通信的节点保持唤醒；
- 没有需求时，全网在确定时间内进入低功耗；
- 唤醒时有序、可过滤，避免误唤醒；
- 诊断/刷写等特殊场景可以强制保持网络。

### 直接 NM 与间接 NM

| 方式 | 机制 | 优点 | 缺点 |
|---|---|---|---|
| 直接 NM | 节点发送专用 NM 报文，显式请求/释放网络 | 行为明确、易诊断 | 需要 NM 报文与状态机 |
| 间接 NM | 通过应用报文活动判断网络需求 | 不增加 NM 报文 | 依赖应用通信模式，边界模糊 |
| AUTOSAR Nm | 直接 NM 的标准化实现 | 状态机、定时器、PN 支持 | 配置复杂 |

```mermaid title="图 20-1 通用网络管理状态（概念）"
stateDiagram-v2
  [*] --> BusSleep
  BusSleep --> Wakeup: 本地 / 总线唤醒
  Wakeup --> NetworkMode: 验证通过
  NetworkMode --> PrepareBusSleep: 所有节点释放网络
  PrepareBusSleep --> BusSleep: 等待总线安静
  NetworkMode --> NetworkMode: 周期 NM / 应用通信
```

### 唤醒路径

- **本地唤醒**：车门、KL15、传感器等本地事件。
- **总线唤醒**：CAN 总线活动被收发器检测到。
- **唤醒验证**：EcuM 检查唤醒源是否合法，避免噪声误唤醒。
- **网络请求**：应用/诊断通过 ComM / Nm 请求网络，节点进入 Network Mode。

唤醒后不要立刻全速发送，应给总线与节点状态机留出稳定时间；诊断/刷写场景可能需要额外的保持请求。

### 释放与休眠

每个网络请求者必须成对释放。所有请求释放后，NM 进入 Prepare Bus Sleep，等待总线安静时间，再进入 Bus Sleep。若仍有节点发送报文，网络会重新保持唤醒。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 关键 API / 配置 |
|---|---|---|
| **ComM** | 通信模式管理 | `ComM_RequestComMode`、`ComM_ReleaseComMode` |
| **Nm** | 网络管理接口 | `Nm_NetworkRequest`、`Nm_NetworkRelease`、`Nm_PassiveStartUp` |
| **NmIf** | NM 通道抽象 | 多总线映射 |
| **CanNm** | CAN NM 状态机与报文 | 定时器、PN、节点 ID |
| **EcuM** | 唤醒验证与休眠 | 唤醒源、休眠目标 |
| **BswM** | 模式规则 | 网络请求与通信启停 |

直接 NM 的网络请求通常由 ComM 统一管理；应用不应直接操作 CanNm 报文。诊断/刷写通过 Dcm / BswM 申请保持网络，退出时释放。

:::note 暗电流是系统指标
NM 休眠后的暗电流由 ECU 静态电流、收发器待机电流与唤醒电路共同决定。软件能保证“进入 Sleep”，但硬件是否真正低功耗，需要整车级测量。
:::

## 工程实现与代码/配置示例

下面的例子通过 Nm 接口申请/释放网络。请求与释放必须成对，建议封装成带计数的资源管理。

```c title="NetworkRequest.c · 网络请求与释放"
#include "Nm.h"
#include "ComM.h"

static uint8 g_networkUsers = 0U;

Std_ReturnType Network_Request(void)
{
    if (g_networkUsers == 0U) {
        if (Nm_NetworkRequest(NmConf_Network_Can) != E_OK) {
            return E_NOT_OK;
        }
    }

    g_networkUsers++;
    return E_OK;
}

void Network_Release(void)
{
    if (g_networkUsers == 0U) {
        return;   /* 防止下溢 */
    }

    g_networkUsers--;

    if (g_networkUsers == 0U) {
        (void)Nm_NetworkRelease(NmConf_Network_Can);
    }
}
```

诊断/刷写场景的保持请求：

```c title="NetworkRequest.c · 诊断保持"
void Diagnosis_Enter(void)
{
    (void)Network_Request();
    (void)ComM_RequestComMode(ComMConf_User_Diagnosis,
                              COMM_FULL_COMMUNICATION);
}

void Diagnosis_Exit(void)
{
    (void)ComM_ReleaseComMode(ComMConf_User_Diagnosis);
    Network_Release();
}
```

## 常见工程陷阱与调试技巧

### 陷阱 1：请求后忘记释放

诊断、标定、故障处理等临时功能申请网络后未在退出路径释放，整车无法休眠。用计数封装 + 状态机退出统一释放，并监控未释放计数。

### 陷阱 2：误唤醒与唤醒风暴

总线噪声、收发器阈值、周期报文都可能触发唤醒。检查唤醒源、唤醒验证与收发器配置；对非关键节点使用选择性唤醒/PN。

### 陷阱 3：休眠过早

关键任务未完成、NvM 未写完就进入 Sleep。用 RUN 请求与网络请求共同约束休眠，BswM 规则要覆盖所有依赖。

### 陷阱 4：直接与间接 NM 混用

同一网络混用两种 NM 机制，休眠条件与唤醒行为不一致。统一网络管理方案，或在网关处明确转换规则。

### 陷阱 5：唤醒后立即满负载发送

所有节点同时启动、同时发周期报文，总线负载瞬间升高。加入启动抖动/错峰发送，给诊断与安全关键报文留出带宽。

:::tip 用电流与总线一起看休眠
只测总线安静不代表 ECU 进入低功耗；只测电流不看到唤醒源也无法定位。同步记录总线活动、唤醒引脚与静态电流，才能定位“谁在保持网络”。
:::

## 自检清单

:::qa 网络管理的核心目标是什么？
协调网络内节点保持唤醒或允许休眠，在没有通信需求时让全网在确定时间内进入低功耗，同时保证唤醒有序、可过滤、可诊断。
:::

:::qa 直接 NM 与间接 NM 的主要差异是什么？
直接 NM 通过专用 NM 报文显式请求/释放网络，行为明确；间接 NM 通过应用报文活动判断需求，不增加 NM 报文，但边界模糊、诊断困难。
:::

:::qa 为什么网络请求必须成对释放？
NM 通过请求计数/状态判断是否还有节点需要网络。申请后不释放会让网络永远保持唤醒，导致暗电流超标；释放多次则可能导致提前休眠。
:::

:::qa 唤醒验证的作用是什么？
过滤噪声或非法唤醒源，避免 ECU 被无关总线活动反复唤醒。验证失败时回到 Sleep，降低暗电流与误启动。
:::

:::qa 为什么唤醒后要错峰发送？
所有节点同时启动会瞬间抬高总线负载，影响安全关键报文与诊断。通过启动抖动、周期错峰与优先级设计平滑负载。
:::
