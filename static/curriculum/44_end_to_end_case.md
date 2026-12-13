---
code: P10 · M44
platform: 电机控制器 ECU · AUTOSAR CP R25-11
time: 120–150 min
prereq: 完成 Part 1–Part 9
---

把前面所有零件装成一台能跑的车：一个电机控制器 ECU，从 MCU 启动、CAN 指令、UDS 诊断、FOC 控制到 OTA 升级。端到端案例的价值不是再讲一遍知识点，而是让你看到**时序、分层、安全与诊断如何在同一个 ECU 里互相约束**。

## 本模块解决什么问题

- **模块各自正确、系统不工作**：初始化顺序、任务优先级、共享数据与诊断/控制冲突。
- **控制与诊断互相干扰**：刷写/诊断时电机仍在闭环，或诊断响应被控制任务饿死。
- **安全状态缺失**：过流/过温/位置故障时没有统一降级路径。
- **OTA 与运行时冲突**：升级请求、复位、NvM 写入与电流环抢占资源。
- **端到端时序不可验证**：没有从传感器到执行器的延迟预算与测量点。

## 原理与机制

### 系统架构

```mermaid title="图 44-1 电机控制器 ECU 的全栈数据流"
flowchart TB
  MCU["MCU / MCAL<br/>Mcu / Port / Adc / Pwm / Can / Spi"] --> BSW["BSW<br/>CanIf / PduR / Com / Dcm / Dem / NvM / Os"]
  BSW --> RTE["RTE"]
  RTE --> APP["应用 SWC<br/>电机控制 / 安全监控 / 诊断"]
  APP --> FOC["FOC<br/>Clarke / Park / SVPWM"]
  FOC --> PWM["PWM / 预驱"]
  PWM --> MOTOR["电机"]
  MOTOR --> SENS["电流 / 位置 / 温度"]
  SENS --> ADC["ADC / 编码器"]
  ADC --> FOC
  CAN["CAN 指令 / 诊断"] --> BSW
  BSW --> CAN
```

### 一个控制周期的时序

```mermaid title="图 44-2 10 kHz 控制周期与诊断/通信的共存"
sequenceDiagram
  participant P as PWM
  participant A as ADC
  participant C as 控制任务
  participant COM as Com / CanIf
  participant D as Dcm / Dem
  P->>A: 谷点触发采样
  A->>C: 电流 / 母线 / 位置
  C->>C: 安全监控 → FOC → SVPWM
  C->>P: 更新占空比
  COM->>C: CAN 指令（低优先级）
  D->>C: 诊断请求（事件/任务）
  Note over C: 控制环优先，诊断不得阻塞
```

关键约束：

- 控制环周期固定，最坏执行时间必须小于周期；
- ADC 触发与 PWM 同步，采样窗口足够；
- 诊断/通信任务优先级低于控制，长操作分片；
- 刷写/复位前必须进入安全状态并停止 PWM；
- 共享数据用 RTE/临界区/双缓冲保护。

### 端到端数据流

1. **启动**：Mcu/Port → 驱动 → EcuM/BswM → OS → 控制任务 → 安全自检。
2. **控制**：CAN 指令 → Com → RTE → 扭矩/转速指令 → FOC → PWM → 电机。
3. **反馈**：电流/位置/温度 → ADC/编码器 → FOC/安全监控 → Dem/FiM。
4. **诊断**：诊断仪 → CanTp → Dcm → Dem/NvM → 响应。
5. **升级**：OTA → UDS 34–37 → Bootloader → A/B 分区 → 复位 → 自检 → Success。

## AUTOSAR / 标准中的对应模块与配置要点

| 层 | 模块 | 在本案例中的职责 |
|---|---|---|
| MCAL | Mcu / Port / Adc / Pwm / Can / Spi | 时钟、引脚、采样、驱动、总线 |
| ECU 抽象 | CanIf / IoHwAb | 报文与板级信号抽象 |
| 服务 | Com / PduR / Dcm / Dem / NvM / Os / EcuM / BswM | 通信、诊断、存储、调度、模式 |
| 应用 | 电机控制 SWC / 安全监控 / 诊断处理 | FOC、降级、诊断逻辑 |
| 安全/安全 | WdgM / E2E / SecOC / HSM | 监督、通信保护、密钥与启动 |

集成时要把 **Runnable → Task → 周期/优先级**、**PDU → 信号 → 应用变量**、**DTC → FiM → 安全状态** 三条映射画出来；任何一条断裂，系统就会出现“局部正确、整体失效”。

:::warning 诊断与控制的优先级冲突
刷写/诊断是低优先级长事务，但安全关键控制不能因此被饿死；反过来，控制任务也不能无限占用 CPU 导致诊断超时。用固定周期、预算与分片设计共存。
:::

## 工程实现与代码/配置示例

下面的例子展示一个简化的 10 ms 控制任务：读取指令、执行安全监控、运行 FOC、更新 PWM，并在故障时进入安全状态。

```c title="MotorEcu.c · 控制任务主流程"
#include "Rte_MotorControl.h"
#include "Dem.h"
#include "FiM.h"

extern void MotorControl_EnterSafeState(void);
extern void MotorControl_RunFoc(uint16 torqueCmd, uint16 currentA, uint16 currentB, uint16 angleRaw);
extern void MotorControl_UpdatePwm(void);

void MotorControl_10ms(void)
{
    uint16 torqueCmd = 0U;
    uint16 currentA = 0U;
    uint16 currentB = 0U;
    uint16 angleRaw = 0U;
    boolean safe = TRUE;

    (void)Rte_Read_Pp_TorqueCommand_torqueCmd(&torqueCmd);
    (void)Rte_Read_Pp_PhaseCurrentA(&currentA);
    (void)Rte_Read_Pp_PhaseCurrentB(&currentB);
    (void)Rte_Read_Pp_RotorAngle(&angleRaw);

    (void)FiM_GetFunctionPermission(DemConf_FiM_Function_MotorDrive, &safe);
    if (!safe) {
        MotorControl_EnterSafeState();
        return;
    }

    MotorControl_RunFoc(torqueCmd, currentA, currentB, angleRaw);
    MotorControl_UpdatePwm();
}
```

OTA/诊断请求到来时，BswM 应先把电机切到安全状态，再允许刷写；刷写完成后复位并重新自检。

## 常见工程陷阱与调试技巧

### 陷阱 1：初始化顺序不满足依赖

时钟/Port/驱动/OS 顺序错误，控制任务启动时外设未就绪。用启动打点与依赖图验证，不依赖代码评审记忆。

### 陷阱 2：控制环超时

诊断/通信/日志占用 CPU，10 kHz 控制任务错过周期。做最坏执行时间分析、优先级与预算控制，必要时用硬件触发/中断。

### 陷阱 3：共享数据竞争

RTE 隐式/显式访问混用，或 CAN 指令与 FOC 共享变量无保护。明确数据所有权与一致性策略，用双缓冲/临界区。

### 陷阱 4：安全状态与诊断/OTA 冲突

刷写时电机仍使能，或安全状态切换与诊断复位竞争。定义统一状态机：正常 → 降级 → 安全 → 刷写 → 复位 → 自检。

### 陷阱 5：端到端延迟未测量

从传感器采样到 PWM 更新有多个环节，延迟影响控制相位与安全响应。埋时间戳/GPIO 打点，测量最坏延迟并优化。

:::tip 用一条“故障—诊断—降级—恢复”链验证系统
注入过流/位置故障，观察 Dem、FiM、安全状态、CAN 报文与诊断响应是否一致。端到端案例的验收标准是链路闭环，不是单个模块通过。
:::

## 自检清单

:::qa 电机控制器 ECU 的控制周期为什么必须固定？
FOC 依赖固定采样/更新时序；周期抖动会改变电流环相位与采样窗口，导致转矩脉动、噪声甚至失稳。控制任务优先级与最坏执行时间必须受控。
:::

:::qa 诊断/OTA 与电机控制如何共存？
诊断/OTA 为低优先级长事务，控制环优先；刷写前进入安全状态、停止 PWM，刷写后复位自检。通过 BswM/状态机协调，避免资源竞争。
:::

:::qa 端到端数据流中哪些映射最容易断裂？
Runnable→Task、PDU→信号→应用变量、DTC→FiM→安全状态。任何一条映射错位都会导致“模块正常、系统异常”。
:::

:::qa 为什么 OTA 前要先进入安全状态？
刷写/复位会中断控制，若电机仍使能可能产生危险动作。先降级/停机，确认执行器安全，再允许刷写与复位。
:::

:::qa 如何验证端到端时序？
从传感器采样、控制计算、PWM 更新到总线发送埋时间戳/GPIO 打点，测量最坏延迟与抖动，并与控制周期/安全 FTTI 对比。
:::
