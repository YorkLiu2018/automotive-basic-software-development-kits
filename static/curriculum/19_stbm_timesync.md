---
code: P03 · M19
platform: AUTOSAR CP R25-11 · AURIX TC3xx / S32K3
time: 80–100 min
prereq: 完成 M13 / M18，了解时钟、分布式系统与时间戳
---

当多个 ECU 需要把传感器事件、控制动作和日志放到同一条时间轴上，本地 GPT 就不够了。StbM 管理“时间基（Time Base）”，把以太网 gPTP 或 CAN 时间同步源转换为本地可用时间，并提供同步状态、速率偏差与用户数据。没有同步状态判断的时间戳，比没有时间戳更危险。

## 本模块解决什么问题

- **各 ECU 时间不一致**：传感器时间戳与执行器日志无法对齐，事故分析失去意义。
- **启动阶段使用未同步时间**：StbM 尚未锁定，代码已把本地时间当成全局时间。
- **速率偏差未补偿**：晶振漂移导致时间逐渐拉开，长时间运行后误差累积。
- **时间域混用**：不同 Time Domain / Time Base 的绝对时间被直接比较。
- **同步丢失未处理**：主时钟失效后仍使用旧时间，系统进入错误的时间基准。

## 原理与机制

### 时间同步链：Grandmaster → StbM → 用户

```mermaid title="图 19-1 时间同步链路"
flowchart LR
  GM["Grandmaster<br/>全局时间源"] --> ETH["EthTSyn / gPTP"]
  GM --> CAN["CanTSyn<br/>CAN 时间同步"]
  ETH --> STBM["StbM<br/>时间基管理"]
  CAN --> STBM
  STBM --> APP["应用 / 日志 / 控制"]
  STBM --> DEM["同步状态 / 诊断"]
```

- **EthTSyn**：基于 IEEE 802.1AS / gPTP 的以太网时间同步。
- **CanTSyn**：通过 CAN 报文传递时间同步信息；具体报文格式与精度受总线负载与晶振影响。
- **StbM**：维护时间基、同步状态、速率偏差、用户数据，向上提供统一时间接口。

### 时间表示与同步状态

StbM 的时间通常包含秒、纳秒与用户数据；同步状态指示当前时间是否可信、是否已同步、是否超时。应用读取时间时必须同时读取状态：

- **同步中 / 已同步**：可用于跨 ECU 时间戳。
- **未同步 / 超时**：只能作为本地相对时间，不能与其他 ECU 比较。
- **速率偏差**：本地时钟相对全局时间的漂移率，可用于补偿或诊断。

```mermaid title="图 19-2 StbM 时间基状态（概念）"
stateDiagram-v2
  [*] --> UNSYNCHRONIZED
  UNSYNCHRONIZED --> SYNCHRONIZED: 收到有效同步
  SYNCHRONIZED --> SYNCHRONIZED: 周期校正
  SYNCHRONIZED --> TIMEOUT: 同步超时
  TIMEOUT --> SYNCHRONIZED: 恢复同步
  TIMEOUT --> UNSYNCHRONIZED: 复位 / 重新初始化
```

### 速率校正与偏移

分布式时钟存在晶振偏差与传播延迟。同步协议会估计偏移与速率偏差；StbM 在两次同步之间用本地时钟推进时间，并按速率偏差做补偿。补偿算法与精度取决于协议、硬件时间戳与总线负载。

CAN 时间同步的精度通常低于以太网 gPTP，适合对时间精度要求不极端的控制与日志场景；高精度场景优先使用硬件时间戳与以太网同步 [待核实具体项目指标]。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 / 概念 | 职责 | 配置关注 |
|---|---|---|
| **StbM** | 时间基、同步状态、速率偏差 | Time Base ID、超时、用户数据 |
| **EthTSyn** | 以太网时间同步 | 时间域、端口角色、硬件时间戳 |
| **CanTSyn** | CAN 时间同步 | 报文 ID、周期、超时、精度 |
| **Os / GPT** | 本地时间源 | 计数精度、溢出、抖动 |
| **Dem** | 同步故障诊断 | 超时、偏差超限 |
| **应用** | 时间戳与调度 | 同步状态判断、时间域一致性 |

R25-11 在 Time Sync over CAN 等方向持续演进；新增模块与 API 以官方 SWS 为准 [待核实]。工程上先固定时间域与精度目标，再选择同步机制，不要反向从“有什么模块”推导需求。

:::warning 时间戳必须带状态
只传时间值不传同步状态，接收方无法判断它是否可信。跨 ECU 的时间戳应同时携带 Time Base、同步状态与用户数据（如时间域标识）。
:::

## 工程实现与代码/配置示例

下面的例子读取时间基并检查同步状态；只有状态可信时才把时间用于跨 ECU 日志。

```c title="Timestamp.c · 读取 StbM 时间与状态"
#include "StbM.h"

typedef struct {
    uint32 seconds;
    uint32 nanoseconds;
    boolean valid;
} AppTimestamp;

Std_ReturnType Timestamp_Get(AppTimestamp *ts)
{
    StbM_TimeStampType timeStamp;
    StbM_UserDataType userData;
    StbM_TimeBaseStatusType status;

    if (ts == NULL_PTR) {
        return E_NOT_OK;
    }

    if (StbM_GetCurrentTime(StbMConf_TimeBase_Global,
                            &timeStamp, &userData) != E_OK) {
        ts->valid = FALSE;
        return E_NOT_OK;
    }

    status = StbM_GetTimeBaseStatus(StbMConf_TimeBase_Global);

    if ((status & STBM_TIMEBASE_STATUS_SYNC_TO_GLOBAL) == 0U) {
        ts->valid = FALSE;
        return E_NOT_OK;
    }

    ts->seconds = timeStamp.secondsHi;
    ts->nanoseconds = timeStamp.nanoseconds;
    ts->valid = TRUE;
    return E_OK;
}
```

状态位名称与结构体字段随 StbM 版本略有差异 [待核实]；关键是“时间 + 状态”一起取，不能只取时间。

## 常见工程陷阱与调试技巧

### 陷阱 1：启动阶段使用未同步时间

StbM 初始化后需要时间锁定；应用在锁定前打的时间戳不可跨 ECU 比较。用同步状态门控，或记录“未同步”标记，后续分析时剔除。

### 陷阱 2：忽略时间域

不同 Time Domain 的绝对时间不能直接比较；跨域转发必须做转换。把 Time Base ID / Domain 写入日志，避免事后混淆。

### 陷阱 3：长时间运行累积漂移

只做一次性偏移校正，不处理速率偏差，时间会逐渐拉开。启用速率补偿并监控偏差；超出阈值上报 Dem。

### 陷阱 4：同步丢失后继续使用旧时间

主时钟失效或总线中断后，StbM 进入超时状态；应用仍按旧时间运行，导致控制/日志错位。超时后切换本地时间并标记不可信。

### 陷阱 5：CAN 时间同步精度不足

高负载 CAN 上，报文抖动与晶振误差会限制同步精度。评估精度目标，必要时改用 Ethernet gPTP 或硬件时间戳；不要把 CAN 同步用于微秒级协同控制。

:::tip 用时间戳验证同步质量
在多个 ECU 上记录同一事件的到达时间，统计偏差分布与漂移趋势。比只看“同步状态位”更能发现实际精度问题。
:::

## 自检清单

:::qa StbM 的职责是什么？
StbM 管理时间基，把 EthTSyn / CanTSyn 等同步源转换为本地时间，维护同步状态、速率偏差与用户数据，并向应用提供统一的时间读取接口。
:::

:::qa 为什么时间戳必须同时携带同步状态？
时间值本身不能说明是否可信；未同步或超时的时间不能用于跨 ECU 比较。同步状态告诉接收方时间是否来自全局时间源、是否在有效窗口内。
:::

:::qa gPTP 与 CAN 时间同步的主要差异是什么？
gPTP 基于以太网与硬件时间戳，通常精度更高；CAN 时间同步受总线负载、报文抖动与晶振影响，精度较低。选择取决于系统的时间精度需求与网络拓扑。
:::

:::qa 速率偏差与偏移有什么区别？
偏移是某一时刻本地时间与全局时间的差值；速率偏差是本地时钟相对全局时间的漂移率。只校正偏移不补偿速率，时间会继续漂移。
:::

:::qa 同步丢失后应用应如何处理？
切换到本地时间并标记不可信，记录 Dem 事件；依赖全局时间的协同功能应降级或暂停，恢复同步后再重新建立时间基准。
:::
