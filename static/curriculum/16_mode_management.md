---
code: P03 · M16
platform: AUTOSAR CP R25-11
time: 85–105 min
prereq: 完成 M12 / M15，了解启动流程与模式概念
---

EcuM 管“ECU 什么时候启动、运行、休眠、复位”，BswM 管“在某个模式下哪些通信、诊断、存储功能该开该关”。两者一个像电源与启动编排器，一个像模式仲裁器；把它们混成一个状态机，是集成阶段最常见的架构错误之一。

## 本模块解决什么问题

- **启动顺序错误**：NvM 未读完、通信未就绪，应用已经开始收发。
- **关机流程不完整**：NvM 未写完、总线未安静就掉电，数据损坏。
- **RUN 请求泄漏**：某个模块申请 RUN 后未释放，ECU 无法休眠。
- **唤醒后状态不对**：唤醒源未验证，或 BswM 没有恢复通信/诊断。
- **BswM 规则循环**：模式请求互相触发，导致状态抖动或栈溢出。

## 原理与机制

### EcuM 的状态与启动阶段

EcuM 负责 ECU 的底层状态管理，典型状态包括 STARTUP、RUN、POST_RUN、SHUTDOWN、SLEEP、WAKEUP。启动通常分两阶段：

- **STARTUP_ONE**：初始化基础驱动（Mcu、Wdg、Port 等），此时 OS 尚未启动。
- **STARTUP_TWO**：初始化其余 BSW，启动 OS，进入 RUN。

```mermaid title="图 16-1 EcuM 主要状态与转换"
stateDiagram-v2
  [*] --> STARTUP
  STARTUP --> RUN: 初始化完成 / StartOS
  RUN --> POST_RUN: 收到关机请求
  POST_RUN --> SHUTDOWN: 应用与 BSW 收尾
  SHUTDOWN --> SLEEP: 进入低功耗
  SHUTDOWN --> [*]: 复位 / 断电
  SLEEP --> WAKEUP: 唤醒事件
  WAKEUP --> STARTUP: 验证通过
  WAKEUP --> SLEEP: 验证失败
```

RUN 请求协议用于协调“还有模块需要保持运行”。每个请求者持有 RUN 请求，释放后 EcuM 才能进入 POST_RUN / SHUTDOWN。请求与释放必须成对，否则 ECU 永远无法休眠。

### BswM：模式规则与仲裁

BswM 接收来自 EcuM、ComM、Dcm、NvM 等的模式请求，按配置规则执行动作：启动/停止通信、允许/禁止诊断、触发 NvM 写、切换 SWC 模式等。规则可以立即执行或排队执行。

```mermaid title="图 16-2 BswM 的请求-规则-动作模型"
flowchart LR
  REQ["模式请求<br/>EcuM / ComM / Dcm"] --> BSWM["BswM 规则仲裁"]
  BSWM --> ACT1["启动 / 停止通信"]
  BSWM --> ACT2["允许 / 禁止诊断"]
  BSWM --> ACT3["触发 NvM 写"]
  BSWM --> ACT4["切换 SWC 模式"]
```

设计规则时要明确：

- 请求的优先级与互斥关系；
- 规则执行是否可重入；
- 动作是否依赖尚未初始化的模块；
- 模式切换失败时的回退路径。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置关注 |
|---|---|---|
| **EcuM** | 启动、关机、休眠、唤醒、RUN 请求 | 启动阶段、驱动初始化列表、关机目标 |
| **BswM** | 模式仲裁与动作执行 | 规则、模式请求端口、动作列表 |
| **ComM** | 通信模式管理 | 通道状态、用户请求 |
| **NvM** | 关机写与启动读 | 读写顺序、完成回调 |
| **Dcm** | 诊断会话与模式 | 会话切换、安全等级 |
| **CanSM / LinSM / EthSM** | 总线状态 | 启动/停止、唤醒 |

EcuM 与 BswM 的配置通常由系统与 ECU 提取共同决定。模式请求端口、规则名与动作名在不同 BSW 版本中略有差异 [待核实]。

:::warning 启动顺序是安全属性
安全相关输出必须在 Port 初始化时就处于安全电平，不能依赖应用在 RUN 模式“尽快关闭”。EcuM/BswM 的顺序设计要覆盖复位、唤醒、故障恢复所有路径。
:::

## 工程实现与代码/配置示例

下面的例子展示 RUN 请求的申请/释放，以及通过 BswM 请求模式。实际 API 名称与参数以所用 BSW 版本为准 [待核实]。

```c title="RunRequest.c · RUN 请求与模式请求"
#include "EcuM.h"
#include "BswM.h"

static boolean g_runRequested = FALSE;

Std_ReturnType App_RequestRun(void)
{
    if (g_runRequested) {
        return E_OK;   /* 防止重复申请 */
    }

    if (EcuM_RequestRUN(ECUM_SHUTDOWN_TARGET_RESET) != E_OK) {
        return E_NOT_OK;
    }

    g_runRequested = TRUE;
    return E_OK;
}

void App_ReleaseRun(void)
{
    if (g_runRequested) {
        (void)EcuM_ReleaseRUN(ECUM_SHUTDOWN_TARGET_RESET);
        g_runRequested = FALSE;
    }
}

void App_NotifyDiagnosisActive(boolean active)
{
    (void)BswM_RequestMode(BswMConf_ModeRequest_Diagnosis,
                           active ? BSWM_DIAG_ACTIVE : BSWM_DIAG_INACTIVE);
}
```

BswM 规则配置示意：

```text title="BswM 规则（结构示意）"
规则：DiagnosisActive
  条件：ModeRequest_Diagnosis == ACTIVE
  动作：允许 Dcm 通信 / 保持 RUN 请求 / 禁止休眠
规则：DiagnosisInactive
  条件：ModeRequest_Diagnosis == INACTIVE
  动作：释放诊断 RUN 请求 / 恢复正常通信
```

## 常见工程陷阱与调试技巧

### 陷阱 1：RUN 请求申请后忘记释放

诊断会话、刷写、标定等临时功能申请 RUN 后未在退出路径释放，ECU 无法休眠。用 RAII 式的申请/释放封装，或在状态机退出时统一释放并加计数监控。

### 陷阱 2：关机写与电源保持不匹配

POST_RUN 阶段触发 NvM 写，但电源保持时间不足，写到一半掉电。评估写时间、Fee 擦除时间与电源保持电路，必要时提前写或使用冗余。

### 陷阱 3：唤醒源未验证

任何总线活动都可能触发唤醒；未验证的唤醒会导致误唤醒与暗电流。EcuM 唤醒验证要检查唤醒源、模式与合法性，失败则回到 SLEEP。

### 陷阱 4：BswM 规则循环

规则 A 的动作触发规则 B，B 又触发 A，导致模式抖动。用有向依赖图检查规则，避免在同一轮仲裁中互相触发；必要时引入优先级或延迟。

### 陷阱 5：模式切换时通信未静默

进入 SHUTDOWN 前未停止发送，最后一帧可能在电源跌落时发出，造成总线错误。BswM 应先停止通信、等待 Tx 完成，再进入低功耗。

:::tip 用启动/关机时序图评审
把 EcuM 状态、BswM 动作、NvM 读写、通信启停画在同一时间轴上，标出每个动作的最坏耗时与依赖。比逐条看配置更容易发现顺序问题。
:::

## 自检清单

:::qa EcuM 与 BswM 的职责有什么不同？
EcuM 负责 ECU 的启动、关机、休眠、唤醒与 RUN 请求协议；BswM 负责根据模式请求执行规则与动作，协调通信、诊断、存储等功能。前者偏状态与电源，后者偏模式仲裁。
:::

:::qa RUN 请求协议的作用是什么？
协调多个模块“保持 ECU 运行”的需求。每个请求者申请并持有 RUN 请求，释放后 EcuM 才能进入关机/休眠；请求与释放必须成对，避免无法休眠或意外关机。
:::

:::qa 为什么唤醒后要验证唤醒源？
总线或引脚上的短暂活动可能误触发唤醒。验证唤醒源与合法性可以避免误唤醒、暗电流与不必要的启动，验证失败应返回 SLEEP。
:::

:::qa 关机前为什么要先停止通信？
电源跌落时发送帧会造成总线错误，影响其他节点。应先停止通信、等待 Tx 完成，再执行 NvM 写与断电，保证总线安静与数据一致。
:::

:::qa BswM 规则设计要注意什么？
明确请求优先级与互斥、规则是否可重入、动作依赖是否已初始化、失败回退路径；避免规则互相触发形成循环，导致模式抖动。
:::
