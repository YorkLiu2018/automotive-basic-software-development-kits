---
code: P08 · M38
platform: AURIX TC3xx / S32K3 · Data / Program Flash
time: 85–105 min
prereq: 完成 M37，了解 Flash 页/扇区、ECC 与擦写寿命
---

Flash 驱动是 Bootloader 与 NvM 的底座。擦除按扇区、写入按页/对齐单元，ECC 会在后台校验；擦写期间 CPU 取指、中断响应、电源跌落都可能让操作失败。理解“擦除—写入—校验—提交”的顺序，才能设计掉电安全、可恢复的刷写流程。

## 本模块解决什么问题

- **写地址未对齐 / 长度越界**：写入失败、ECC 错误或破坏相邻数据。
- **擦除与写入顺序错误**：未擦除就写、重复写未擦除页，数据异常。
- **RWW / 取指冲突**：擦写同一 Bank 时代码取指停顿或异常。
- **掉电导致半写**：页状态不一致，启动校验失败。
- **ECC 错误未处理**：单比特/双比特错误未区分，可能掩盖真实故障。

## 原理与机制

### 擦除、写入与校验

```mermaid title="图 38-1 Flash 擦写与校验流程"
flowchart LR
  A["请求擦除"] --> B["按扇区擦除"]
  B --> C["校验擦除状态"]
  C --> D["按页/对齐写入"]
  D --> E["回读校验"]
  E --> F["写状态 / 提交标志"]
  F --> G["失败：重试 / 回滚"]
```

- **擦除粒度**：通常按扇区/块，擦除后为全 1。
- **写入粒度**：按页或最小对齐单元，不能跨页越界。
- **ECC**：写入时生成校验位，读取时检测/纠正；擦写流程要处理 ECC 错误。
- **RWW**：Read-While-Write 能力决定擦写期间能否从同一 Bank 取指；不支持的芯片需要把擦写代码放到 RAM 或另一 Bank。

### AUTOSAR Fls 与 Fee

| 模块 | 职责 | 关键 API |
|---|---|---|
| **Fls** | 扇区擦除、页写入、读取、状态 | `Fls_Erase`、`Fls_Write`、`Fls_Read`、`Fls_GetStatus` |
| **Fee** | EEPROM 模拟、磨损均衡、掉电恢复 | Fee 配置、块管理 |
| **MemIf** | 统一访问 | 读写/取消 |
| **NvM** | 块与 CRC | 上层块管理 |

Fls 操作通常是异步的：请求后由主函数/中断推进，应用必须等待完成状态，不能假设调用返回即完成。

## AUTOSAR / 标准中的对应模块与配置要点

| 配置项 | 说明 | 工程建议 |
|---|---|---|
| 扇区/页大小 | 与芯片手册一致 | 链接脚本与刷写地址对齐 |
| 写入对齐 | 最小写入单元 | 缓冲到对齐长度再写 |
| 擦写时间 | 最坏擦除/编程时间 | 看门狗与电源保持评估 |
| ECC 处理 | 单/双比特错误 | 记录 Dem、触发回读/重写 |
| RWW | 是否支持同时读写 | 擦写代码放 RAM/另一 Bank |
| 写保护 | 扇区锁 | PBL/校准区保护 |

Flash 驱动的配置必须与链接脚本、Bootloader 分区表、NvM 块布局一致；任何一处地址变化都要同步评审。

:::warning 擦除不等于写入成功
擦除后要校验；写入后要回读校验。只检查 API 返回值，可能漏掉 ECC/电源导致的静默错误。
:::

## 工程实现与代码/配置示例

下面的例子按页对齐写入并回读校验。实际 Fls API 的异步语义与参数以 MCAL 版本为准 [待核实]。

```c title="FlashStore.c · 擦除、写入与校验"
#include "Fls.h"

#define FLASH_PAGE_SIZE  (256U)

Std_ReturnType FlashStore_WriteBlock(Fls_AddressType address,
                                     const uint8 *data,
                                     uint16 length)
{
    uint8 verify[FLASH_PAGE_SIZE];
    Fls_AddressType addr = address;
    uint16 remaining = length;
    uint16 offset = 0U;

    if ((data == NULL_PTR) || ((address % FLASH_PAGE_SIZE) != 0U)) {
        return E_NOT_OK;
    }
    if ((length % FLASH_PAGE_SIZE) != 0U) {
        return E_NOT_OK;   /* 简化：要求整页写入 */
    }

    while (remaining > 0U) {
        if (Fls_Write(addr, &data[offset], FLASH_PAGE_SIZE) != E_OK) {
            return E_NOT_OK;
        }

        while (Fls_GetStatus() == MEMIF_BUSY) {
            /* 由主函数/中断推进；此处仅示意 */
        }
        if (Fls_GetJobResult() != MEMIF_JOB_OK) {
            return E_NOT_OK;
        }

        if (Fls_Read(addr, verify, FLASH_PAGE_SIZE) != E_OK) {
            return E_NOT_OK;
        }
        for (uint16 i = 0U; i < FLASH_PAGE_SIZE; i++) {
            if (verify[i] != data[offset + i]) {
                return E_NOT_OK;
            }
        }

        addr += FLASH_PAGE_SIZE;
        offset += FLASH_PAGE_SIZE;
        remaining -= FLASH_PAGE_SIZE;
    }

    return E_OK;
}
```

擦除函数应单独封装，并检查扇区对齐与写保护；不要在中断中执行长擦写。

## 常见工程陷阱与调试技巧

### 陷阱 1：地址/长度未对齐

写入失败或 ECC 异常。所有刷写地址、长度、缓冲按页/对齐单元处理，链接脚本与分区表统一。

### 陷阱 2：擦写期间取指冲突

RWW 不支持时，擦写同一 Bank 会导致 CPU 停顿/异常。把擦写代码放 RAM 或另一 Bank，关闭相关中断。

### 陷阱 3：掉电半写

页写一半掉电，ECC/校验失败。使用双缓冲/备份页、提交标志与启动恢复，保证可回退。

### 陷阱 4：忽略 ECC 错误

单比特可纠正、双比特不可纠正；不处理会掩盖老化/干扰。读取时检查 ECC 状态，记录 Dem 并触发重写/回退。

### 陷阱 5：擦除寿命估算错误

高频擦写同一扇区，寿命快速耗尽。Fee 磨损均衡、写合并与降频；监控擦除计数。

:::tip 用“擦除-写入-回读-断电”循环测试
反复执行完整刷写并在不同阶段断电，验证恢复逻辑。Flash 问题往往只在掉电与边界地址出现。
:::

## 自检清单

:::qa Flash 擦除与写入的粒度为什么重要？
擦除按扇区/块、写入按页/对齐单元；地址或长度不对齐会导致写入失败、ECC 错误或破坏相邻数据。驱动与链接脚本必须一致。
:::

:::qa 什么是 RWW？对软件有什么影响？
Read-While-Write 表示擦写期间能否同时读取/取指。不支持时，擦写同一 Bank 会导致取指停顿或异常，需要把代码放 RAM/另一 Bank。
:::

:::qa 为什么写入后要回读校验？
API 返回成功不代表数据正确，电源、ECC、干扰都可能导致静默错误。回读校验能发现写入失败并触发重试/回滚。
:::

:::qa ECC 单比特与双比特错误如何处理？
单比特通常可纠正，记录并触发重写/维护；双比特不可纠正，必须进入故障处理/回退，不能继续使用该数据。
:::

:::qa 如何提高 Flash 擦写寿命？
使用 Fee 磨损均衡、降低写频率、合并写、避免无意义重复写，并监控擦除计数与坏块。
:::
