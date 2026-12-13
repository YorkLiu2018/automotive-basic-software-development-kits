---
code: P03 · M17
platform: AUTOSAR CP R25-11 · AURIX TC3xx / S32K3
time: 80–100 min
prereq: 完成 M16，了解任务调度、复位与安全监控
---

看门狗不是“定时喂狗就安全”。硬件看门狗只能证明“某个任务还在跑”，WdgM 通过监督实体、检查点和期限检查证明“关键任务按正确顺序、在规定时间内运行”。两者配合，才能把程序跑飞、任务阻塞和逻辑跳转异常变成可检测的复位或降级。

## 本模块解决什么问题

- **喂狗位置错误**：在低优先级空闲任务里喂狗，高优先级控制任务卡死仍不复位。
- **窗口看门狗配置不当**：喂得太早或太晚都触发复位，调试时反复重启。
- **检查点流于形式**：只在初始化打一次检查点，运行期逻辑异常检测不到。
- **复位原因未记录**：偶发复位无法区分看门狗、软件、电源与外部复位。
- **复位循环**：故障未排除就反复复位，整车功能反复抖动。

## 原理与机制

### 两级监督：硬件看门狗 + WdgM

```mermaid title="图 17-1 看门狗监督链路"
flowchart TB
  TASK["关键任务 / 中断"] --> CP["WdgM 检查点"]
  CP --> WM["WdgM 监督实体<br/>Alive / Deadline / Logical"]
  WM -->|周期触发| WDG["硬件看门狗<br/>Wdg"]
  WDG -->|超时 / 窗口错误| RESET["复位"]
  WM -->|监督失败| DEM["Dem 事件 / 降级"]
```

- **硬件看门狗**：窗口模式或超时模式，未在允许窗口内触发就复位。
- **WdgM**：把任务分成监督实体（SE），通过检查点（Checkpoint）验证执行顺序与时间；只有所有 SE 满足条件，WdgM 才触发硬件看门狗。

### 三种监督方式

| 方式 | 检测什么 | 典型配置 |
|---|---|---|
| Alive Supervision | 检查点在周期内是否被调用足够次数 | 最小/最大次数、周期 |
| Deadline Supervision | 两个检查点之间的时间是否超限 | 最小/最大时间 |
| Logical Supervision | 检查点调用顺序是否正确 | 允许的转移图 |

监督实体要覆盖“关键功能链”，而不是所有任务。例如电机控制：采样 → 控制计算 → PWM 更新 → 安全检查，每个环节一个检查点；顺序错乱或超时都能被检测。

```mermaid title="图 17-2 窗口看门狗的时间窗口"
flowchart LR
  A["窗口开始"] --> B["允许喂狗窗口"]
  B --> C["窗口结束"]
  C --> D["超时复位"]
  A -.->|喂太早| E["窗口错误复位"]
  C -.->|未喂| F["超时复位"]
```

### 复位原因与复位循环

启动早期读取复位原因（上电、看门狗、软件、外部、时钟失效等），记录到 NvM 或故障快照。若同一原因连续出现，应进入受限模式或请求诊断，而不是无限复位。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置 / API |
|---|---|---|
| **WdgM** | 监督实体、检查点、监督模式 | `WdgM_CheckpointReached`、`WdgM_MainFunction` |
| **Wdg** | 硬件看门狗触发与模式 | `Wdg_SetTriggerCondition`、`Wdg_SetMode` |
| **Mcu** | 复位原因、复位执行 | `Mcu_GetResetReason`、`Mcu_PerformReset` |
| **Dem / NvM** | 复位事件与快照 | 复位原因计数、故障记录 |
| **OS** | 任务与时间基 | 监督周期、任务优先级 |

WdgM 的监督周期必须与任务调度匹配；如果 `WdgM_MainFunction` 本身被高优先级任务长期阻塞，监督会误判或失效。窗口看门狗的窗口参数要覆盖任务抖动与最坏执行时间。

:::warning 调试冻结不是量产方案
调试器暂停 CPU 时，硬件看门狗可能仍在计数并复位。调试阶段可临时冻结看门狗，但必须通过独立构建开关控制，并在发布检查中确认已关闭。
:::

## 工程实现与代码/配置示例

下面的例子在关键任务中打检查点，由 WdgM 主函数执行监督并触发硬件看门狗。

```c title="SafetySupervision.c · WdgM 检查点"
#include "WdgM.h"
#include "Wdg.h"

void MotorControl_10ms(void)
{
    MotorControl_SampleCurrents();
    WdgM_CheckpointReached(WdgMConf_SE_MotorControl,
                           WdgMConf_CP_SampleDone);

    MotorControl_CalculateFoc();
    WdgM_CheckpointReached(WdgMConf_SE_MotorControl,
                           WdgMConf_CP_FocDone);

    MotorControl_UpdatePwm();
    WdgM_CheckpointReached(WdgMConf_SE_MotorControl,
                           WdgMConf_CP_PwmDone);
}

void SafetySupervision_Init(void)
{
    WdgM_Init(&WdgM_Config);
    Wdg_SetMode(WdgConf_Mode_Fast);
}

void SafetySupervision_MainFunction(void)
{
    /* 周期调用：检查所有监督实体，决定是否触发硬件看门狗 */
    WdgM_MainFunction();
}
```

复位原因处理示例：

```c title="ResetReason.c · 启动早期记录复位原因"
#include "Mcu.h"
#include "NvM.h"

void ResetReason_Capture(void)
{
    Mcu_ResetType reason = Mcu_GetResetReason();

    if (reason == MCU_WATCHDOG_RESET) {
        ResetCounter_Increment(ResetCounter_Watchdog);
    } else if (reason == MCU_SW_RESET) {
        ResetCounter_Increment(ResetCounter_Software);
    } else {
        ResetCounter_Increment(ResetCounter_PowerOn);
    }
}
```

## 常见工程陷阱与调试技巧

### 陷阱 1：在空闲任务里喂狗

空闲任务能运行不代表关键任务正常。把检查点放在关键功能链上，由 WdgM 统一触发硬件看门狗；禁止应用直接喂硬件看门狗。

### 陷阱 2：窗口参数过紧

任务抖动或高负载时，喂狗落在窗口外触发复位。按最坏执行时间与调度抖动设置窗口，并在 HIL 上做负载与故障注入验证。

### 陷阱 3：WdgM_MainFunction 被饿死

高优先级中断/任务长期占用 CPU，WdgM 主函数无法运行，硬件看门狗复位。用 OS 时序监控或 CPU 负载分析确认主函数的最坏调用间隔。

### 陷阱 4：复位原因被覆盖

启动代码清除了复位寄存器，后续无法区分看门狗与软件复位。启动最早期读取并保存，写入 NvM 计数器或故障快照。

### 陷阱 5：复位循环

故障未排除就反复复位，整车功能反复抖动。检测连续复位次数，超过阈值进入受限模式、记录 DTC，并限制复位尝试。

:::tip 用检查点暴露“逻辑错序”
Logical Supervision 能发现“先更新 PWM 再采样电流”这类顺序错误。把关键控制链画成检查点转移图，比只在末尾喂狗更有诊断价值。
:::

## 自检清单

:::qa WdgM 与硬件看门狗的关系是什么？
WdgM 负责监督实体、检查点、Alive / Deadline / Logical 监督；只有所有监督条件满足时，WdgM 才触发硬件看门狗。硬件看门狗是最后一道超时保护。
:::

:::qa 为什么不能在空闲任务里喂狗？
空闲任务运行只说明 CPU 有空闲，不代表关键控制任务正常。若在空闲任务喂狗，关键任务卡死时看门狗仍被刷新，系统不会复位。
:::

:::qa 窗口看门狗的“窗口”指什么？
允许喂狗的时间区间。喂得太早或太晚都会触发复位；窗口参数要覆盖任务抖动与最坏执行时间，避免误复位。
:::

:::qa 复位原因为什么要在启动早期读取？
复位状态寄存器可能被后续初始化清除；早期读取才能区分上电、看门狗、软件、外部复位，为偶发复位提供现场证据。
:::

:::qa 如何避免复位循环？
记录连续复位次数与原因，超过阈值进入受限/安全模式并记录 DTC；限制自动复位尝试，先诊断根因再恢复。
:::
