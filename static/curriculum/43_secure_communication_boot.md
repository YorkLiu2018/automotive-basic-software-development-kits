---
code: P09 · M43
platform: AUTOSAR CP R25-11 · HSM / SHE · ISO/SAE 21434
time: 110–130 min
prereq: 完成 M42，了解 CMAC、哈希、签名与安全启动
---

网络安全控制最终要落到四个关键面：**SecOC** 保护车载报文完整性与新鲜性，**HSM** 提供密钥与密码运算的可信执行环境，**Secure Boot** 保证启动链未被篡改，**IDS** 在运行时发现异常并上报。四者不是孤立功能，而是一条从密钥、启动、通信到监控的防御链。

## 本模块解决什么问题

- **报文被伪造/重放**：没有 SecOC 或新鲜性设计，攻击者可重放合法报文。
- **密钥明文存储**：密钥在普通 Flash/代码中，逆向即可提取。
- **启动链被篡改**：Bootloader/应用未签名校验，恶意固件可运行。
- **SecOC 性能拖垮总线**：CMAC 计算/截断/新鲜性管理不当，延迟与负载超标。
- **IDS 误报/漏报**：规则与阈值不合理，安全事件无人处理。

## 原理与机制

### SecOC：完整性与新鲜性

SecOC 在 PDU 中附加**新鲜性值（Freshness Value）**与**认证器（Authenticator）**，接收方验证后才能交给上层。典型结构：

```text
| 原始 PDU 数据 | Freshness Value（截断） | Authenticator（截断 CMAC） |
```

- **认证器**：对数据 + 新鲜性 + 密钥计算 CMAC，按配置截断以控制带宽。
- **新鲜性**：计数器/时间戳，防止重放；收发双方维护同步状态。
- **密钥**：对称密钥存放在 HSM/安全存储，按 ECU/报文分组管理。
- **权衡**：截断越短带宽越省，但伪造概率越高；新鲜性同步失败会导致验证失败。

```mermaid title="图 43-1 SecOC 在通信栈中的位置"
flowchart LR
  APP["应用 / Com"] --> SECOC["SecOC<br/>认证 / 验证"]
  SECOC --> PDUR["PduR"]
  PDUR --> CANIF["CanIf"]
  CANIF --> BUS["总线"]
  SECOC --> CSM["Csm / HSM<br/>CMAC / 密钥"]
  SECOC --> FVM["Freshness Manager"]
```

### HSM 与密钥生命周期

HSM（硬件安全模块）提供：

- 安全密钥存储与访问控制；
- 密码算法加速（AES、SHA、ECC/RSA）；
- 安全启动与调试保护；
- 与主核的受控通信接口。

密钥生命周期包括生成、注入、使用、轮换、撤销、销毁。产线注入要防泄露，售后更换要有授权流程；密钥不能出现在普通日志/诊断读数中。

### Secure Boot：启动链信任

```mermaid title="图 43-2 Secure Boot 信任链"
flowchart LR
  ROM["Boot ROM<br/>根信任"] --> PBL["PBL<br/>签名校验"]
  PBL --> SBL["SBL<br/>签名校验"]
  SBL --> APP["Application<br/>签名校验"]
  APP --> RUN["运行"]
  ROM -.-> OTP["根密钥 / 哈希<br/>OTP / HSM"]
```

每一级校验下一级的签名/哈希，根密钥固定在 OTP/HSM。校验失败进入恢复/刷写模式，不能跳转到未验证镜像。回滚保护防止降级到有漏洞的旧版本。

### IDS：运行时监控

IDS 采集安全事件（异常诊断、非法报文、资源异常、登录失败），按规则聚合/告警，上报 IdsM / 整车 SOC。IDS 不是防火墙，不能阻止攻击，但能缩短发现与响应时间。

## AUTOSAR / 标准中的对应模块与配置要点

| 模块 / 机制 | 职责 | 配置要点 |
|---|---|---|
| **SecOC** | 报文认证/验证 | 密钥、freshness、截断长度、超时 |
| **Csm** | 密码服务 | 算法、队列、优先级 |
| **HSM / SHE** | 密钥与安全运算 | 密钥槽、访问权限、调试锁 |
| **Secure Boot** | 启动链校验 | 根密钥、签名、回滚保护 |
| **IdsM** | 安全事件管理 | 规则、上报、过滤 |
| **Dcm / OTA** | 安全诊断/升级 | 0x27、签名、TLS/SecOC |

SecOC 与普通 Com 报文的时序/带宽要一起评估；安全启动与 OTA 的签名格式、密钥版本要统一。具体 AUTOSAR SecOC/IdsM 配置项随版本变化 [待核实]。

:::warning 截断认证器不是“越短越省”
截断长度直接降低伪造门槛。按安全目标、报文周期、攻击窗口与带宽预算选择，并做风险评估；不能为了省几字节牺牲安全性。
:::

## 工程实现与代码/配置示例

下面的例子展示 SecOC 验证与安全启动校验的调用骨架；密码运算由 Csm/HSM 完成。

```c title="SecOC.c · 报文验证骨架"
#include "SecOC.h"
#include "Csm.h"
#include <string.h>

/* 项目封装的 CMAC 计算，内部调用 Csm / HSM 的密码服务 */
extern Std_ReturnType SecOC_ComputeMac(const uint8 *data, uint16 dataLength,
                                       const uint8 *freshness, uint8 freshnessLength,
                                       uint8 *mac, uint16 *macLength);

Std_ReturnType SecOC_VerifyPdu(const uint8 *pdu,
                               uint16 pduLength,
                               const uint8 *freshness,
                               uint8 freshnessLength,
                               const uint8 *authenticator,
                               uint8 authLength)
{
    uint8 computed[16];
    uint16 computedLength = 0U;

    if ((pdu == NULL_PTR) || (freshness == NULL_PTR) ||
        (authenticator == NULL_PTR)) {
        return E_NOT_OK;
    }

    if (SecOC_ComputeMac(pdu, pduLength,
                         freshness, freshnessLength,
                         computed, &computedLength) != E_OK) {
        return E_NOT_OK;
    }

    if ((computedLength < authLength) ||
        (memcmp(computed, authenticator, authLength) != 0)) {
        return E_NOT_OK;   /* 认证失败，丢弃报文 */
    }

    return E_OK;
}
```

安全启动校验通常由 Bootloader/HSM 完成：

```c title="SecureBoot.c · 镜像校验骨架"
Std_ReturnType SecureBoot_VerifyImage(const uint8 *image,
                                      uint32 imageLength,
                                      const uint8 *signature,
                                      uint32 signatureLength)
{
    return Hsm_VerifySignature(HsmKey_RootPublic,
                               image, imageLength,
                               signature, signatureLength);
}
```

## 常见工程陷阱与调试技巧

### 陷阱 1：Freshness 同步失败

收发双方计数器不同步，验证持续失败，报文被丢弃。设计同步/恢复机制，处理复位、丢帧与长时间断电。

### 陷阱 2：密钥管理薄弱

密钥硬编码、日志泄露、调试口可读。使用 HSM 安全存储、产线注入、访问控制与密钥轮换。

### 陷阱 3：启动链有断点

只校验应用，不校验 Bootloader/SBL，攻击者从下层入手。建立完整信任链，根密钥放 OTP/HSM，校验失败进入恢复模式。

### 陷阱 4：SecOC 性能超标

每条报文都做 CMAC，CPU/HSM 负载与延迟上升。评估算法加速、批量验证、截断与报文分级；安全关键报文优先。

### 陷阱 5：IDS 只告警不响应

安全事件没有处置流程，攻击持续。定义分级响应、日志留存、SOC 上报与 OTA 修复闭环。

:::tip 从威胁路径验证防御链
针对 M42 的攻击路径逐条检查：入口是否认证、数据是否完整、启动是否校验、异常是否被 IDS 发现。防御链的短板决定整体安全。
:::

## 自检清单

:::qa SecOC 的认证器与新鲜性分别解决什么问题？
认证器（CMAC）保证报文完整性与来源真实；新鲜性防止重放。两者结合才能抵御篡改与重放攻击。
:::

:::qa HSM 在 ECU 中承担哪些职责？
安全密钥存储、密码运算加速、安全启动、调试保护与访问控制。它为 SecOC、Secure Boot、OTA 等提供可信密码基础。
:::

:::qa Secure Boot 的信任链如何建立？
从不可变根（Boot ROM/OTP/HSM）开始，逐级校验下一级镜像的签名/哈希；任一级失败则停止启动并进入恢复/刷写模式。
:::

:::qa IDS 能阻止攻击吗？
IDS 主要用于检测与上报异常，缩短发现与响应时间；阻止攻击需要访问控制、SecOC、防火墙、安全启动等控制措施配合。
:::

:::qa SecOC 截断认证器长度如何选择？
根据安全目标、报文周期、攻击窗口与带宽预算评估。截断越短越省带宽，但伪造概率越高；需要风险评估与验证。
:::
