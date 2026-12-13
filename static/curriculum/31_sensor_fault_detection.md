---
code: P06 · M31
platform: AURIX TC3xx / S32K3
time: 85–105 min
prereq: 完成 M28–M30，了解 Dem/FiM 与安全降级
---

传感器故障很少以“完全没信号”的形式出现。更多时候是零点漂移、卡滞、间歇开路、短路到电源、信号被干扰，或者两个传感器给出不一致的合理值。故障诊断的目标不是“报一个码”，而是**在可接受的时间内识别失效、限制影响、进入定义好的安全状态**。

## 本模块解决什么问题

- **只做超范围判断**：卡滞、漂移、缓慢失效不触发 DTC，控制环带着错误值运行。
- **阈值过紧 / 过松**：误报导致频繁降级，或漏报导致安全目标失效。
- **共因失效**：冗余传感器共用电源/地/ADC，比较结果无法发现共同故障。
- **去抖不当**：瞬时干扰被确认，或真实间歇故障被过滤。
- **降级策略缺失**：检测到故障后没有安全状态，系统继续按错误值控制。

## 原理与机制

### 故障模式与检测手段

| 故障模式 | 现象 | 检测手段 |
|---|---|---|
| 开路 | 信号被上拉/下拉到极端 | 范围、偏置电平、断线诊断 |
| 短路到地 / 电源 | 0 V 或满量程 | 范围、通道冗余 |
| 卡滞 | 值长期不变 | 变化率、合理性、激励注入 |
| 漂移 | 缓慢偏离真实值 | 冗余比较、模型/观测器 |
| 噪声 / 干扰 | 抖动、尖峰 | 滤波、变化率、统计 |
| 共因失效 | 多路同时异常 | 独立供电/地/通道、交叉检查 |

### 诊断链：从原始值到安全状态

```mermaid title="图 31-1 传感器故障诊断链"
flowchart LR
  RAW["原始采样"] --> RANGE["范围检查"]
  RANGE --> RATE["变化率检查"]
  RATE --> PLAUS["合理性 / 模型检查"]
  PLAUS --> RED["冗余比较"]
  RED --> DEB["去抖 / 确认"]
  DEB --> DEM["Dem DTC"]
  DEM --> FIM["FiM 功能抑制"]
  FIM --> SAFE["安全状态 / 跛行"]
```

每一层都有代价：范围检查快但覆盖有限；模型/冗余覆盖好但依赖其他信号；去抖增加确认时间。诊断覆盖度（DC）与故障容错时间间隔（FTTI）要一起设计。

### 冗余与共因

- **同质冗余**：两个相同传感器，比较偏差；共因失效（电源、地、ADC、软件）会同时影响两者。
- **异质冗余**：不同原理/不同供电/不同通道，共因风险更低。
- **模型冗余**：用其他信号估计传感器值（如用转速、电流估计位置），不增加硬件但依赖模型精度。

冗余比较的阈值要覆盖传感器公差、安装误差与动态差异；不能把“正常偏差”当成故障。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置要点 |
|---|---|---|
| **Dem** | 事件与 DTC | 去抖、操作周期、快照 |
| **FiM** | 功能许可 | 故障等级与降级策略 |
| **IoHwAb** | 传感器抽象 | 范围、单位、诊断状态 |
| **E2E** | 通信信号保护 | CRC、计数器、超时 |
| **监控 SWC** | 合理性 / 冗余 | 阈值、模型、去抖 |
| **NvM** | 标定/学习值 | 掉电保持、CRC |

对于通过总线传来的传感器信号，还要考虑 E2E 保护、超时与信号质量；本地模拟传感器则由 IoHwAb 与监控 SWC 负责。

:::warning 诊断覆盖度不是 100%
任何诊断都有盲区。安全目标要求的是“在 FTTI 内达到足够的诊断覆盖度”，不是“检测所有故障”。用 FMEA/FTA 识别关键失效模式，再设计检测手段。
:::

## 工程实现与代码/配置示例

下面的例子实现范围、变化率与冗余比较，并用计数器去抖后上报 Dem。阈值与去抖参数必须由安全分析确定。

```c title="SensorMonitor.c · 多级诊断"
#include "Dem.h"

typedef struct {
    uint16 lastValue;
    uint8  failCount;
    uint8  passCount;
} SensorMonitor;

#define SENSOR_MIN      (200U)
#define SENSOR_MAX      (3900U)
#define RATE_MAX        (300U)
#define REDUNDANT_DIFF  (150U)
#define FAIL_THRESHOLD  (3U)
#define PASS_THRESHOLD  (5U)

void SensorMonitor_10ms(SensorMonitor *mon,
                        uint16 primary,
                        uint16 redundant)
{
    boolean fault = FALSE;
    uint16 diff;

    if ((primary < SENSOR_MIN) || (primary > SENSOR_MAX)) {
        fault = TRUE;
    } else if (mon->lastValue > primary) {
        if ((mon->lastValue - primary) > RATE_MAX) fault = TRUE;
    } else if ((primary - mon->lastValue) > RATE_MAX) {
        fault = TRUE;
    }

    diff = (primary > redundant) ? (primary - redundant)
                                 : (redundant - primary);
    if (diff > REDUNDANT_DIFF) {
        fault = TRUE;
    }

    mon->lastValue = primary;

    if (fault) {
        mon->passCount = 0U;
        if (mon->failCount < FAIL_THRESHOLD) mon->failCount++;
        if (mon->failCount >= FAIL_THRESHOLD) {
            (void)Dem_SetEventStatus(DemConf_Event_SensorFault,
                                     DEM_EVENT_STATUS_FAILED);
        }
    } else {
        mon->failCount = 0U;
        if (mon->passCount < PASS_THRESHOLD) mon->passCount++;
        if (mon->passCount >= PASS_THRESHOLD) {
            (void)Dem_SetEventStatus(DemConf_Event_SensorFault,
                                     DEM_EVENT_STATUS_PASSED);
        }
    }
}
```

这段代码演示结构，不包含温度补偿、启动延迟与故障恢复策略；量产需要按安全分析补齐。

## 常见工程陷阱与调试技巧

### 陷阱 1：只做范围检查

卡滞与漂移在范围内，永远不会报故障。增加变化率、模型合理性与冗余比较，覆盖“合理但错误”的失效。

### 陷阱 2：阈值没有覆盖公差与动态

冷启动、温度、安装误差导致正常偏差触发误报。用路谱与故障注入数据设定阈值，区分静态公差与动态差异。

### 陷阱 3：冗余共用电源/地/ADC

共因失效让两路同时错误，比较失效。为冗余通道提供独立供电/地/参考/ADC，或采用异质传感器。

### 陷阱 4：去抖参数与 FTTI 冲突

去抖时间过长，故障确认晚于安全目标允许的时间。根据 FTTI 反推检测与确认时间，必要时用更快的硬件保护补充。

### 陷阱 5：检测到故障但没有安全状态

只报 DTC，控制环继续使用错误值。FiM 抑制功能，应用进入开环/跛行/停机，并确保切换过程无危险动作。

:::tip 用故障注入验证诊断
在台架上模拟开路、短路、卡滞、漂移、噪声与共因失效，验证检测时间、DTC、降级行为与恢复。只做正常工况测试无法证明诊断有效。
:::

## 自检清单

:::qa 传感器卡滞为什么难以用范围检查发现？
卡滞时输出仍在正常范围内，只是不随真实物理量变化。需要变化率、模型合理性、冗余比较或主动激励才能识别。
:::

:::qa 同质冗余与异质冗余的区别是什么？
同质冗余用相同传感器/通道，成本低但共因失效风险高；异质冗余用不同原理、供电或通道，共因风险低但成本与复杂度更高。
:::

:::qa 去抖时间应如何确定？
根据故障容错时间间隔（FTTI）、诊断覆盖度与误报风险确定；确认时间必须小于安全目标允许的响应时间，同时避免瞬时干扰误报。
:::

:::qa 检测到传感器故障后应该做什么？
上报 Dem/DTC，通过 FiM 抑制相关功能，进入定义好的安全状态（开环、跛行、停机），并确保切换过程不会产生危险动作。
:::

:::qa 为什么冗余比较要考虑动态差异？
两个传感器安装位置、响应时间、滤波不同，动态工况下会有正常偏差；阈值过紧会误报，过松会漏报，需用实际数据标定。
:::
