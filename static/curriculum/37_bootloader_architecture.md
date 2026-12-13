---
code: P08 · M37
platform: AURIX TC3xx / S32K3
time: 90–110 min
prereq: 完成 M01 / M27，了解复位、向量表、Flash 与 UDS 刷写
---

Bootloader 是 ECU 的“安装与救援程序”：它决定上电后跳应用还是留在刷写模式，负责擦写 Flash、校验镜像、处理回滚。Bootloader 设计不好，轻则刷写失败，重则整车“变砖”。理解 PBL/SBL、分区、向量表与跳转条件，是 OTA 与诊断刷写的基础。

## 本模块解决什么问题

- **上电不跳应用**：应用标志、校验或向量表配置错误，ECU 停在 Bootloader。
- **刷写后跳转失败**：向量表偏移、栈指针、时钟/中断状态未正确设置。
- **应用被误擦除**：分区边界或擦除范围错误，Bootloader 自身被破坏。
- **刷写中断变砖**：没有备份分区或恢复机制，掉电后无法启动。
- **安全启动缺失**：未校验签名，恶意/损坏镜像可运行。

## 原理与机制

### PBL 与 SBL

- **PBL（Primary Bootloader）**：固化在受保护 Flash/ROM，负责最基础的启动、通信与 SBL 下载。
- **SBL（Secondary Bootloader）**：可更新的刷写程序，通常由 PBL 加载，负责应用擦写与校验。
- **Application**：业务软件。

```mermaid title="图 37-1 Flash 分区与启动选择"
flowchart TB
  PBL["PBL<br/>受保护"] --> DEC{"应用有效?"}
  DEC -- 是 --> APP["Application<br/>Active 分区"]
  DEC -- 否 --> SBL["SBL / 刷写模式"]
  SBL --> FLASH["擦写 / 校验"]
  FLASH --> APP
  APP --> FLAGS["Active / Bootable / Success"]
  FLAGS --> DEC
```

### 启动决策

上电后 Bootloader 检查：

- 应用区是否有有效镜像（魔数、长度、CRC/签名）；
- 分区标志（Active / Bootable / Success）；
- 是否有刷写请求（诊断会话、引脚、CAN 报文）；
- 复位原因（看门狗/软件复位是否触发恢复）。

只有全部条件满足才跳转应用；否则留在 Bootloader 或尝试备份分区。

### 跳转与向量表

跳转前要：

1. 关闭中断/看门狗（按芯片要求）；
2. 设置应用栈指针；
3. 设置向量表基址（VTOR 或芯片等价寄存器）；
4. 跳转到应用复位向量；
5. 确保时钟/外设状态符合应用假设。

不同芯片的向量表重映射方式不同；AURIX 与 S32K3 的实现差异必须在启动代码中处理 [待核实具体寄存器]。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置要点 |
|---|---|---|
| **Fls / Fee** | Flash 擦写 | 页/扇区、对齐、ECC |
| **Dcm / CanTp** | 刷写服务 | 0x34–0x37、编程会话 |
| **EcuM / BswM** | 启动/复位 | 复位原因、模式 |
| **NvM** | 分区标志 | 冗余、CRC |
| **Csm / HSM** | 签名/校验 | 安全启动、密钥 |
| **Wdg** | 刷写期间看门狗 | 超时、喂狗策略 |

Bootloader 通常是一个独立工程，复用 MCAL 与通信栈，但不一定运行完整 AUTOSAR 应用。刷写期间要确保看门狗、通信超时与电源保持可控。

:::warning Bootloader 是安全关键组件
Bootloader 被破坏会导致 ECU 无法恢复。它应放在受保护区域，刷写范围严格限制，启动校验与安全启动链必须覆盖 PBL/SBL/Application。
:::

## 工程实现与代码/配置示例

下面的例子展示应用有效性检查与跳转骨架。实际跳转需要芯片特定的向量表/栈设置。

```c title="BootManager.c · 应用有效性检查"
#include "Std_Types.h"

typedef struct {
    uint32 magic;
    uint32 length;
    uint32 crc;
    uint32 version;
} AppHeader;

#define APP_MAGIC  (0x41505031U)   /* "APP1" */

boolean BootManager_IsAppValid(const AppHeader *header, uint32 crcCalc)
{
    if (header == NULL_PTR) {
        return FALSE;
    }
    if (header->magic != APP_MAGIC) {
        return FALSE;
    }
    if ((header->length == 0U) || (header->length > APP_MAX_SIZE)) {
        return FALSE;
    }
    if (header->crc != crcCalc) {
        return FALSE;
    }
    return TRUE;
}

void BootManager_JumpToApp(uint32 appVector)
{
    typedef void (*AppEntry)(void);
    AppEntry entry = (AppEntry)appVector;

    /* 关中断、停看门狗、设置向量表/栈由芯片启动代码完成 */
    entry();
}
```

真实工程不要直接从任意地址跳转；向量表、栈指针、MPU 与时钟状态必须按芯片手册设置。

## 常见工程陷阱与调试技巧

### 陷阱 1：向量表未重映射

应用中断跳到 Bootloader 的向量表，行为异常。跳转前设置 VTOR/向量表基址，并在应用启动代码中确认。

### 陷阱 2：应用有效性判断缺失

空 Flash、半写镜像或错误版本被当成有效应用。校验魔数、长度、CRC/签名与版本，失败进入刷写/备份分区。

### 陷阱 3：Bootloader 被擦除

分区边界计算错误或刷写范围包含 PBL。用链接脚本与刷写地址双重校验，PBL 区域写保护。

### 陷阱 4：刷写期间看门狗复位

擦除/编程时间长，看门狗超时导致刷写中断。刷写期间按芯片要求喂狗或切换窗口，但要保证故障时能退出。

### 陷阱 5：跳转前未清理外设/中断

Bootloader 使用的外设、中断、DMA 未关闭，应用启动后异常。跳转前复位/关闭相关外设，确保应用从干净状态开始。

:::tip 先做“空片启动”测试
擦除应用区后上电，确认 Bootloader 能进入刷写模式并完成一次完整刷写；再做掉电、错误镜像、错误签名测试。比只测正常刷写更能发现问题。
:::

## 自检清单

:::qa PBL、SBL 与 Application 的分工是什么？
PBL 是受保护的基础启动/刷写入口；SBL 是可更新的刷写程序，负责应用擦写与校验；Application 是业务软件。PBL 通常不参与日常刷写细节。
:::

:::qa Bootloader 上电后如何决定跳应用还是刷写？
检查应用镜像有效性（魔数、长度、CRC/签名）、分区标志（Active/Bootable/Success）、刷写请求与复位原因；全部满足才跳转。
:::

:::qa 跳转应用前需要设置哪些关键状态？
关闭中断/看门狗、设置应用栈指针、重映射向量表、确认时钟/外设状态；不同芯片的具体寄存器不同。
:::

:::qa 为什么 Bootloader 要放在受保护区域？
防止应用刷写或误擦除破坏 Bootloader，导致 ECU 无法恢复。分区边界、写保护与安全启动链要共同保证。
:::

:::qa 如何验证 Bootloader 的可靠性？
空片启动、正常刷写、掉电中断、错误镜像、错误签名、回滚、重复刷写与看门狗场景；覆盖所有恢复路径。
:::
