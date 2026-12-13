---
code: P03 · M18
platform: AUTOSAR OS · AURIX TC3xx / S32K3
time: 100–120 min
prereq: 完成 M12 / M16 / M17，理解任务、中断与临界区
---

AUTOSAR OS 不是“带优先级的 while 循环”。它用任务、中断、事件、资源、报警器和调度表构成可预测的实时内核；在 multicore 上还要处理每核栈、核间中断、自旋锁与内存保护。调度配置错了，功能安全与实时性都无从谈起。

## 本模块解决什么问题

- **任务优先级与周期不匹配**：高优先级任务长期占用 CPU，低优先级任务饿死。
- **Cat1 中断调用 OS 服务**：OS 未接管的中断里调用 `SetEvent` / `ActivateTask`，行为未定义。
- **资源死锁 / 优先级反转**：多个任务竞争共享资源，或持有资源时阻塞。
- **核间共享数据竞争**：双核同时访问共享缓冲，缺少自旋锁或内存屏障。
- **栈与内存保护配置不足**：每核栈独立，跨核任务切换与 MPU 区域未覆盖。

## 原理与机制

### 任务、中断与事件

- **Task**：基本任务（无等待）或扩展任务（可 `WaitEvent`）。
- **ISR**：Cat1 不经过 OS，不能调用 OS 服务；Cat2 由 OS 管理，可调用部分 OS API。
- **Event**：任务间/中断到任务的轻量同步，必须由接收任务等待并清除。
- **Resource**：优先级上限协议保护共享资源，避免优先级反转。
- **Alarm / Counter / Schedule Table**：周期触发、超时与时间表调度。

```mermaid title="图 18-1 任务、中断与事件的关系"
flowchart LR
  ISR["Cat2 ISR<br/>采样完成"] -->|SetEvent| T1["控制任务<br/>扩展任务"]
  T1 -->|WaitEvent| T1
  T1 -->|ActivateTask| T2["低优先级任务"]
  ALM["Alarm / Counter"] -->|ActivateTask| T3["周期任务"]
  T1 -->|GetResource| R["共享资源"]
  T2 -->|GetResource| R
```

### 调度与实时性

AUTOSAR OS 通常采用固定优先级抢占式调度。最坏响应时间分析要考虑：

- 高优先级任务与中断的阻塞时间；
- 临界区长度与资源优先级上限；
- 中断关闭时间；
- 调度表/报警器的抖动；
- 多核间的共享资源竞争。

```mermaid title="图 18-2 多核启动与核间通信"
flowchart TB
  M["主核<br/>初始化 + StartOS"] --> S["从核启动屏障"]
  S --> C1["Core 1<br/>任务 / ISR"]
  S --> C2["Core 2<br/>任务 / ISR"]
  C1 <-->|IOC / 共享内存| C2
  C1 -->|自旋锁| SH["共享数据"]
  C2 -->|自旋锁| SH
```

多核启动时，主核完成全局初始化后释放从核；每个核有自己的栈、MPU/缓存配置和局部中断。跨核共享数据必须使用 OS 提供的 IOC、自旋锁或核间中断，不能依赖普通全局变量。

## AUTOSAR / 标准中的对应模块与配置要点

| 概念 | 配置 / API | 工程要点 |
|---|---|---|
| Task | 优先级、调度、自动启动 | 栈大小、最坏执行时间 |
| ISR | Cat1 / Cat2、优先级 | Cat1 禁用 OS 服务 |
| Event | 事件掩码、等待任务 | 等待与清除配对 |
| Resource | 优先级上限 | 临界区尽量短 |
| Alarm / Counter | 周期、计数源 | 抖动与溢出 |
| Spinlock | 多核互斥 | 持有时间、死锁顺序 |
| IOC | 核间通信 | 缓冲、一致性、超时 |
| Memory Protection | MPU 区域、权限 | 任务/ISR 隔离 |

OS 的可扩展类（SC1–SC4）决定支持的服务集；多核与内存保护通常需要更高等级。具体配置项以所用 OS 实现为准 [待核实]。

:::warning Cat1 中断不是“更快的小任务”
Cat1 ISR 不经过 OS，不能调用 OS 服务，也不能假设调度器状态。它适合极短、无 OS 依赖的硬件事件；需要事件、任务或资源时使用 Cat2。
:::

## 工程实现与代码/配置示例

下面的例子用 Cat2 中断设置事件，控制任务等待事件后执行；共享资源用 Resource 保护。

```c title="ControlOs.c · 事件驱动任务"
#include "Os.h"

TASK(ControlTask)
{
    EventMaskType events;

    for (;;) {
        (void)WaitEvent(EV_SAMPLE_READY);
        (void)GetEvent(ControlTask, &events);
        (void)ClearEvent(events & EV_SAMPLE_READY);

        GetResource(RES_ControlData);
        Control_Update();
        ReleaseResource(RES_ControlData);
    }
}

ISR(SampleIsr)
{
    /* Cat2 ISR：允许调用 OS 服务 */
    (void)SetEvent(ControlTask, EV_SAMPLE_READY);
}
```

多核共享数据的自旋锁示例：

```c title="SharedData.c · 自旋锁保护"
#include "Os.h"

void SharedData_Update(uint16 value)
{
    GetSpinlock(SPINLOCK_SHARED_DATA);
    g_shared.value = value;
    g_shared.sequence++;
    ReleaseSpinlock(SPINLOCK_SHARED_DATA);
}
```

自旋锁持有期间不要调用可能阻塞的服务，也不要在锁内做长计算；按固定顺序获取多个锁，避免死锁。

## 常见工程陷阱与调试技巧

### 陷阱 1：Cat1 中断里调用 OS 服务

行为未定义，可能破坏调度器状态。检查所有 Cat1 ISR，只保留寄存器级操作；需要 OS 服务时改为 Cat2。

### 陷阱 2：资源持有期间等待事件

扩展任务持有 Resource 后 `WaitEvent`，可能阻塞其他需要该资源的任务，造成优先级反转或死锁。临界区内不做阻塞调用。

### 陷阱 3：多核共享变量没有同步

双核读写同一缓冲，编译器/缓存重排导致数据竞争。使用 IOC、自旋锁、内存屏障，并明确缓存属性；不要依赖 `volatile` 解决多核一致性问题。

### 陷阱 4：每核栈估算不足

中断嵌套、跨核调用与库函数会消耗栈。按最坏调用链估算，使用栈填充/水位监控，必要时启用 MPU 栈保护。

### 陷阱 5：调度表与报警器抖动

高优先级中断或长临界区会让周期任务抖动。测量最坏调用间隔，评估调度表精度与 Counter 溢出，必要时调整优先级或拆分任务。

:::tip 先画时序，再调优先级
把任务、ISR、资源与核间通信画成时间轴，标出最坏执行时间与阻塞点。优先级配置应服务于时序目标，而不是凭感觉。
:::

## 自检清单

:::qa Cat1 与 Cat2 中断的核心区别是什么？
Cat1 不经过 OS，不能调用 OS 服务，延迟可控但需自行管理；Cat2 由 OS 接管，可调用事件、任务等 OS 服务，但增加上下文与调度开销。
:::

:::qa 扩展任务中的 WaitEvent 与 ClearEvent 为什么要配对？
WaitEvent 等待事件置位，事件会保持直到被清除；如果不清除，下一次等待会立即返回，造成逻辑错乱。清除应在处理完事件后进行。
:::

:::qa Resource 如何避免优先级反转？
AUTOSAR OS 使用优先级上限协议：任务获取资源时提升到该资源的最高优先级，阻止中间优先级任务抢占，缩短反转窗口。
:::

:::qa 多核共享数据为什么需要自旋锁或 IOC？
不同核可能同时读写同一内存，缓存与编译器重排会导致数据竞争。自旋锁提供互斥，IOC 提供受控的核间通信；普通全局变量不足以保证一致性。
:::

:::qa 如何评估任务栈是否足够？
按最坏调用链、中断嵌套、库函数与跨核调用估算，使用栈填充图案测量高水位，并留足安全余量；条件允许时启用 MPU/OS 栈监控。
:::
