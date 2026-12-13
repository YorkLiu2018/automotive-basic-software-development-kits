---
code: P05 · M27
platform: ISO 14229-1 · ASAM MCD-2D / ODX · AUTOSAR CP R25-11
time: 100–120 min
prereq: 完成 M23–M26，了解刷写、安全访问与诊断数据库
---

诊断工程不只是“把服务实现出来”，而是把**诊断数据库、ECU 实现、刷写流程与安全策略**做成可追溯的一套。ODX/CDD 描述“诊断仪看到什么”，Dcm 配置决定“ECU 接受什么”，安全访问与刷写前置条件决定“谁在什么条件下能改 ECU”。三者不一致，量产刷写必然出问题。

## 本模块解决什么问题

- **诊断仪与 ECU 不匹配**：ODX/CDD 版本、DID 长度或服务表不一致。
- **安全访问被绕过或锁死**：种子-密钥算法、尝试次数、延迟与 HSM 集成错误。
- **刷写中途失败**：电压、会话、TesterPresent、传输块大小或签名校验不满足。
- **变体编码错误**：车辆配置写入错误 DID，功能与硬件不匹配。
- **刷写后无法回滚**：缺少 A/B 分区或成功标志，故障版本无法恢复（P08 展开）。

## 原理与机制

### 诊断数据库：ODX / CDD

ODX（ISO 22901 / ASAM MCD-2D）描述诊断服务、DID、DTC、例程、通信参数与刷写数据。CDD（CANdela Diagnostic Description）是另一种常见的诊断描述格式。工具链把描述转换为 Dcm/Dem 配置与测试用例。

```mermaid title="图 27-1 诊断数据库到 ECU 的链路"
flowchart LR
  SPEC["诊断规范"] --> DB["ODX / CDD"]
  DB --> CFG["Dcm / Dem 配置"]
  CFG --> ECU["ECU 软件"]
  DB --> TEST["诊断测试用例"]
  ECU --> TEST
```

关键一致性：

- 服务 ID、子功能、会话/安全权限；
- DID 长度、数据类型、读写权限；
- DTC 编号、状态位、快照；
- 例程 ID、输入输出参数；
- 刷写指纹、签名与校验。

### 安全访问 0x27

流程：

1. 诊断仪请求种子（子功能奇数，如 0x01）。
2. ECU 返回随机种子与延迟/尝试次数状态。
3. 诊断仪用共享密钥/算法计算密钥。
4. 发送密钥（子功能偶数，如 0x02）。
5. ECU 校验，成功则解锁；失败返回 NRC 0x35，并累计尝试次数。

安全设计要点：

- 种子必须随机、不可预测；
- 密钥算法与密钥存放在 HSM / 安全库，不在普通 Flash 明文；
- 失败尝试有延迟与次数限制（NRC 0x36/0x37）；
- 不同安全等级对应不同权限，不要用同一密钥打通所有等级；
- 防重放：种子一次性有效，会话超时失效。

### 刷写流程与前置条件

```mermaid title="图 27-2 UDS 刷写典型流程"
sequenceDiagram
  participant T as 诊断仪
  participant E as ECU
  T->>E: 0x10 进入编程会话
  T->>E: 0x27 安全访问
  T->>E: 0x31 擦除 / 准备
  T->>E: 0x34 RequestDownload
  E-->>T: maxNumberOfBlockLength
  T->>E: 0x36 TransferData（多块）
  T->>E: 0x37 RequestTransferExit
  T->>E: 0x31 校验 / 签名
  T->>E: 0x11 复位
```

前置条件通常包括：蓄电池电压、车速为零、发动机/电机状态、诊断会话、安全等级、TesterPresent 保持。任一条件不满足返回 NRC 0x22。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 / 工具 | 职责 | 关键点 |
|---|---|---|
| **Dcm** | 服务、会话、安全、DID/例程 | 服务表、0x27、0x34–0x37 |
| **Dem** | DTC / 快照 | 诊断数据库映射 |
| **NvM / Fee** | 指纹、变体、刷写标志 | 掉电一致性 |
| **Flash / Bootloader** | 擦写、校验、跳转 | P08 展开 |
| **HSM / 安全库** | 密钥、签名、安全启动 | 密钥生命周期 |
| **ODX / CDD 工具** | 数据库生成与测试 | 版本同源 |

诊断数据库、Dcm 配置与测试用例应来自同一版本源；手工同步多个表格是量产诊断事故的高发点。

:::warning 安全访问不是“加密诊断”
0x27 的种子-密钥用于权限控制，不提供通信机密性。敏感数据与刷写包还需要签名、SecOC/TLS 等机制保护；不要把 0x27 当作网络安全的全部。
:::

## 工程实现与代码/配置示例

下面的例子展示安全访问的应用侧骨架：种子生成与密钥校验委托给 HSM / 安全库，ECU 只维护状态与尝试计数。

```c title="SecurityAccess.c · 0x27 应用骨架"
#include "Std_Types.h"
#include "Hsm.h"

extern Std_ReturnType ActuatorConfig_Write(const uint8 *data, uint16 length);

#define SEC_LEVEL_1  (0x01U)

static uint8 g_seed[16];
static uint8 g_seedLength = 0U;
static uint8 g_failedAttempts = 0U;

Std_ReturnType SecurityAccess_RequestSeed(uint8 level,
                                          uint8 *seed,
                                          uint8 *length)
{
    if ((level != SEC_LEVEL_1) || (seed == NULL_PTR) || (length == NULL_PTR)) {
        return E_NOT_OK;
    }

    if (g_failedAttempts >= 3U) {
        return E_NOT_OK;   /* 由 Dcm 映射为 NRC 0x36 / 0x37 */
    }

    if (Hsm_GenerateRandom(g_seed, sizeof(g_seed)) != E_OK) {
        return E_NOT_OK;
    }

    g_seedLength = sizeof(g_seed);
    for (uint8 i = 0U; i < g_seedLength; i++) {
        seed[i] = g_seed[i];
    }
    *length = g_seedLength;
    return E_OK;
}

Std_ReturnType SecurityAccess_VerifyKey(uint8 level,
                                        const uint8 *key,
                                        uint8 keyLength)
{
    Std_ReturnType ret;

    if ((level != SEC_LEVEL_1) || (key == NULL_PTR) ||
        (keyLength == 0U) || (g_seedLength == 0U)) {
        return E_NOT_OK;
    }

    ret = Hsm_VerifyKey(g_seed, g_seedLength,
                        key, keyLength, SEC_LEVEL_1);

    g_seedLength = 0U;   /* 种子一次性使用 */

    if (ret != E_OK) {
        g_failedAttempts++;
        return E_NOT_OK;
    }

    g_failedAttempts = 0U;
    return E_OK;
}
```

真实密钥算法、延迟与次数策略由项目安全规范定义，示例只展示接口与状态管理。

## 常见工程陷阱与调试技巧

### 陷阱 1：ODX / CDD 与 ECU 版本不同步

诊断仪按旧数据库解析新 ECU，DID 长度或 DTC 格式错位。把诊断数据库版本写入 ECU 指纹，刷写前校验；工具链与 ECU 配置同源生成。

### 陷阱 2：种子可预测或密钥硬编码

种子固定、密钥明文存在 Flash，安全访问形同虚设。使用硬件随机数、HSM 安全存储、密钥生命周期管理；做渗透测试验证。

### 陷阱 3：尝试次数 / 延迟未实现

暴力破解密钥没有成本。实现 NRC 0x36/0x37、递增延迟与锁定策略，并确保掉电后计数不丢失。

### 陷阱 4：刷写前置条件不完整

电压不足、车速非零、TesterPresent 超时导致刷写中断。前置条件在 Dcm 服务入口与刷写状态机双重检查，失败返回明确 NRC。

### 陷阱 5：刷写块大小与缓冲不匹配

0x34 返回的 maxNumberOfBlockLength 与实际 CanTp / Flash 缓冲不一致，0x36 传输越界或速度异常。按最坏链路能力协商，不要虚报大块长度。

:::tip 用“诊断矩阵”做回归
把服务 × 会话 × 安全等级 × 前置条件做成矩阵，自动生成测试用例。每次 Dcm/ODX 变更都跑一遍，比手工点诊诊断仪可靠。
:::

## 自检清单

:::qa ODX / CDD 在诊断工程中的作用是什么？
描述诊断服务、DID、DTC、例程、通信参数与刷写信息，供工具生成 ECU 配置与诊断测试用例。它保证诊断仪与 ECU 对服务语义的一致理解。
:::

:::qa 安全访问 0x27 的基本流程是什么？
诊断仪请求种子，ECU 返回随机种子；诊断仪用约定算法/密钥计算密钥并发送；ECU 校验后解锁。失败受尝试次数与延迟限制，种子一次性有效。
:::

:::qa 刷写前通常需要哪些前置条件？
编程会话、安全访问、蓄电池电压、车速为零、车辆状态、TesterPresent 保持、刷写区域未被锁定等。条件不满足应返回明确 NRC，而不是继续执行。
:::

:::qa 0x34 / 0x36 / 0x37 的作用是什么？
0x34 请求下载并协商最大块长度与地址；0x36 传输数据块；0x37 结束传输并触发校验/签名。三者顺序与块大小必须严格匹配。
:::

:::qa 为什么 0x27 不能替代网络安全机制？
0x27 只做诊断权限控制，不保护通信机密性、完整性与 ECU 启动链。刷写包签名、SecOC、Secure Boot、HSM 等仍需独立设计。
:::
