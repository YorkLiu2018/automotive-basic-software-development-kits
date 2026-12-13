---
code: P07 · M34
platform: AURIX TC3xx / S32K3
time: 110–130 min
prereq: 完成 M28 / M32 / M33，理解三相电流、PWM 与角度
---

FOC（Field-Oriented Control）把三相交流量变换到随转子旋转的 d/q 坐标系：d 轴控制励磁，q 轴控制转矩。这样交流电机就像直流电机一样，用两个 PI 环分别控制磁链与转矩。理解 Clarke/Park、SVPWM、环路带宽与采样时序，是让 FOC 从“能转”到“转得稳、效率高”的关键。

## 本模块解决什么问题

- **角度/相序错误**：d/q 轴错位，电流大但不输出转矩，电机发热。
- **电流环 PI 整定不当**：响应慢、超调、啸叫，甚至失稳。
- **采样与 PWM 不同步**：电流环看到纹波/尖峰，转矩脉动。
- **SVPWM 扇区/占空比计算错误**：电压利用率低、波形畸变。
- **死区与采样窗口未补偿**：低速转矩脉动、电流过零畸变。

## 原理与机制

### Clarke → Park → 控制 → 反变换

```mermaid title="图 34-1 FOC 控制框图"
flowchart LR
  IABC["三相电流"] --> CLARKE["Clarke"] --> PARK["Park"] --> PI["d/q 电流 PI"] --> INV["反 Park"] --> SVPWM["SVPWM"] --> MOTOR["电机"]
  MOTOR -.-> IABC
  SPD["速度 / 位置环"] --> PI
```

常用幅值不变变换：

```text
iα = ia
iβ = (ia + 2·ib) / √3

id =  iα·cosθ + iβ·sinθ
iq = -iα·sinθ + iβ·cosθ
```

反变换：

```text
vα = vd·cosθ - vq·sinθ
vβ = vd·sinθ + vq·cosθ
```

不同教材的系数与符号约定可能不同；工程上最重要的是**正方向、角度定义与相序一致**，并用实测验证。

### 环路层级

- **电流环**：最快，通常 10–20 kHz，带宽几百 Hz 到数 kHz。
- **速度环**：较慢，通常 1–5 kHz 或更低，带宽约为电流环的 1/5–1/10。
- **位置环**：更慢，依机械惯量与带宽要求设计。

PI 输出要限幅（电压/电流），并实现抗积分饱和；d/q 轴存在耦合，可在高速时加前馈解耦。

### SVPWM

SVPWM 用六个有效矢量与两个零矢量合成目标电压，母线电压利用率比正弦 PWM 高约 15%。实现步骤：

1. 由 vα/vβ 判断扇区；
2. 计算相邻矢量作用时间；
3. 计算三相占空比；
4. 处理过调制与死区。

```mermaid title="图 34-2 SVPWM 的六个扇区（概念）"
flowchart LR
  V1["V1 (100)"] --- V2["V2 (110)"]
  V2 --- V3["V3 (010)"]
  V3 --- V4["V4 (011)"]
  V4 --- V5["V5 (001)"]
  V5 --- V6["V6 (101)"]
  V6 --- V1
```

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置要点 |
|---|---|---|
| **Pwm** | 三相 PWM / 死区 | 中心对齐、互补、更新时机 |
| **Adc** | 相电流 / 母线电压 | 硬件触发、采样窗口、同步 |
| **Gpt / Os** | 控制周期 | 抖动、优先级、最坏执行时间 |
| **IoHwAb** | 电流/角度/母线抽象 | 单位、标定、诊断 |
| **Cdd** | 预驱/编码器 | 故障、时序 |
| **Dem / FiM** | 过流/过温/位置故障 | 降级与安全状态 |

FOC 通常作为应用 SWC 或复杂驱动实现；关键是控制周期与 ADC/PWM 的时序确定性，而不是把算法放进低优先级任务。

:::warning 角度对齐先于调参
角度偏移、相序、电流极性任一错误，PI 怎么调都不会稳。先做开环 I/f 或拖动，验证 d/q 电流与转矩方向，再闭环调参。
:::

## 工程实现与代码/配置示例

下面的例子实现 Clarke/Park 与一个带限幅的 PI。量产可用定点 Q15 或 float，取决于 MCU 与性能预算。

```c title="Foc.c · Clarke / Park 与电流 PI"
#include "Std_Types.h"
#include <math.h>

typedef struct {
    float kp;
    float ki;
    float integral;
    float outMin;
    float outMax;
} PiController;

static void Pi_Init(PiController *pi, float kp, float ki,
                    float outMin, float outMax)
{
    pi->kp = kp;
    pi->ki = ki;
    pi->integral = 0.0f;
    pi->outMin = outMin;
    pi->outMax = outMax;
}

static float Pi_Update(PiController *pi, float error, float dt)
{
    float out;

    pi->integral += error * dt;
    out = pi->kp * error + pi->ki * pi->integral;

    if (out > pi->outMax) {
        out = pi->outMax;
        pi->integral -= error * dt;   /* 简单抗饱和 */
    } else if (out < pi->outMin) {
        out = pi->outMin;
        pi->integral -= error * dt;
    }

    return out;
}

void Foc_CurrentControl(float ia, float ib, float theta,
                        float idRef, float iqRef,
                        PiController *piD, PiController *piQ,
                        float dt, float *vd, float *vq)
{
    float iAlpha = ia;
    float iBeta = (ia + 2.0f * ib) / 1.7320508f;
    float id = iAlpha * cosf(theta) + iBeta * sinf(theta);
    float iq = -iAlpha * sinf(theta) + iBeta * cosf(theta);

    *vd = Pi_Update(piD, idRef - id, dt);
    *vq = Pi_Update(piQ, iqRef - iq, dt);
}
```

反 Park 与 SVPWM 未展开；实际实现还要处理母线电压归一化、过调制、死区补偿与采样延迟。

## 常见工程陷阱与调试技巧

### 陷阱 1：角度偏移 / 相序错误

电流大、转矩小、电机发热。用开环拖动或反电动势交叉验证角度；确认 Park 正方向与相序一致。

### 陷阱 2：电流环带宽过高

采样延迟、PWM 更新延迟与滤波让相位裕度不足，出现啸叫/失稳。按采样频率与总延迟设计带宽，留足相位裕度。

### 陷阱 3：积分饱和

电压/电流限幅时积分继续累积，退饱和慢，响应超调。实现抗饱和与输出限幅，必要时加前馈。

### 陷阱 4：采样与 PWM 不同步

电流环看到开关纹波，d/q 电流抖动。使用硬件触发在电流平稳区采样，确保 ADC、PWM、控制任务相位固定。

### 陷阱 5：SVPWM 扇区/占空比错误

电压利用率低、波形畸变、过调制异常。用已知 vα/vβ 输入验证扇区与作用时间，检查母线电压归一化与死区。

:::tip 先用电流开环验证坐标变换
给定 vd/vq 或 vα/vβ，观察三相电流与转子响应，确认 Clarke/Park 方向与角度；再闭合电流环。这样能把“变换错误”和“PI 参数问题”分开。
:::

## 自检清单

:::qa Clarke 与 Park 变换分别完成什么？
Clarke 把三相静止坐标变换到两相静止 α/β；Park 把 α/β 变换到随转子旋转的 d/q 坐标。FOC 在 d/q 上分别控制励磁与转矩。
:::

:::qa 电流环、速度环、位置环的带宽如何分配？
电流环最快，速度环约为电流环的 1/5–1/10，位置环更慢。带宽分离保证内环快速跟踪、外环稳定，避免相互耦合振荡。
:::

:::qa SVPWM 相比正弦 PWM 有什么优势？
SVPWM 通过相邻矢量合成，母线电压利用率更高（约高 15%），谐波分布更好；实现需要扇区判断、作用时间与死区处理。
:::

:::qa PI 抗饱和为什么重要？
输出电压/电流限幅时，积分项继续累积会导致退饱和慢、超调大。抗饱和在限幅时停止/回退积分，保证快速恢复。
:::

:::qa 角度与采样延迟对 FOC 有什么影响？
Park 变换依赖准确角度；采样、传输、计算延迟会让电流环看到滞后角度，造成相位误差、转矩脉动甚至失稳。需要同步采样与延迟补偿。
:::
