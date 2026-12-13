---
code: P03 · M12
platform: AUTOSAR CP R25-11 · AURIX TC3xx / S32K3
time: 90–110 min
prereq: 完成 Part 1 / Part 2，了解 ECU 软件集成流程
---

AUTOSAR CP 的价值不在“模块多”，而在依赖方向被约束：应用只依赖 RTE，服务层只通过标准接口调用下层，MCAL 把芯片差异关在最小边界内。理解分层、RTE 契约和配置方法论，才能在集成时判断“这段代码应该放在哪一层”，而不是把所有东西塞进一个任务里。

## 本模块解决什么问题

- **分层被打破**：应用直接调用 Dio / Adc，换芯片时全量重写。
- **RTE 与手写代码边界不清**：生成代码被手改，重新生成后丢失。
- **Runnable 到 Task 映射错误**：周期、优先级、重入性不匹配，出现抖动或数据竞争。
- **模式管理缺失**：ECU 在启动、运行、休眠之间切换时，SWC 仍按旧模式访问硬件。
- **配置变体混乱**：pre-compile / post-build 混用，产线与研发版本不一致。

## 原理与机制

### 分层：依赖只能向下

```mermaid title="图 12-1 AUTOSAR CP 分层架构"
flowchart TB
  SWC["应用 SWC"] --> RTE["RTE"]
  RTE --> SVC["服务层<br/>Com / Dcm / Dem / NvM / Os / EcuM"]
  SVC --> AB["ECU 抽象层<br/>IoHwAb / ComHwAb"]
  AB --> MCAL["MCAL<br/>Mcu / Port / Adc / Pwm / Can / Spi"]
  MCAL --> HW["MCU 外设与外部器件"]
```

- **SWC**：只描述应用行为与端口，不直接访问硬件。
- **RTE**：把 SWC 的端口读写、客户端-服务器调用、模式切换映射到 BSW 服务或任务。
- **BSW 服务层**：通信、诊断、存储、OS、模式管理、看门狗等。
- **ECU 抽象层**：把板级语义从 MCAL 通道号中解耦。
- **MCAL**：芯片相关驱动，向上提供标准接口。

依赖倒置不是形式主义：它决定了更换 MCU、复用应用、做变体与功能安全的成本。

### SWC、端口与 Runnable

SWC 通过端口通信：

- **Sender-Receiver**：发送数据或接收数据，适合周期信号。
- **Client-Server**：调用服务并等待结果，适合诊断、标定、命令。
- **Mode-Switch**：接收模式通知（启动、运行、休眠）。
- **NvData / Parameter / Trigger**：非易失数据、标定参数、触发事件。

Runnable 是 SWC 的可调度实体，由 RTE 事件触发：周期事件、数据接收事件、操作调用事件、模式切换事件等。**Runnable 的触发与 OS Task 的映射**决定了实时性、重入性和栈深度。

```mermaid title="图 12-2 从 SWC 到 OS Task 的映射"
flowchart LR
  R1["Runnable A<br/>10 ms"] --> T1["Task 10ms<br/>优先级中"]
  R2["Runnable B<br/>事件触发"] --> T2["Task Event<br/>优先级高"]
  R3["Runnable C<br/>初始化"] --> T3["Init Task"]
  T1 --> OS["AUTOSAR OS"]
  T2 --> OS
  T3 --> OS
```

### 方法论：从 ARXML 到可执行软件

典型 CP 开发链路：

1. 系统描述：定义 ECU、网络、SWC、端口、信号与诊断。
2. ECU 提取：生成本 ECU 的配置输入。
3. BSW 配置：通信、诊断、存储、OS、MCAL。
4. RTE 生成：根据 SWC 与映射生成 RTE 代码。
5. 集成编译：应用、BSW、MCAL、RTE 链接。
6. 测试与标定：台架、HIL、整车。

```mermaid title="图 12-3 AUTOSAR 配置与集成链路"
flowchart LR
  SYS["系统 ARXML"] --> EXT["ECU Extract"]
  EXT --> CFG["BSW / MCAL 配置"]
  CFG --> GEN["RTE + 配置代码生成"]
  GEN --> BUILD["编译链接"]
  BUILD --> TEST["台架 / HIL / 整车"]
```

### 配置变体与模式

- **pre-compile**：编译前固定，代码小、运行时开销低。
- **link-time**：链接时确定，灵活性较好。
- **post-build**：运行时加载配置，适合多车型变体，但需要地址、校验与版本管理。

模式管理（EcuM / BswM）决定 SWC 何时收到 STARTUP / RUN / POST_RUN / SLEEP 通知。RTE 负责把模式变化分发给 SWC；SWC 不应自己轮询硬件状态。

:::note R25-11 的演进方向
课程以 AUTOSAR CP R25-11 为基线。R25-11 持续在 DDS、VDP、Time Sync over CAN 等方向演进；具体新增模块、API 与兼容性要求以官方 release notes 与 SWS 为准 [待核实]。本模块只讲稳定的分层与 RTE 契约。
:::

## AUTOSAR / 标准中的对应模块与配置要点

| 层 / 模块 | 职责 | 配置关注 |
|---|---|---|
| **Rte** | SWC 端口映射、事件调度 | Runnable 映射、隐式/显式访问 |
| **Os** | Task / ISR / Event / Resource | 优先级、栈、调度表 |
| **EcuM / BswM** | 启动、运行、休眠、模式仲裁 | 初始化顺序、RUN 请求、模式规则 |
| **Com / PduR / CanIf** | 通信 | 信号、PDU、路由、超时 |
| **Dcm / Dem / FiM** | 诊断与功能抑制 | 会话、DTC、事件 |
| **NvM / Fee / Ea** | 非易失存储 | 块、CRC、冗余、写策略 |
| **WdgM / Wdg** | 监督与看门狗 | SE、Checkpoint、窗口 |
| **MCAL** | 芯片驱动 | 时钟、引脚、通道、中断 |

## 工程实现与代码/配置示例

下面的 SWC 通过 RTE 读取传感器值、写入状态，并响应 10 ms 周期事件。应用不包含任何 MCAL 头文件。

```c title="MySwc.c · 通过 RTE 访问端口"
#include "Rte_MySwc.h"

void MySwc_10ms(void)
{
    uint16 sensorRaw = 0U;
    uint8 status = 0U;

    if (Rte_Read_Pp_SensorRaw_sensorRaw(&sensorRaw) == RTE_E_OK) {
        if (sensorRaw > 3500U) {
            status = 1U;   /* 超范围标志 */
        }
    } else {
        status = 2U;       /* 数据不可用 */
    }

    (void)Rte_Write_Pp_Status_status(status);
}
```

RTE 生成文件中的端口名、数据类型由配置决定；应用侧只依赖生成的头文件与契约，不要手写 `Rte_` 内部实现。

## 常见工程陷阱与调试技巧

### 陷阱 1：应用直接调用 MCAL

短期看“少一层”，长期导致换芯片、做变体、功能安全分析全部重做。用 IoHwAb 或 SWC 端口封装板级语义；在代码评审中禁止应用包含 `Adc.h`、`Dio.h` 等 MCAL 头文件。

### 陷阱 2：Runnable 映射到错误的任务

把 1 ms 控制 Runnable 放到低优先级任务，或把阻塞 Runnable 放到高优先级周期任务，都会造成抖动。按最坏执行时间、周期、优先级和栈需求做映射，并用 OS 监控验证。

### 陷阱 3：隐式访问与显式访问混用

RTE 的隐式访问依赖任务边界拷贝，显式访问需要应用自己处理一致性。混用会导致数据竞争或额外拷贝。明确每个端口的访问方式，并在集成测试中检查。

### 陷阱 4：模式切换时仍访问硬件

ECU 进入 POST_RUN / SLEEP 后，SWC 仍按 RUN 模式写执行器或读传感器。SWC 必须响应 RTE 模式通知，BswM 规则要覆盖所有退出路径。

### 陷阱 5：生成代码与手写代码边界失控

直接修改 RTE / 配置生成文件，下次生成就丢失。定制放在 SWC、回调或受支持的扩展点；把生成目录设为只读，并在 CI 中检查生成物差异。

:::tip 先画依赖图，再写代码
新增一个功能前，先问：它属于 SWC、ECU 抽象、服务还是 MCAL？依赖箭头是否只向下？这张图比任何代码规范都更能防止架构腐化。
:::

## 自检清单

:::qa AUTOSAR CP 的分层依赖方向是什么？
应用 SWC 依赖 RTE，RTE 依赖服务层与 ECU 抽象，ECU 抽象依赖 MCAL，MCAL 依赖硬件。依赖只能向下，不能反向或跨层直接访问，以保证可移植性与可验证性。
:::

:::qa RTE 的主要职责是什么？
RTE 把 SWC 的端口读写、客户端-服务器调用、模式通知映射到 BSW 服务或 OS 任务，并负责数据一致性、事件触发与 Runnable 调度接口。它不实现通信协议或硬件驱动。
:::

:::qa Runnable 到 Task 的映射为什么重要？
映射决定周期、优先级、重入性与栈深度。错误映射会造成实时性抖动、优先级反转、栈溢出或数据竞争，必须在集成阶段按最坏执行时间分析。
:::

:::qa pre-compile、link-time、post-build 三种变体如何选择？
根据变体数量、产线灵活性、启动时间与安全要求选择。pre-compile 最简单、开销低；post-build 灵活但需要加载、校验与版本管理。安全相关配置通常偏 pre-compile。
:::

:::qa 为什么应用不应直接包含 MCAL 头文件？
直接依赖 MCAL 会把应用绑死在具体芯片与驱动上，破坏可移植性、变体管理和功能安全分析。应通过 IoHwAb 或 RTE 端口访问硬件语义。
:::
