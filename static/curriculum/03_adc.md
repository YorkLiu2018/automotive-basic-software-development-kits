---
code: P01 · M03
platform: AURIX TC3xx / S32K3
time: 90–120 min
prereq: 电阻分压、运放跟随、采样定理的基本概念
---

ADC 是软件第一次真正接触“连续世界”的地方。代码看到的 0…4095 不是电压本身，而是采样时刻、参考电压、源阻抗、开关噪声和转换时序共同作用的结果。很多“传感器不准”的问题，根因不在传感器，而在采样窗口和参考地。本模块从 SAR 转换的电荷建立讲起，落到 AUTOSAR Adc 的组、触发与结果缓冲配置。

## 本模块解决什么问题

- **采样时间不足**：高源阻抗信号还没把采样电容充满，转换结果偏低，且随温度、通道串扰漂移。
- **参考电压与地噪声**：VREF 抖动、模拟地与数字地共用回流路径，会让所有通道一起“跳舞”。
- **采样时机错误**：电机电流在 PWM 开关瞬间采样，读到的是续流尖峰而不是平均电流。
- **结果对齐与标定错误**：12 位结果左对齐 / 右对齐搞反，或未做零点与增益标定，软件换算系统性偏差。
- **缺少合理性诊断**：开路、短路、卡滞值无法区分，故障被当成正常读数送进控制环。

## 原理与机制

### SAR ADC：一次“逐位逼近”的电荷判决

逐次逼近型 ADC 的核心是采样保持电容、比较器和 SAR 逻辑。采样开关闭合时，外部信号通过源阻抗与多路开关电阻给采样电容充电；开关断开后，SAR 从最高位开始逐位试探，用比较器判断当前码字是偏大还是偏小。

```mermaid title="图 3-1 SAR ADC 的采样与转换通路"
flowchart LR
  IN["模拟输入"] --> MUX["多路开关"]
  MUX --> SH["采样保持<br/>C_sample"]
  SH --> CMP["比较器"]
  CMP --> SAR["SAR 逐位逼近逻辑"]
  SAR --> RES["结果寄存器"]
  SAR -.-> DAC["内部 DAC"]
  DAC -.-> CMP
```

采样时间不是“随便给几微秒”。工程上可按一阶 RC 建立估算：

```text
t_sample ≥ (R_source + R_mux) × C_sample × (N + 1) × ln(2)
```

其中 `N` 是分辨率位数。这个式子只用于量级判断，实际还要考虑多路开关寄生电容、输入漏电流、运放建立时间和采样保持开关的非理想性。**源阻抗越高，越需要缓冲运放，而不是一味加大采样时间。**

```mermaid title="图 3-2 采样、保持与转换的时序关系"
sequenceDiagram
  participant T as 触发源
  participant S as 采样保持
  participant C as SAR 转换
  participant D as 结果缓冲
  T->>S: 打开采样开关
  S->>S: C_sample 充电至输入电压
  S->>C: 断开开关，保持电荷
  C->>D: N 个比较周期后写入结果
  D-->>T: 通知 / DMA / 下一次触发
```

### 参考电压：测量是“比率”，不是绝对值

ADC 的输出码本质上是输入电压与参考电压的比率：

```text
code = round(Vin / VREF × (2^N − 1))
```

因此当传感器输出与 ADC 参考来自同一个稳压源时，VREF 的缓慢漂移会在比率中抵消，这叫**比率式测量**。如果传感器内部自带基准，而 ADC 用另一个基准，两者之间的漂移就会直接变成测量误差。

参考电压的噪声与模拟地回流同样关键：VREF 上 10 mV 的纹波，在 12 位、3.3 V 系统里约等于 12 个码字的抖动。去耦电容要靠近引脚，模拟地与数字地的回流路径要在布局阶段规划，而不是在测试阶段用飞线补救。

### 分辨率、精度与有效位数

| 概念 | 含义 | 常见误区 |
|---|---|---|
| 分辨率 | 最小可表示的码字间隔 | 12 位不等于 12 位精度 |
| 精度 | 与真实值的接近程度 | 受参考、增益、失调、非线性影响 |
| 可重复性 | 同一输入多次测量的分散程度 | 受噪声与采样时机影响 |
| ENOB | 有效位数，综合噪声与失真 | 数据手册条件与实际板级不同 |

过采样可以降低量化噪声，把分辨率提高约 `log4(OSR)` 位，但前提是噪声近似白噪声、输入信号在过采样期间足够稳定。对周期性开关噪声，简单平均可能把噪声“平均进”结果里，需要同步采样或数字滤波配合。

### 采样时机：控制环的隐形参数

在电机控制、电源管理里，ADC 触发通常来自 PWM：在中心对齐 PWM 的谷点或峰值触发，避开开关管的导通 / 关断尖峰。采样点早一点或晚一点，读到的可能是相电流、续流电流或母线电容的放电波形。**触发配置和 PWM 模式必须一起评审**，不能只调 ADC 参数。

## AUTOSAR / 标准中的对应模块与配置要点

AUTOSAR Adc 把通道组织成**组（Group）**：一组通道按顺序转换，共享触发源、访问模式和结果缓冲区。

| 配置 / API | 作用 | 工程要点 |
|---|---|---|
| `Adc_SetupResultBuffer` | 绑定组结果缓冲区 | 缓冲区生命周期必须覆盖转换与读取；DMA 场景注意缓存一致性 |
| `Adc_StartGroupConversion` | 软件触发一组转换 | 硬件触发场景改用 `Adc_EnableHardwareTrigger` |
| `Adc_ReadGroup` | 读取组结果 | 单次访问模式下使用；streaming 模式读取方式不同 |
| `Adc_EnableHardwareTrigger` | 允许外设硬件触发 | 触发源通常来自 PWM / GPT / 外部引脚 |
| `Adc_EnableGroupNotification` | 转换完成通知 | 中断上下文只做取数与置标志，避免长计算 |
| `Adc_GetStreamLastPointer` | 获取 streaming 缓冲区指针 | 注意读写指针竞争与数据拷贝时机 |

配置侧关注 `AdcGroupConversionMode`（单次 / 连续）、`AdcGroupAccessMode`（单次 / streaming）、`AdcGroupTriggSrc`、通道顺序与采样时间。不同 MCAL 对采样时间、参考选择、注入组的扩展参数差异较大 [待核实]。

:::warning 驱动不做合理性判断
Adc 只负责“把电压变成码字”。开路 / 短路、卡滞、超范围、通道间不一致，属于应用 SWC 或 IoHwAb 的诊断职责。把诊断塞进 ADC 中断，会让中断时长不可控。
:::

## 工程实现与代码/配置示例

下面的例子使用软件触发、单次访问模式，把一组电流通道的结果读入应用缓冲区。真实项目若使用 PWM 硬件触发，应把启动改为 `Adc_EnableHardwareTrigger`，并在组转换完成通知里读取。

```c title="CurrentSense.c · ADC 组初始化与读取"
#include "Adc.h"
#include "Dem.h"

#define ADC_GROUP_PHASE_CURRENTS   (0U)
#define ADC_PHASE_SAMPLE_COUNT     (3U)

static Adc_ValueGroupType g_phase_raw[ADC_PHASE_SAMPLE_COUNT];

Std_ReturnType CurrentSense_Init(void)
{
    if (Adc_SetupResultBuffer(ADC_GROUP_PHASE_CURRENTS, g_phase_raw) != E_OK) {
        return E_NOT_OK;
    }

    Adc_EnableGroupNotification(ADC_GROUP_PHASE_CURRENTS);
    Adc_EnableHardwareTrigger(ADC_GROUP_PHASE_CURRENTS);
    return E_OK;
}

/* 由 PWM 周期在谷点触发；此处只发起一次软件转换用于自检 */
Std_ReturnType CurrentSense_TriggerSelfTest(void)
{
    Adc_StartGroupConversion(ADC_GROUP_PHASE_CURRENTS);

    if (Adc_ReadGroup(ADC_GROUP_PHASE_CURRENTS, g_phase_raw) != E_OK) {
        (void)Dem_SetEventStatus(DemConf_Event_AdcGroupTimeout,
                                 DEM_EVENT_STATUS_FAILED);
        return E_NOT_OK;
    }

    return E_OK;
}
```

:::warning 一个组只能有一个触发主人
上例的 `CurrentSense_TriggerSelfTest` 只用于说明 API。量产后同一 Adc 组不应同时启用硬件触发与软件触发：请为自检建立独立组，或在明确关闭硬件触发后再执行软件转换。`Adc_StartGroupConversion` 返回后也不代表转换已完成，必须通过通知、状态轮询或 `Adc_ReadGroup` 的返回值判断。
:::

换算时先用整数运算，避免浮点在中断或高频任务中的开销；同时保留零点与增益标定：

```c title="CurrentSense.c · 码字到安培的定点换算"
#include <stdint.h>

#define ADC_FULL_SCALE_CODE   (4095L)
#define VREF_MV               (3300L)
#define SHUNT_UOHM            (1000L)   /* 1 mΩ = 1000 µΩ */
#define CSA_GAIN              (20L)     /* 运放增益 */

int32 CurrentSense_CodeToMilliAmp(uint16 code, int16 offset_code, int32 gain_permille)
{
    int32 centered = (int32)code - (int32)offset_code;
    int32 mv = (centered * VREF_MV) / ADC_FULL_SCALE_CODE;

    /* mV × 1e6 / (µΩ × 增益) → mA；中间量用 64 位避免溢出 */
    int32 milliamp = (int32)(((int64_t)mv * 1000000LL) /
                             ((int64_t)CSA_GAIN * SHUNT_UOHM));
    milliamp = (milliamp * gain_permille) / 1000L;

    /* 100 A 量程需要 int32；int16 会溢出 */
    return milliamp;
}
```

配置片段示意：

```xml title="Adc 组配置节选（结构示意）"
<ECUC-CONTAINER-VALUE>
  <SHORT-NAME>AdcGroup_PhaseCurrents</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
    /AUTOSAR/EcucDefs/Adc/AdcConfigSet/AdcGroup
  </DEFINITION-REF>
  <PARAMETER-VALUES>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-ENUMERATION-PARAM-DEF">
        /AUTOSAR/EcucDefs/Adc/AdcConfigSet/AdcGroup/AdcGroupAccessMode
      </DEFINITION-REF>
      <VALUE>ADC_ACCESS_MODE_SINGLE</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-ENUMERATION-PARAM-DEF">
        /AUTOSAR/EcucDefs/Adc/AdcConfigSet/AdcGroup/AdcGroupConversionMode
      </DEFINITION-REF>
      <VALUE>ADC_CONV_MODE_ONESHOT</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
  </PARAMETER-VALUES>
</ECUC-CONTAINER-VALUE>
```

## 常见工程陷阱与调试技巧

### 陷阱 1：采样时间不足，读数随源阻抗漂移

典型现象是“用万用表测是 1.200 V，ADC 算出 1.150 V，而且换一块板偏差不同”。先用高阻抗探头同时看输入与采样保持波形，再核对源阻抗、采样时间和采样电容。必要时增加运放缓冲，而不是盲目加长采样时间。

### 陷阱 2：VREF 或模拟地被数字回流污染

ADC 码字整体抖动、通道间相关性很强时，先看参考与地，而不是逐通道查传感器。用示波器 AC 耦合看 VREF 纹波，检查去耦电容位置、模拟地回流和 ADC 电源域。

### 陷阱 3：在 PWM 开关瞬间采样

电流尖峰、续流二极管反向恢复都会让采样值偏离平均电流。把触发点移到 PWM 谷点或中点，并确认触发沿、采样保持时间与死区的关系。电机控制部分会进一步展开采样窗口设计。

### 陷阱 4：结果对齐与符号扩展错误

12 位结果左对齐时，直接当右对齐用会放大 16 倍；有符号差分通道忘记符号扩展会出现“正负跳变”。在驱动层统一封装换算函数，避免每个应用各写一套移位。

### 陷阱 5：过采样没有带来精度提升

过采样只对白噪声有效；如果噪声是周期性的开关纹波，简单平均会把纹波混入结果。同步采样、合理滤波和硬件去耦往往比堆叠采样次数更有效。过采样还会引入群延迟，控制环要评估相位裕度。

:::tip 诊断不要只看“超范围”
开路和短路都可能表现为极端码字，但传感器卡滞、参考丢失、通道串扰不一定超范围。用偏置电阻制造可区分的失效电平，再配合通道间合理性与变化率检查，才能把故障定位到具体链路。
:::

## 自检清单

:::qa SAR ADC 的采样时间主要由哪些因素决定？
主要由源阻抗、多路开关导通电阻、采样保持电容、分辨率位数和输入漏电流决定。高源阻抗需要更长采样时间或缓冲运放；采样时间不足会让采样电容未充满，读数偏低且随通道 / 温度漂移。
:::

:::qa 为什么比率式测量可以抵消参考电压漂移？
传感器输出与 ADC 参考来自同一基准时，输出码字只取决于两者比值；基准整体漂移会同时影响传感器输出与 ADC 满量程，在比值中抵消。若两者基准不同，漂移就会变成测量误差。
:::

:::qa 12 位 ADC 的有效位数为什么可能低于 12？
分辨率是码字间隔，有效位数还受噪声、失调、增益误差、非线性、参考抖动和采样时机影响。实际 ENOB 通常低于标称位数，数据手册的测试条件也未必等于板级环境。
:::

:::qa 为什么电机电流采样要避开 PWM 开关瞬间？
开关瞬间存在续流、二极管反向恢复和寄生振荡，采样值会偏离平均相电流。在谷点或中点触发可以让采样窗口落在电流相对平稳的区域，具体时机取决于 PWM 模式与硬件设计。
:::

:::qa Adc_ReadGroup 与 streaming 访问模式有什么区别？
单次访问模式下，一组转换完成后通过 `Adc_ReadGroup` 把结果读到用户缓冲区；streaming 模式维护环形缓冲区，通过 `Adc_GetStreamLastPointer` 获取最新数据指针，适合连续采样与 DMA，但要处理读写指针竞争和缓存一致性。
:::

:::qa 过采样提升分辨率的成立条件是什么？
噪声近似白噪声、输入在过采样期间稳定、量化误差不相关，并且后续滤波不引入不可接受的群延迟。对周期性干扰，过采样可能无效甚至把干扰平均进结果，需要同步采样或针对性滤波。
:::
