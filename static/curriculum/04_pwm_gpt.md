---
code: P01 · M04
platform: AURIX TC3xx / S32K3
time: 90–120 min
prereq: 定时器计数原理、MOSFET 开关与死区概念
---

PWM 是软件控制功率世界的语言：占空比决定能量，周期决定纹波，死区决定桥臂会不会直通。GPT 则是所有时间行为的底座，从 OS 节拍到传感器超时都依赖它。本模块把“计数器—比较器—死区—触发”拆成可验证的链路，并给出 AUTOSAR Pwm / Gpt 的配置边界。

## 本模块解决什么问题

- **互补 PWM 没有死区或死区不足**：上下桥臂直通，轻则过流保护，重则炸管。
- **占空比 0% / 100% 边界处理错误**：自举电容无法充电、死区补偿失效，表现为高占空比时驱动异常。
- **运行中修改周期或占空比出现毛刺**：没有使用影子寄存器或在错误时刻更新，输出出现窄脉冲。
- **PWM 与 ADC 触发不同步**：采样点落在开关瞬间，电流环读到尖峰。
- **GPT 溢出与时基漂移**：16 位计数器回绕未扩展，超时判断出现“刚设 1 秒就立即超时”。

## 原理与机制

### PWM 的本质：计数器与比较器

PWM 外设通常由一个自由运行或周期复位的计数器、一个或多个比较寄存器组成。计数器与比较值相等时翻转输出，从而产生可调占空比的方波。

```mermaid title="图 4-1 PWM 通道的生成通路"
flowchart LR
  CLK["定时器时钟"] --> CNT["计数器"]
  CNT --> CMP["比较器"]
  DUTY["占空比 / 周期影子寄存器"] --> CMP
  CMP --> OUT["输出逻辑<br/>极性 / 互补 / 死区"]
  OUT --> PINH["上桥臂 PWM"]
  OUT --> PINL["下桥臂 PWM"]
  CNT -.-> TRIG["ADC / 中断触发"]
```

两种常见计数模式：

| 模式 | 计数方式 | 优点 | 代价 |
|---|---|---|---|
| 边沿对齐 | 0 → 周期值后复位 | 实现简单，同样时钟下分辨率较高 | 开关谐波集中在较低频段 |
| 中心对齐 | 0 → 周期值 → 0 | 谐波分布更友好，便于在谷点采样 | 同样时钟下有效分辨率减半 |

占空比分辨率与 PWM 频率、定时器时钟直接相关：

```text
计数步数 ≈ f_timer / f_pwm
```

例如 100 MHz 定时器、20 kHz PWM，理论计数步数约 5000，接近 12 位；若再使用中心对齐，有效步数减半。**不要在不核算分辨率的情况下要求 0.1% 的占空比精度。**

### 死区：为了不直通而主动损失一点占空比

半桥 / 全桥的上下管如果同时导通，电源会通过两个低阻通道直通。死区就是在关断一个管子后、开通另一个管子前插入的空白时间。它由 PWM 外设的互补输出逻辑或外部栅极驱动器产生。

```text title="互补 PWM 与死区（高有效示意）"
PWM_UH  __|-------|__________|-------|__
PWM_UL  _____|-------|__|-------|_____
            |DT|       |DT|
```

图中高电平用 `-`、低电平用 `_` 表示，`|DT|` 为插入的死区。死区期间上下管都不导通，相电流通过续流二极管续流。

死区会带来两个后果：

- **有效占空比损失**：实际输出电压比指令值略低，低速时可能造成转矩脉动与电流畸变，需要死区补偿。
- **自举供电受限**：自举电容通常需要下管导通期间充电；如果上管占空比长时间接近 100%，自举电压会跌落。栅极驱动器若有独立电荷泵，限制会不同，必须查驱动芯片规格。

### 影子寄存器与更新时机

运行中修改占空比时，如果直接写比较寄存器，可能出现“半个周期用新值、半个周期用旧值”的窄脉冲。工程上通常使用影子寄存器，在计数器回零或特定事件时整体更新。配置时要确认：

- 影子寄存器是周期更新还是立即更新；
- 更新事件发生在计数器零点还是峰值；
- 多通道是否同步更新；
- 死区逻辑是在更新前还是更新后生效。

### GPT：时间底座与它的边界

GPT 提供自由运行或单次定时、比较 / 捕获和通知。它常被用作：

- OS 的系统节拍源（或 OS 计数器）；
- 传感器超时、通信超时的时间戳；
- 周期性任务的触发源；
- StbM 的本地时间基（后续 Part 3 展开）。

16 位 GPT 在 1 MHz 计数下约 65.5 ms 回绕；如果软件只用 `now - last` 做超时判断，必须保证类型宽度与回绕语义正确。跨回绕的时间差要用无符号减法，或扩展成 64 位软件计数。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 能力 | 关键配置 / API |
|---|---|---|
| **Pwm** | 固定周期 / 可变周期 PWM、空闲状态、通知 | `Pwm_Init`、`Pwm_SetDutyCycle`、`Pwm_SetPeriodAndDuty`、`Pwm_SetOutputToIdle` |
| **Gpt** | 定时、比较、捕获、通知 | `Gpt_StartTimer`、`Gpt_StopTimer`、`Gpt_GetTimeElapsed`、`Gpt_EnableNotification` |
| **OS** | 系统节拍、任务调度 | GPT 作为 OS 计数器源时，节拍频率与任务周期必须整除 |
| **IoHwAb** | 板级执行器抽象 | 把“电机 U 相占空比”映射到具体 Pwm 通道 |

AUTOSAR Pwm 的占空比使用 `uint16`，`0x0000` 表示 0%，`0x8000` 表示 100%。这是**归一化值**，不是定时器比较值；换算由驱动完成。Pwm 标准 API 通常不直接暴露“死区时间”参数，死区由 MCAL 扩展、PWM IP 配置或外部栅极驱动器实现，具体能力随芯片与驱动版本变化 [待核实]。

:::warning 不要把 100% 占空比当成理所当然
即使软件允许 `0x8000`，硬件也可能因自举电容无法充电、死区逻辑或最小脉宽限制而无法维持。先确认功率级拓扑与驱动芯片，再定义软件允许的占空比上下限。
:::

## 工程实现与代码/配置示例

下面的代码把占空比限制在功率级允许的范围内，并通过 Pwm 驱动更新。互补输出与死区由硬件配置完成，软件不手动翻转上下管。

```c title="MotorPwm.c · 占空比限幅与更新"
#include "Pwm.h"

#define PWM_MIN_DUTY_Q15   (0x0100U)   /* 约 0.8%，保证自举与最小脉宽 */
#define PWM_MAX_DUTY_Q15   (0x7F00U)   /* 约 99.2%，给死区与自举留余量 */

void MotorPwm_Init(void)
{
    Pwm_Init(&Pwm_Config);
}

void MotorPwm_SetPhaseDuty(uint16 duty_q15)
{
    if (duty_q15 < PWM_MIN_DUTY_Q15) {
        duty_q15 = PWM_MIN_DUTY_Q15;
    } else if (duty_q15 > PWM_MAX_DUTY_Q15) {
        duty_q15 = PWM_MAX_DUTY_Q15;
    }

    Pwm_SetDutyCycle(PwmConf_PwmChannel_MotorU, duty_q15);
}
```

GPT 的 1 ms 时基示例。通知回调只递增计数，不在中断里做业务计算：

```c title="Timebase.c · 1 ms GPT 时基"
#include "Gpt.h"

#define GPT_1MS_TICKS  (1000U)   /* 以 Gpt 通道配置的 tick 频率为准 */

static volatile uint32 g_ms_ticks;

void Timebase_1msNotification(void)
{
    g_ms_ticks++;
}

void Timebase_Init(void)
{
    Gpt_EnableNotification(GptConf_GptChannel_1ms);
    Gpt_StartTimer(GptConf_GptChannel_1ms, GPT_1MS_TICKS);
}

uint32 Timebase_GetMilliseconds(void)
{
    return g_ms_ticks;
}
```

PWM 通道配置节选：

```xml title="Pwm 通道配置节选（结构示意）"
<ECUC-CONTAINER-VALUE>
  <SHORT-NAME>PwmChannel_MotorU</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
    /AUTOSAR/EcucDefs/Pwm/PwmConfigSet/PwmChannel
  </DEFINITION-REF>
  <PARAMETER-VALUES>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-ENUMERATION-PARAM-DEF">
        /AUTOSAR/EcucDefs/Pwm/PwmConfigSet/PwmChannel/PwmChannelClass
      </DEFINITION-REF>
      <VALUE>PWM_FIXED_PERIOD</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">
        /AUTOSAR/EcucDefs/Pwm/PwmConfigSet/PwmChannel/PwmPeriodDefault
      </DEFINITION-REF>
      <VALUE>5000</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
  </PARAMETER-VALUES>
</ECUC-CONTAINER-VALUE>
```

## 常见工程陷阱与调试技巧

### 陷阱 1：死区时间只按数据手册最小值设置

栅极驱动器的传输延迟、MOSFET 的关断拖尾、温度与母线电压都会影响实际关断时间。死区要在最坏工况下仍大于总关断延迟，并通过双脉冲测试或桥臂电流波形验证，而不是只抄典型值。

### 陷阱 2：占空比边界与自举 / 最小脉宽冲突

上管长时间 100% 导通会让自举电容得不到刷新；占空比过低时，窄脉冲可能被驱动器滤掉。软件必须定义并执行占空比上下限，硬件上确认自举或电荷泵方案。

### 陷阱 3：运行中改周期 / 占空比没有同步

不同步更新会产生窄脉冲、丢脉冲或死区错位。确认影子寄存器的更新事件，必要时在周期中断里统一提交多通道更新，并避免在更新窗口内再次修改。

### 陷阱 4：PWM 分辨率不足导致低速控制抖动

低速时占空比变化很小，如果定时器步数不够，控制环输出会被量化成明显的台阶。核算 `f_timer / f_pwm`，必要时提高定时器时钟、降低 PWM 频率或使用更高分辨率的 PWM IP。

### 陷阱 5：GPT 回绕与读取原子性

16 位计数器在 32 位总线上读取时可能被高优先级中断打断，读到“新低 16 位 + 旧高 16 位”。使用硬件提供的原子读取、关中断保护或驱动封装的 64 位扩展接口。

:::tip 用双脉冲测试验证死区
在空载或低母线电压下做双脉冲测试，观察上下管驱动与相电流波形。死区不足会看到直通尖峰；死区过大则会在相电流过零附近看到明显畸变。测试条件要覆盖高低温与母线电压边界。
:::

## 自检清单

:::qa 边沿对齐与中心对齐 PWM 的核心差异是什么？
边沿对齐从 0 计到周期值后复位，输出在周期起点或比较点翻转；中心对齐先增后减，输出对称。中心对齐的谐波分布更好、便于在谷点采样，但同样时钟下有效计数步数减半。
:::

:::qa 为什么互补 PWM 必须插入死区？
上下桥臂同时导通会形成电源直通，电流只受回路寄生电阻限制，可能瞬间损坏功率器件。死区在关断一个管子后延迟开通另一个管子，保证直通不会发生。
:::

:::qa 死区过大会带来什么后果？
有效占空比损失增大，输出电压偏低，低速时转矩脉动和电流畸变明显；自举供电窗口也可能受影响。死区应在最坏关断延迟之上留合理余量，而不是越大越安全。
:::

:::qa 为什么 100% 占空比可能不可用？
上管持续导通时，自举电容无法通过下管充电，栅极驱动电压会跌落；此外死区逻辑和最小脉宽也可能限制输出。是否可用取决于栅极驱动器的供电方案与功率级拓扑。
:::

:::qa 影子寄存器解决什么问题？
它把新占空比 / 周期暂存，在计数器回零或指定事件时整体更新，避免运行中写入比较寄存器造成半个周期的新旧值混合，从而消除窄脉冲和死区错位。
:::

:::qa GPT 16 位回绕时如何正确计算超时？
使用无符号减法计算时间差（如 `now - start`），只要时间差小于计数范围的一半，回绕语义就是正确的；或者用软件把 16 位扩展成 64 位单调计数。不要直接用 `now > deadline` 比较。
:::
