---
code: P05 · M26
platform: ISO 15031-5 / SAE J1979 · CAN
time: 80–100 min
prereq: 完成 M23 / M24，了解排放法规与 DTC
---

OBD（On-Board Diagnostics）与 UDS 经常被混为一谈：两者都跑在 CAN 上，都能读故障码，但服务语义、DTC 格式、法规要求与寻址方式不同。OBD 面向排放法规与通用诊断仪，强调标准化 PID、就绪状态、MIL 与永久 DTC；UDS 面向工程维修与刷写。二者可以共存，但不能互相替代。

## 本模块解决什么问题

- **通用诊断仪读不到数据**：OBD CAN ID、寻址或 PID 支持位图配置错误。
- **DTC 格式不兼容**：把 UDS 3 字节 DTC 直接当 OBD 2 字节 DTC 返回。
- **MIL / 就绪状态不符合法规**：故障确认、清除、驾驶循环与就绪监测逻辑错误。
- **OBD 与 UDS 服务冲突**：同一 ECU 上两种诊断的服务号、会话与寻址混用。
- **永久 DTC 无法清除**：不符合法规对 permanent DTC 的清除条件。

## 原理与机制

### OBD 服务模式与 PID

OBD 使用服务号 0x01–0x0A（SAE J1979 / ISO 15031-5），常用模式：

| 模式 | 功能 | 典型 PID / 内容 |
|---|---|---|
| 0x01 | 当前动力总成数据 | 0x0C 转速、0x0D 车速、0x05 冷却液温度 |
| 0x02 | 冻结帧数据 | 与 DTC 关联的环境数据 |
| 0x03 | 已存储 DTC | 2 字节 DTC 列表 |
| 0x04 | 清除 DTC / MIL | 清除排放相关诊断信息 |
| 0x05 | 氧传感器监测 | 氧传感器测试结果 |
| 0x06 | 车载监测测试结果 | 监测项与限值 |
| 0x07 | 待定 DTC | pending DTC |
| 0x08 | 车载系统控制 | 执行器测试 |
| 0x09 | 车辆信息 | VIN、校准 ID 等 |
| 0x0A | 永久 DTC | 法规要求的永久故障码 |

PID 数据格式与缩放由标准定义，例如转速通常为 2 字节、分辨率 0.25 rpm；车速 1 字节、km/h；冷却液温度偏移 −40 °C。具体 PID 支持集由车型与法规决定。

### OBD DTC 与 UDS DTC 的差异

OBD DTC 为 2 字节，首字节高 2 位表示系统（P/C/B/U），其余位组合成 4 位数字；UDS DTC 通常为 3 字节，格式由 ISO 14229-1 定义。两者不能直接互换，需要映射表。

```text title="OBD DTC 编码（概念）"
Byte 1: [P/C/B/U 2 bit][数字 2 bit][数字 2 bit][数字 2 bit]
Byte 2: [数字 2 bit][数字 2 bit][数字 2 bit][数字 2 bit]
示例：P0301 → 气缸 1 失火
```

### MIL、就绪状态与冻结帧

- **MIL**：故障灯，由排放相关 DTC 确认后点亮；清除条件受法规约束。
- **Readiness**：各排放监测项（催化器、氧传感器、EVAP 等）在本驾驶循环/自上次清除后是否完成。
- **Freeze Frame**：DTC 首次确认时的环境数据，用于复现。
- **Permanent DTC**：清除后仍保留，直到相关监测完成并通过，防止清除后立即通过检测。

### 与 UDS 共存

典型共存方式：

- 同一 CAN 总线上，OBD 使用 0x7DF 功能请求 / 0x7E8–0x7EF 响应；UDS 使用另一组物理/功能 ID。
- ECU 内部同时实现 OBD 服务与 UDS Dcm 服务，共享 Dem 数据源，但服务表与 DTC 格式分别映射。
- 诊断仪根据 ID 与服务号区分两套协议；ECU 不能把 OBD 请求路由到 UDS 服务表。

```mermaid title="图 26-1 OBD 与 UDS 在同一 ECU 上共存"
flowchart TB
  OBDT["OBD 诊断仪<br/>0x7DF"] --> OBD["OBD 服务处理<br/>0x01–0x0A"]
  UDST["UDS 诊断仪<br/>物理 ID"] --> DCM["Dcm<br/>UDS 服务"]
  OBD --> DEM["Dem / 排放监测"]
  DCM --> DEM
  DEM --> DTC["DTC 存储 / 快照"]
```

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置要点 |
|---|---|---|
| **Dcm** | UDS 服务 | 服务表、DID、会话 |
| **Dem** | DTC / 事件 | OBD DTC 映射、状态位、冻结帧 |
| **CanTp / PduR** | 诊断传输 | OBD 与 UDS 的 CAN ID / 寻址 |
| **CanIf / Can** | 报文收发 | 0x7DF / 0x7E8 等 ID |
| **应用监测** | 排放监测 | 就绪状态、MIL、驾驶循环 |
| **NvM** | 永久 DTC / 冻结帧 | 掉电保持 |

AUTOSAR 并不自动实现完整 OBD 法规逻辑：Dcm/Dem 提供基础能力，OBD 服务映射、PID、就绪状态与 MIL 策略通常由项目 OBD 组件或供应商包实现 [待核实具体方案]。

:::warning OBD 是法规接口
OBD 的 PID 支持、就绪状态、MIL 与永久 DTC 行为受排放法规约束，不能按“工程方便”随意裁剪。变更前确认目标市场法规与认证要求。
:::

## 工程实现与代码/配置示例

下面的例子是一个 OBD PID 处理骨架，展示常见 PID 的缩放与返回长度。实际支持集与编码以法规和项目规范为准。

```c title="ObdPid.c · 常用 PID 处理"
#include "Std_Types.h"

uint8 ObdPid_Read(uint8 pid, uint8 *data, uint8 *length)
{
    if ((data == NULL_PTR) || (length == NULL_PTR)) {
        return 0U;
    }

    switch (pid) {
    case 0x05:   /* 冷却液温度：°C = A - 40 */
        data[0] = (uint8)(Obd_GetCoolantTempC() + 40);
        *length = 1U;
        return 1U;

    case 0x0C: { /* 转速：rpm = ((A*256)+B)/4 */
        uint16 rpm = Obd_GetEngineRpm();
        data[0] = (uint8)(rpm >> 6);
        data[1] = (uint8)(rpm << 2);
        *length = 2U;
        return 1U;
    }

    case 0x0D:   /* 车速：km/h */
        data[0] = (uint8)Obd_GetVehicleSpeed();
        *length = 1U;
        return 1U;

    default:
        return 0U;   /* 不支持的 PID */
    }
}
```

注意 PID 0x0C 的位运算只是示意：实际应按标准公式 `rpm = (A*256 + B)/4` 反算 A/B，确保缩放正确。

## 常见工程陷阱与调试技巧

### 陷阱 1：DTC 格式混用

把 UDS 3 字节 DTC 直接返回给 OBD 模式 0x03，诊断仪解析出错误码。建立 UDS ↔ OBD DTC 映射表，分别按各自格式返回。

### 陷阱 2：PID 缩放错误

转速、温度、压力的缩放与偏移不同，单位与字节序也需匹配。用标准公式与已知工况核对，做 PID 回归测试。

### 陷阱 3：MIL / 就绪状态逻辑不符合法规

故障确认、清除、驾驶循环、监测完成条件必须按法规实现。不要用 UDS 的 DTC 状态位直接替代 OBD readiness。

### 陷阱 4：OBD 与 UDS 寻址冲突

同一 CAN ID 同时被两套服务使用，或功能寻址广播导致多 ECU 响应。明确 ID 分配与 PduR 路由，刷写用 UDS 物理寻址。

### 陷阱 5：永久 DTC 清除条件错误

永久 DTC 不能像普通 DTC 一样被 0x04 立即清除；必须满足法规规定的监测完成与通过条件。实现前核对目标市场要求。

:::tip 用通用 OBD 诊断仪做黑盒验证
除了自研工具，用通用 OBD 扫描仪验证 PID、就绪状态、MIL 与 DTC 读取，能发现内部工具遗漏的兼容性问题。
:::

## 自检清单

:::qa OBD 与 UDS 的服务集主要差异是什么？
OBD 使用 0x01–0x0A 模式与 PID，面向排放法规与通用诊断仪；UDS 使用 0x10–0x3E 等服务与 DID/例程，面向维修、标定与刷写。两者 DTC 格式与寻址也不同。
:::

:::qa OBD DTC 与 UDS DTC 的格式差异是什么？
OBD DTC 通常为 2 字节，首字节含系统类型（P/C/B/U）与数字位；UDS DTC 通常为 3 字节，按 ISO 14229-1 编码。两者需要映射，不能直接互换。
:::

:::qa MIL 与就绪状态分别表示什么？
MIL 是故障指示灯，排放相关 DTC 确认后点亮；就绪状态表示各排放监测项是否在驾驶循环中完成。二者受法规约束，不能随意裁剪。
:::

:::qa OBD 与 UDS 如何在同一 ECU 上共存？
通过不同的 CAN ID / 寻址与服务表区分：OBD 请求路由到 OBD 服务处理，UDS 请求路由到 Dcm；共享 Dem 数据源，但 DTC 格式与法规逻辑分别实现。
:::

:::qa 永久 DTC 为什么不能立即清除？
永久 DTC 用于防止清除故障码后立即通过排放检测。必须满足法规规定的监测完成与通过条件才能清除，普通 0x04/0x14 不能直接删除。
:::
