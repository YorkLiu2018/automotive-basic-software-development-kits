---
code: P01 · M05
platform: AURIX TC3xx / S32K3
time: 80–100 min
prereq: 移位寄存器、开漏输出、总线时序图阅读
---

SPI 和 I²C 是 ECU 上最常见的板内短距总线：前者快、简单、引脚多；后者省线、支持多主，但对上升沿和时序更敏感。两者的共同点是——**协议本身不复杂，失败几乎都发生在模式、片选、上拉和超时这些“边角”上**。本模块把时序模式、总线仲裁与驱动配置放在一起，给出可复用的调试顺序。

## 本模块解决什么问题

- **SPI 模式不匹配**：CPOL / CPHA 选错，读回数据整体移位或全 0 / 全 1。
- **片选时序不当**：CS 建立 / 保持时间不足，或在一帧中间被拉高，从设备状态机错位。
- **I²C 总线被拉死**：从设备时钟拉伸，主设备不支持或没有超时；或者上拉电阻与总线电容不匹配。
- **多主仲裁丢失**：主设备在仲裁失败后继续发送，破坏总线数据。
- **共享总线重入**：两个任务同时发起传输，SPI 序列互相覆盖，I²C 地址 / 数据交错。

## 原理与机制

### SPI：时钟极性、相位与片选

SPI 是全双工同步串行总线，主机产生 SCLK，数据在 MOSI / MISO 上同时移入移出。四个模式由 CPOL（时钟空闲电平）和 CPHA（采样沿）组合而成：

| 模式 | CPOL | CPHA | 空闲时钟 | 采样沿 | 移位沿 |
|---|---|---|---|---|---|
| 0 | 0 | 0 | 低 | 上升沿 | 下降沿 |
| 1 | 0 | 1 | 低 | 下降沿 | 上升沿 |
| 2 | 1 | 0 | 高 | 下降沿 | 上升沿 |
| 3 | 1 | 1 | 高 | 上升沿 | 下降沿 |

```mermaid title="图 5-1 一次 SPI 传输的片选与时钟关系"
sequenceDiagram
  participant M as SPI 主机
  participant S as 从设备
  M->>S: CS 拉低（建立时间）
  M->>S: SCLK 8 个周期
  S-->>M: MISO 同步返回
  M->>S: CS 拉高（保持时间）
  Note over M,S: 采样沿由 CPOL / CPHA 决定
```

工程要点：

- **模式必须与从设备数据手册一致**，不能靠“试出来能用”定稿；温度与批次变化可能让临界时序失效。
- **CS 的建立 / 保持时间**要满足从设备要求；有些器件要求 CS 在两个字节之间保持低电平，有些要求每帧拉高。
- **多从设备**时，未选中的从设备 MISO 应处于高阻；否则多个从设备会同时驱动 MISO。
- **长走线**要关注 SCLK 回勾与串扰，必要时降低时钟或串联阻尼电阻。

### I²C：开漏、仲裁与时钟拉伸

I²C 只用两根线：SDA 和 SCL，都是开漏，靠外部上拉产生高电平。总线空闲时两者都为高；主机通过 START / STOP 条件界定传输，每个字节后从设备用 ACK 拉低 SDA。

```mermaid title="图 5-2 I²C 读寄存器的典型时序"
sequenceDiagram
  participant M as 主设备
  participant S as 从设备
  M->>S: START
  M->>S: 7 位地址 + W
  S-->>M: ACK
  M->>S: 寄存器地址
  S-->>M: ACK
  M->>S: 重复 START
  M->>S: 7 位地址 + R
  S-->>M: ACK
  S-->>M: 数据字节
  M-->>S: NACK
  M->>S: STOP
```

三个容易被低估的机制：

1. **线与仲裁**：多个主设备同时发送时，谁输出高、实际读到低，谁就失去仲裁。失败方必须立即停止驱动并退让，不能继续发时钟。
2. **时钟拉伸**：从设备可以拉低 SCL 要求主机等待（例如内部 ADC 还没准备好）。主机必须采样 SCL 实际电平，而不能只看自己的输出寄存器。
3. **上拉与上升时间**：总线电容越大，上升沿越慢。上拉太弱会导致高速下采样错误；上拉太强会增加低电平灌电流。选值要同时满足上升时间与 `V_OL` 电流限制。

#### SPI 与 I²C 的取舍

| 维度 | SPI | I²C |
|---|---|---|
| 线数 | 4 根（SCLK / MOSI / MISO / CS），多从设备增加 CS | 2 根，多从设备靠地址 |
| 速率 | 高，常见数十 MHz | 标准 100 kHz、快速 400 kHz、快速 Plus 1 MHz |
| 多主 | 通常不支持 | 支持仲裁 |
| 电气 | 推挽，点对点为主 | 开漏，总线电容与上拉敏感 |
| 典型用途 | 传感器、Flash、收发器配置 | EEPROM、PMIC、温度传感器 |

## AUTOSAR / 标准中的对应模块与配置要点

AUTOSAR CP 的 **Spi** 驱动把传输分成三层：

| 概念 | 含义 | 配置要点 |
|---|---|---|
| Channel | 一个数据宽度与缓冲类型 | 数据宽度、EB / IB、片选标识 |
| Job | 一组同时片选的通道 | 片选、时钟、优先级 |
| Sequence | 一组按顺序执行的 Job | 传输顺序、异步 / 同步、回调 |

常用 API：`Spi_SetupEB` 绑定外部缓冲区，`Spi_AsyncTransmit` 启动序列，`Spi_GetStatus` 查询状态，`Spi_ReadIB` 读取内部缓冲。片选通常由 Spi 驱动根据配置自动控制，极性与建立 / 保持时间在配置中定义。

**I²C 在 AUTOSAR CP 中通常不是标准 MCAL 模块**，常见实现方式是：

- 基于 GPIO 的复杂驱动（CDD），自己实现开漏时序、仲裁与恢复；
- 芯片供应商提供的 I²C 扩展驱动；
- 通过外部 I²C 控制器 / 桥接芯片，经 SPI 访问。

如果项目声称使用“AUTOSAR I²C 模块”，请核对所用 CP 版本的官方模块清单与供应商 SWS [待核实]。

:::warning CDD 也要遵守分层
I²C CDD 可以直接访问寄存器，但不应绕过 OS 临界区、DET 与诊断接口。共享总线要定义互斥策略，否则两个任务交错启动传输时，恢复逻辑会互相踩踏。
:::

## 工程实现与代码/配置示例

下面的 SPI 示例使用外部缓冲区与异步序列，完成通知只置标志；读取与超时判断放在任务上下文，避免在中断里做协议解析。

```c title="ImuSpi.c · 异步 SPI 读取"
#include "Spi.h"

#define IMU_FRAME_SIZE  (2U)

static Spi_DataBufferType g_imu_tx[IMU_FRAME_SIZE] = { 0x00U, 0x00U };
static Spi_DataBufferType g_imu_rx[IMU_FRAME_SIZE];
static volatile boolean g_imu_done = FALSE;

void ImuSpi_Notification(void)
{
    g_imu_done = TRUE;
}

Std_ReturnType ImuSpi_StartRead(void)
{
    g_imu_done = FALSE;

    if (Spi_SetupEB(SpiConf_ExternalDevice_IMU,
                    g_imu_tx, g_imu_rx,
                    IMU_FRAME_SIZE) != E_OK) {
        return E_NOT_OK;
    }

    return Spi_AsyncTransmit(SpiConf_Sequence_IMU);
}

Std_ReturnType ImuSpi_GetSample(uint16 *raw)
{
    if (raw == NULL_PTR) {
        return E_NOT_OK;
    }
    if (!g_imu_done) {
        return E_NOT_OK;   /* 由调用方做超时与重试 */
    }

    *raw = ((uint16)g_imu_rx[0] << 8) | (uint16)g_imu_rx[1];
    g_imu_done = FALSE;
    return E_OK;
}
```

SPI 序列配置节选：

```xml title="Spi 序列配置节选（结构示意）"
<ECUC-CONTAINER-VALUE>
  <SHORT-NAME>SpiSequence_IMU</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
    /AUTOSAR/EcucDefs/Spi/SpiConfig/SpiSequence
  </DEFINITION-REF>
  <SUB-CONTAINERS>
    <ECUC-CONTAINER-VALUE>
      <SHORT-NAME>SpiJob_IMU_Read</SHORT-NAME>
      <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
        /AUTOSAR/EcucDefs/Spi/SpiConfig/SpiSequence/SpiJob
      </DEFINITION-REF>
    </ECUC-CONTAINER-VALUE>
  </SUB-CONTAINERS>
</ECUC-CONTAINER-VALUE>
```

I²C 总线恢复的常见做法是：主机接管 SCL，发送最多 9 个时钟脉冲，让从设备把残留字节移完；随后产生 STOP 条件。恢复过程要加超时与重试上限，并把事件上报 Dem / DET。不要在恢复循环里无限等待。

```text title="I²C 总线恢复的时序思路"
SDA 释放为高
循环最多 9 次：
  SCL 拉低 → 延时半个周期 → SCL 释放
  若 SDA 已为高，提前结束
产生 STOP：SCL 高时 SDA 由低变高
重新初始化总线，重试一次事务
```

## 常见工程陷阱与调试技巧

### 陷阱 1：SPI 模式“能读就算对”

模式错误有时只影响建立 / 保持余量，实验室常温下能读，高低温或换批次后出现位错。用逻辑分析仪同时抓 SCLK、MOSI、MISO、CS，按数据手册逐位核对采样沿，而不是只看接收缓冲区的最终值。

### 陷阱 2：CS 在一帧中间被拉高

软件片选或多任务共享 SPI 时，任务切换可能让 CS 提前释放，从设备状态机复位。使用 Spi 驱动的 Job / Sequence 管理片选，或在应用层加总线互斥；不要在传输中途手动翻转 CS。

### 陷阱 3：I²C 上拉与总线电容不匹配

总线挂的设备越多、走线越长，电容越大。上拉太弱导致上升沿过慢，高速下误采样；上拉太强导致低电平电流过大。按总线电容和上升时间计算，并用示波器看实际边沿，而不是只看原理图。

### 陷阱 4：没有处理时钟拉伸与总线死锁

主设备必须读取 SCL 实际电平，并设置拉伸超时。一旦从设备异常拉低 SCL，执行恢复序列并上报故障；不要用“重启 ECU”作为唯一恢复手段。

### 陷阱 5：多主仲裁失败后继续发送

仲裁丢失的主设备必须立即停止驱动 SDA / SCL，转为从机或等待下一轮。继续发送会破坏获胜主设备的数据，表现为随机总线错误。

:::tip 先抓波形，再看协议
SPI / I²C 问题的第一手证据是波形：CS 与时钟的关系、采样沿、上升时间、ACK 位。逻辑分析仪解码能快速定位，但不要跳过模拟波形——很多“协议错误”其实是边沿或电平问题。
:::

## 自检清单

:::qa SPI 的 CPOL 与 CPHA 分别定义什么？
CPOL 定义时钟空闲电平（0 为低，1 为高）；CPHA 定义在第一个还是第二个时钟沿采样（0 为第一个沿，1 为第二个沿）。两者组合成四种模式，必须与从设备数据手册一致。
:::

:::qa 为什么 SPI 多从设备时未选中的 MISO 必须高阻？
多个从设备共用 MISO；如果未选中的设备仍驱动 MISO，会与当前选中的设备发生电平冲突，导致读数错误甚至增大电流。片选逻辑与从设备的 MISO 三态特性必须匹配。
:::

:::qa I²C 的时钟拉伸是什么？主机为什么必须支持？
从设备可以在需要更多处理时间时拉低 SCL，主机必须等待 SCL 实际释放后再继续发时钟。如果主机只按自己的时序驱动，会在从设备未就绪时发送数据，造成丢字节或总线错误。
:::

:::qa I²C 仲裁丢失时应该怎么处理？
立即停止驱动 SDA / SCL，转为监听状态，等总线空闲后重试。继续发送会破坏获胜主设备的传输；驱动层应把仲裁丢失作为可恢复事件上报并限制重试次数。
:::

:::qa AUTOSAR Spi 中 Channel、Job、Sequence 的关系是什么？
Channel 描述单个数据流；Job 是一组同时片选的 Channel；Sequence 是一组按顺序执行的 Job。异步传输以 Sequence 为单位启动，片选与优先级由配置决定。
:::

:::qa I²C 总线被从设备拉死时，为什么“发 9 个时钟”可能恢复？
从设备可能停在某个字节的中间，等待更多时钟把剩余位移完。主机发送最多 9 个时钟并产生 STOP，可以把它带回空闲状态；如果仍不恢复，需要断电或硬件复位，并检查从设备故障。
:::
