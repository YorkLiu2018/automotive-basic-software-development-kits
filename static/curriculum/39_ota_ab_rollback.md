---
code: P08 · M39
platform: AURIX TC3xx / S32K3 · OTA / UDS 刷写
time: 100–120 min
prereq: 完成 M27 / M37 / M38，理解分区、Flash 与刷写流程
---

OTA 的核心不是“下载一个新版本”，而是“在掉电、校验失败、启动失败时仍能回到可用版本”。A/B 双分区与 Active / Bootable / Success 标志位是实现可回滚升级的标准做法。标志位写错顺序、成功确认太早或回滚条件缺失，都会让一次失败升级变成批量变砖。

## 本模块解决什么问题

- **升级后无法启动**：新镜像损坏/不兼容，没有回滚路径。
- **标志位状态不一致**：Active / Bootable / Success 组合非法，Bootloader 无法决策。
- **掉电导致标志半写**：标志块无冗余/CRC，启动读取失败。
- **成功确认太早**：应用刚启动就标记 Success，后续自检失败无法回滚。
- **回滚循环**：旧版本也失败，系统在 A/B 之间反复重启。

## 原理与机制

### A/B 分区与标志位

```text
Partition A: [Header][Application][Flags?]
Partition B: [Header][Application][Flags?]
Boot flags: Active | Bootable | Success | Version | CRC
```

- **Active**：当前正在运行的分区。
- **Bootable**：Bootloader 允许尝试启动的分区（候选镜像校验通过）。
- **Success**：该分区已通过应用自检并被确认可用。
- **Version / CRC**：防止降级与损坏镜像。

标志通常存放在 NvM/Fee 的冗余块中，带 CRC；写入顺序必须保证掉电后仍能判断“哪个分区可启动”。

```mermaid title="图 39-1 A/B 升级与回滚状态"
stateDiagram-v2
  [*] --> RunningA: A Active + Success
  RunningA --> DownloadB: OTA 下载到 B
  DownloadB --> VerifyB: 校验签名 / CRC
  VerifyB --> BootB: B Bootable = true
  BootB --> RunningB: 启动 + 自检通过
  RunningB --> SuccessB: B Success = true
  BootB --> RollbackA: 启动失败 / 自检失败
  RollbackA --> RunningA: A 仍 Bootable + Success
```

### 升级流程

1. 当前运行 A，下载新镜像到 B。
2. 校验 B 的签名、版本、长度、CRC。
3. 设置 B Bootable，记录尝试次数，复位。
4. Bootloader 优先尝试 Bootable 且非 Active 的分区。
5. 应用启动后执行自检（通信、传感器、执行器、看门狗）。
6. 自检通过后标记 B Success、Active=B，清除 A 的 Bootable（保留回滚窗口）。
7. 若启动失败/自检失败，递增失败计数，回滚到 A。

```mermaid title="图 39-2 OTA 刷写与确认时序"
sequenceDiagram
  participant T as OTA 客户端
  participant E as ECU
  participant B as Bootloader
  T->>E: 0x34 / 0x36 / 0x37 下载到 B
  E->>E: 校验签名 / CRC
  E->>E: B Bootable = true
  E->>B: 复位
  B->>B: 尝试启动 B
  B-->>E: 应用自检
  E->>E: 成功：B Success / Active
  E-->>T: 升级完成
```

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 | 职责 | 配置要点 |
|---|---|---|
| **Bootloader** | 分区选择、跳转、回滚 | 标志读取、尝试计数 |
| **NvM / Fee** | 标志与版本存储 | 冗余、CRC、写顺序 |
| **Dcm / CanTp** | 34–37 刷写 | 会话、安全、块大小 |
| **Csm / HSM** | 签名验证、Secure Boot | 密钥、证书、版本 |
| **Dem / FiM** | 升级失败诊断 | 事件、降级 |
| **OTA 客户端** | 下载、断点续传、确认 | TLS/SecOC、重试 |

AUTOSAR 没有标准“OTA 模块”；升级逻辑通常由 Bootloader + 诊断栈 + OTA 客户端 + 安全启动共同实现。标志位设计属于项目架构，必须文档化并做掉电/回滚测试。

:::warning Success 不是“启动成功”
启动成功只说明镜像能跑；Success 应表示应用自检通过、关键功能可用。过早标记 Success 会关闭回滚窗口。
:::

## 工程实现与代码/配置示例

下面的例子定义 A/B 标志与回滚决策。标志写入必须通过 NvM/Fee 的冗余块，不能直接写裸 Flash。

```c title="OtaFlags.c · A/B 标志与回滚决策"
#include "Std_Types.h"
#include "NvM.h"

typedef struct {
    uint8 active;      /* 0=A, 1=B */
    uint8 bootableA;
    uint8 bootableB;
    uint8 successA;
    uint8 successB;
    uint8 bootAttempts;
    uint32 versionA;
    uint32 versionB;
    uint32 crc;
} OtaFlags;

static OtaFlags g_flags;

Std_ReturnType OtaFlags_Load(void)
{
    return NvM_ReadBlock(NvMConf_Block_OtaFlags, &g_flags);
}

Std_ReturnType OtaFlags_Save(void)
{
    return NvM_WriteBlock(NvMConf_Block_OtaFlags, &g_flags);
}

uint8 OtaFlags_SelectBootPartition(void)
{
    /* 优先尝试非 Active 且 Bootable 的候选分区 */
    if (g_flags.active == 0U) {
        if (g_flags.bootableB && !g_flags.successB &&
            (g_flags.bootAttempts < 3U)) {
            return 1U;
        }
        return 0U;
    }

    if (g_flags.bootableA && !g_flags.successA &&
        (g_flags.bootAttempts < 3U)) {
        return 0U;
    }
    return 1U;
}

void OtaFlags_OnBootFailed(void)
{
    if (g_flags.bootAttempts < 255U) {
        g_flags.bootAttempts++;
    }
    (void)OtaFlags_Save();
}

void OtaFlags_OnSelfTestPassed(uint8 partition)
{
    g_flags.bootAttempts = 0U;
    g_flags.active = partition;

    if (partition == 0U) {
        g_flags.successA = 1U;
    } else {
        g_flags.successB = 1U;
    }
    (void)OtaFlags_Save();
}
```

真实实现还要校验标志 CRC、版本防降级、签名与安全启动链；示例只展示决策骨架。

## 常见工程陷阱与调试技巧

### 陷阱 1：标志写入顺序不安全

先写 Active 再写 Bootable，掉电后可能出现“Active 指向未完成镜像”。用冗余块 + 提交标志/CRC，确保要么旧状态、要么新状态。

### 陷阱 2：Success 标记太早

应用刚启动就标记成功，后续自检失败无法回滚。自检覆盖通信、传感器、执行器、看门狗与关键功能，确认后再写 Success。

### 陷阱 3：回滚循环

A/B 都失败仍反复尝试。限制启动尝试次数，失败后进入安全/刷写模式，并记录 Dem 事件。

### 陷阱 4：版本降级

攻击者或错误包刷入旧版本。校验版本单调性、签名与安全启动策略，拒绝降级（除非明确授权）。

### 陷阱 5：OTA 传输不安全

明文传输、无签名校验，镜像可被篡改。使用 TLS/SecOC、签名、哈希与安全启动链，OTA 客户端也要防重放。

:::tip 做“掉电矩阵”测试
在下载、校验、写标志、启动、自检、确认各个阶段断电，验证每次上电都能回到可用版本。OTA 的可靠性由最坏掉电点决定。
:::

## 自检清单

:::qa Active、Bootable、Success 三个标志分别表示什么？
Active 是当前运行分区；Bootable 表示 Bootloader 允许尝试启动；Success 表示该分区已通过自检并被确认可用。三者共同决定启动与回滚。
:::

:::qa A/B 升级的基本流程是什么？
下载新镜像到非 Active 分区，校验签名/CRC，设置 Bootable，复位尝试启动；应用自检通过后标记 Success/Active，否则回滚到旧分区。
:::

:::qa 为什么 Success 不能在启动瞬间标记？
启动成功不代表功能正常。过早标记会关闭回滚窗口；应等待关键自检（通信、传感器、执行器、看门狗）通过后再标记。
:::

:::qa 如何避免回滚循环？
限制启动尝试次数，记录失败计数与 Dem 事件；超过阈值进入安全/刷写模式，而不是无限在 A/B 之间重启。
:::

:::qa OTA 为什么需要签名与安全启动？
防止镜像被篡改、降级或植入恶意代码。签名验证 + Secure Boot 链 + 安全传输（TLS/SecOC）共同保证升级完整性。
:::
