---
code: P04 · M22
platform: AUTOSAR CP R25-11 · CAN / CAN FD · 选择性唤醒收发器
time: 75–95 min
prereq: 完成 M20 / M21，了解 CanNm 报文与收发器低功耗模式
---

整车休眠时，如果任何一个功能需求都把整条 CAN 网络唤醒，暗电流和唤醒延迟都会失控。部分网络（Partial Networking，PN）允许只唤醒与某个功能相关的 ECU 子集，其余节点继续睡眠。PN 的难点不在“打开开关”，而在 PN 信息、过滤器与选择性唤醒收发器三者的一致性。

## 本模块解决什么问题

- **局部功能唤醒整条网络**：一个车门模块的需求唤醒全车 ECU，暗电流超标。
- **PN 过滤器配置错误**：该醒的节点没醒，或无关节点被唤醒。
- **选择性唤醒收发器不匹配**：收发器的唤醒 ID / 数据模式与 CanNm PN 信息不一致。
- **PN 信息位映射混乱**：不同 ECU 对 PN 集群/位的定义不一致。
- **功能安全与 PN 冲突**：安全相关信号所在的节点未醒，功能不可用。

## 原理与机制

### PN 的三个层面

```mermaid title="图 22-1 部分网络的三个层面"
flowchart TB
  APP["功能请求<br/>车门 / 充电 / 诊断"] --> NM["Nm / CanNm<br/>PN 信息"]
  NM --> FILTER["PN 过滤器<br/>CanIf / CanNm"]
  FILTER --> TRX["选择性唤醒收发器"]
  TRX --> BUS["CAN 总线"]
  BUS --> OTHER["其他 ECU<br/>继续睡眠"]
```

1. **功能层**：哪个功能需要哪些 ECU。
2. **协议层**：NM PDU 中携带 PN 信息（PNI），标识需要唤醒的 PN 集群。
3. **硬件层**：选择性唤醒收发器只对特定 CAN ID / 数据模式产生唤醒，其他帧保持睡眠。

### PN 信息与过滤器

PN 信息通常放在 NM PDU 的用户数据区，每个 PN 集群对应一个位。过滤器把接收到的 PN 信息与本地配置比较：

- 本地节点属于该 PN 集群 → 参与网络、保持唤醒；
- 不属于 → 忽略该 PN 请求，继续睡眠；
- 收到无效/不完整 PN 信息 → 按配置决定唤醒或保持睡眠。

PN 集群的位定义、字节序与掩码必须由网络规范统一，不能各 ECU 自行解释。

### 选择性唤醒收发器

选择性唤醒收发器在低功耗模式下仍能监听总线，但只对预配置的唤醒帧（特定 ID、数据模式或 PN 信息）产生唤醒。典型配置包括：

- 唤醒 ID / ID 范围；
- 数据掩码与期望值；
- 唤醒后的模式切换；
- 误唤醒过滤与超时。

收发器能力决定 PN 能做到多细；普通收发器只能“总线有活动就唤醒”，无法实现真正的局部唤醒。

```mermaid title="图 22-2 PN 唤醒与继续睡眠"
sequenceDiagram
  participant A as 请求节点
  participant B as 总线
  participant C as 目标 ECU
  participant D as 无关 ECU
  A->>B: NM 报文 + PN 信息
  B->>C: 选择性唤醒收发器匹配
  C->>C: 唤醒并参与网络
  B-->>D: 不匹配，继续睡眠
```

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 / 配置 | 职责 | 关键点 |
|---|---|---|
| **CanNm PN** | PN 信息打包、过滤器 | PN 集群、掩码、字节序 |
| **CanIf** | PDU 过滤与收发 | PN 过滤模式、Rx PDU |
| **CanTrcv** | 选择性唤醒 | 唤醒帧、模式、误唤醒 |
| **Nm / ComM** | 网络请求 | 功能用户与 PN 请求 |
| **EcuM** | 唤醒验证 | PN 唤醒源识别 |
| **网络规范** | PN 集群定义 | 全车统一位映射 |

PN 过滤器 API 与配置名随 CanNm / CanIf 版本变化 [待核实]。工程上先确认“谁来过滤”（CanIf、CanNm 或收发器），再配置对应的掩码与唤醒帧，避免多层重复过滤导致行为不可预测。

:::warning PN 不是功能安全机制
PN 能降低唤醒范围，但不能保证被唤醒节点一定可用。安全相关功能仍需监控节点状态、通信超时与信号有效性，不能把“收到 PN”当作“功能就绪”。
:::

## 工程实现与代码/配置示例

下面的例子展示功能层请求网络；PN 过滤器与收发器配置由 CanNm / CanIf / CanTrcv 配置完成。

```c title="DoorFunction.c · 车门功能的 PN 网络请求"
#include "Nm.h"
#include "ComM.h"

Std_ReturnType DoorFunction_Activate(void)
{
    /* 功能用户请求通信；PN 信息由 CanNm 配置决定 */
    if (ComM_RequestComMode(ComMConf_User_DoorFunction,
                            COMM_FULL_COMMUNICATION) != E_OK) {
        return E_NOT_OK;
    }

    return Nm_NetworkRequest(NmConf_Network_Can);
}

void DoorFunction_Deactivate(void)
{
    (void)Nm_NetworkRelease(NmConf_Network_Can);
    (void)ComM_ReleaseComMode(ComMConf_User_DoorFunction);
}
```

PN 过滤器配置示意：

```xml title="CanNm PN 过滤器（结构示意）"
<ECUC-CONTAINER-VALUE>
  <SHORT-NAME>CanNmPnFilter_Door</SHORT-NAME>
  <DEFINITION-REF DEST="ECUC-PARAM-CONF-CONTAINER-DEF">
    /AUTOSAR/EcucDefs/CanNm/CanNmPnFilter
  </DEFINITION-REF>
  <PARAMETER-VALUES>
    <ECUC-NUMERICAL-PARAM-VALUE>
      <DEFINITION-REF DEST="ECUC-INTEGER-PARAM-DEF">
        /AUTOSAR/EcucDefs/CanNm/CanNmPnFilter/CanNmPnFilterMaskByte
      </DEFINITION-REF>
      <VALUE>0x01</VALUE>
    </ECUC-NUMERICAL-PARAM-VALUE>
  </PARAMETER-VALUES>
</ECUC-CONTAINER-VALUE>
```

## 常见工程陷阱与调试技巧

### 陷阱 1：PN 过滤过宽

过滤器把无关 PN 请求也放行，节点仍被唤醒。逐位核对 PN 集群定义与掩码，确认“本地属于哪个集群、哪些位必须匹配”。

### 陷阱 2：PN 过滤过窄

关键功能的 PN 位未包含，目标节点不醒。用网络规范与功能矩阵反查 PN 位，做唤醒矩阵测试，覆盖每个功能。

### 陷阱 3：收发器唤醒帧与 PN 信息不一致

CanNm 认为应该唤醒，但收发器不认这些帧；或收发器被更宽的帧唤醒。核对 ID、数据掩码、期望值与收发器模式。

### 陷阱 4：多层过滤责任不清

CanIf、CanNm、收发器都配置了过滤，行为叠加后不可预测。明确唯一责任层，其他层保持透明；在配置文档中记录。

### 陷阱 5：PN 与安全功能边界

安全相关功能依赖的节点未醒或通信超时，功能仍被请求。加入节点状态与信号有效性检查，PN 只作为唤醒优化，不作为安全保证。

:::tip 做一张“功能 × ECU × PN 位”矩阵
把每个功能需要的 ECU、对应的 PN 集群/位、收发器唤醒帧列成矩阵，逐项测试。比逐个 ECU 看配置更容易发现漏配和误配。
:::

## 自检清单

:::qa 部分网络（PN）解决什么问题？
在整车休眠时只唤醒与某个功能相关的 ECU 子集，其余节点继续睡眠，从而降低暗电流与唤醒延迟，避免“一个功能唤醒全车”。
:::

:::qa PN 信息通常放在哪里？如何标识需要唤醒的节点？
通常放在 NM PDU 的用户数据区，每个 PN 集群对应一个位；节点根据自身所属集群与过滤器掩码判断是否参与网络。具体位定义由网络规范统一。
:::

:::qa 选择性唤醒收发器与普通收发器有什么区别？
选择性唤醒收发器在低功耗模式下仍能监听总线，但只对预配置的唤醒帧/数据模式产生唤醒；普通收发器通常只要有总线活动就唤醒，无法实现局部唤醒。
:::

:::qa 为什么 PN 不能替代功能安全机制？
PN 只优化唤醒范围，不能保证被唤醒节点功能正常、信号有效或通信及时。安全相关功能仍需节点监控、通信超时与信号合理性检查。
:::

:::qa 如何验证 PN 配置正确？
建立“功能 × ECU × PN 位 × 唤醒帧”矩阵，逐功能测试哪些 ECU 被唤醒、哪些保持睡眠；同时检查误唤醒、唤醒时间与暗电流。
:::
