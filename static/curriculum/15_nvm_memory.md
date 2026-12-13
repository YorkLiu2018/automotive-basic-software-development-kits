---
code: P03 · M15
platform: AUTOSAR CP R25-11 · AURIX TC3xx / S32K3
time: 90–110 min
prereq: 完成 Part 1 Flash 基础，了解 CRC、掉电与写放大
---

NvM 是 ECU 的“长期记忆”：标定参数、故障快照、学习值、配置变体都在这里。它看似只是读写块，实际要处理异步写、掉电一致性、CRC 保护、冗余与 Flash 寿命。NvM 配置不当的典型后果是“冷启动偶发恢复默认值”或“产线写入后读回不一致”。

## 本模块解决什么问题

- **掉电后数据丢失 / 损坏**：写过程中断电，块处于半写状态，启动读取失败。
- **块长度与数据不一致**：应用结构体与 NvM 块长度、对齐、CRC 不匹配。
- **写放大与寿命**：高频写同一块，Flash 擦写次数快速耗尽。
- **启动恢复顺序错误**：NvM_ReadAll 未完成，应用就读写依赖数据。
- **冗余块切换异常**：主块损坏后没有正确回退到备份块。

## 原理与机制

### 存储层次：NvM → MemIf → Fee/Ea → Fls

```mermaid title="图 15-1 NvM 存储栈"
flowchart TB
  APP["应用 / BSW"] --> NVM["NvM"]
  NVM --> MEMIF["MemIf"]
  MEMIF --> FEE["Fee<br/>Flash EEPROM 模拟"]
  MEMIF --> EA["Ea<br/>EEPROM 抽象"]
  FEE --> FLS["Fls"]
  EA --> EEP["内部 / 外部 EEPROM"]
  FLS --> FLASH["Data Flash"]
```

- **NvM**：块管理、CRC、冗余、读写请求、启动恢复。
- **MemIf**：统一 Fee / Ea 访问。
- **Fee**：在 Data Flash 上模拟 EEPROM，负责擦写平衡、页管理、掉电恢复。
- **Ea**：直接访问 EEPROM（若有）。
- **Fls**：Flash 擦写驱动。

### 块类型与写策略

| 类型 | 特点 | 适用 |
|---|---|---|
| Native | 单份存储 | 一般参数 |
| Redundant | 主 + 备，读时回退 | 关键配置 |
| Dataset | 多份数据集可选 | 多标定/多车型 |
| ROM | 只读默认值 | 出厂参数 |
| RAM | 仅内存镜像 | 临时数据 |

写请求可以是立即写、正常写（在 NvM_MainFunction 中排队）、关机写。关键数据通常选择冗余 + CRC + 关机写，但关机写必须保证电源保持时间足够，否则写到一半掉电更危险。

```mermaid title="图 15-2 一次 NvM 写入的时序"
sequenceDiagram
  participant A as 应用
  participant N as NvM
  participant M as MemIf
  participant F as Fee / Fls
  A->>N: NvM_WriteBlock
  N->>N: 拷贝 RAM 镜像 / 计算 CRC
  N->>M: 写入请求
  M->>F: 擦除 / 编程
  F-->>M: 完成 / 失败
  M-->>N: 结果
  N-->>A: 写完成回调
```

### CRC、冗余与掉电一致性

NvM 可以对块计算 CRC，读取时校验；冗余块提供主备回退。掉电一致性依赖：

- 写入顺序：先写数据，再写状态/CRC，最后提交；
- Fee 的页切换与恢复日志；
- 启动时识别“半写块”并回退；
- 电源保持时间与电压监控。

不要假设“Flash 写是原子的”。一次块写可能跨多个页，任何时刻掉电都可能留下不一致状态。

## AUTOSAR / 标准中的对应模块与配置要点

| 配置项 | 说明 | 工程建议 |
|---|---|---|
| Block ID / 长度 | 与 RAM 结构体严格一致 | 用 `sizeof` 和静态断言校验 |
| CRC 类型 | CRC8/16/32 | 关键块启用，覆盖完整数据 |
| Redundant | 主备块 | 关键配置启用 |
| Write Block Once | 只写一次 | 产线序列号/密钥 |
| Immediate / Shutdown | 写时机 | 关键数据评估掉电窗口 |
| NvM_ReadAll | 启动恢复 | 在依赖数据的任务前完成 |

NvM 的启动读取通常由 EcuM / BswM 在初始化阶段触发。应用应等待 `NvM_ReadAll` 完成或使用 NvM 状态回调，不能假设“初始化函数返回就已读完”。

:::warning 写寿命不是无限
Data Flash 的擦写次数有限，Fee 通过磨损均衡延长寿命，但高频写同一逻辑块仍会加速消耗。先降频、合并写、缓存，再考虑扩容。
:::

## 工程实现与代码/配置示例

下面的例子读取一个标定块，校验长度并处理默认值；写入使用异步接口，由 NvM 主函数完成。

```c title="CalibrationStore.c · NvM 读写"
#include "NvM.h"

extern void CalibrationStore_LoadDefaults(void);

typedef struct {
    uint16 kp;
    uint16 ki;
    uint16 kd;
    uint32 crc;
} CalibData;

static CalibData g_calib;

Std_ReturnType CalibrationStore_Load(void)
{
    Std_ReturnType ret;

    ret = NvM_ReadBlock(NvMConf_Block_Calibration, &g_calib);
    if (ret != E_OK) {
        CalibrationStore_LoadDefaults();
        return E_NOT_OK;
    }

    /* NvM 已完成 CRC 校验；这里做业务范围检查 */
    if ((g_calib.kp == 0U) || (g_calib.ki == 0U)) {
        CalibrationStore_LoadDefaults();
        return E_NOT_OK;
    }

    return E_OK;
}

Std_ReturnType CalibrationStore_Save(void)
{
    return NvM_WriteBlock(NvMConf_Block_Calibration, &g_calib);
}
```

长度校验可在编译期完成：

```c title="CalibrationStore.c · 静态长度检查"
_Static_assert(sizeof(CalibData) == NVM_CALIB_BLOCK_LENGTH,
               "CalibData size mismatch with NvM block length");
```

## 常见工程陷阱与调试技巧

### 陷阱 1：结构体长度 / 对齐与块配置不一致

编译器填充、类型宽度变化会让 `sizeof` 与配置长度不一致，NvM 写入越界或读取错位。使用固定宽度类型、显式填充、静态断言，并在配置评审中核对。

### 陷阱 2：关机写没有电源保持

点火关闭后立即掉电，关机写未完成。评估电源保持时间、写块大小与 Fee 擦除时间；关键数据改用冗余 + 双缓冲，或提前在运行中写。

### 陷阱 3：高频写同一块

每次控制周期都写学习值，Flash 寿命迅速下降。改为条件写、周期写、变化量阈值写，或先在 RAM 中累积。

### 陷阱 4：启动读取未完成就使用数据

应用任务在 NvM_ReadAll 完成前读取标定，拿到默认值或旧值。用 NvM 状态 / 回调同步启动顺序，或在 BswM 规则中等待存储就绪。

### 陷阱 5：CRC 覆盖范围错误

CRC 只算了部分字段，或包含未初始化的填充字节，导致校验随机失败。CRC 范围与块长度、初始化规则必须明确并固定。

:::tip 记录 NvM 错误状态
`NvM_GetErrorStatus` 能区分读失败、写失败、CRC 错误、冗余回退。把错误状态写入启动日志或 DTC 快照，比只看到“恢复默认值”更有价值。
:::

## 自检清单

:::qa NvM、Fee、Fls 的分工是什么？
NvM 管理块、CRC、冗余与读写请求；Fee 在 Data Flash 上模拟 EEPROM，负责擦写平衡与掉电恢复；Fls 执行具体 Flash 擦写。MemIf 提供统一访问接口。
:::

:::qa 为什么 NvM 写不是原子的？
一个块可能跨多个 Flash 页，擦除与编程分多步完成；任何时刻掉电都可能留下半写状态。NvM/Fee 通过写入顺序、状态标志、冗余与恢复日志保证一致性。
:::

:::qa 冗余块的作用是什么？
主块损坏或 CRC 失败时，可从备份块恢复，提高关键配置的可用性。冗余不能替代 CRC 与掉电保护，只是提高容错能力。
:::

:::qa 如何降低 NvM 写对 Flash 寿命的影响？
降低写频率、合并写、设置变化阈值、使用磨损均衡（Fee）、避免无意义重复写；关键数据与高频数据分开管理。
:::

:::qa 启动时应用何时可以安全读取 NvM 数据？
在 NvM_ReadAll 完成且块状态有效之后。通过 NvM 回调、状态查询或 BswM 规则同步启动顺序，不能假设初始化函数返回即完成读取。
:::
