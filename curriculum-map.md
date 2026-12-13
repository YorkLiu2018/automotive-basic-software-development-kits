# 课程体系总图

## Part 1：MCU 外设驱动与 MCAL 原理（6 模块）
- 01_mcu_architecture：MCU 启动流程、时钟树、中断控制器、内存映射
- 02_gpio_dio_port：GPIO 电气属性、Port 引脚复用、DIO 读写时序
- 03_adc：逐次逼近/Delta-Sigma ADC 原理、采样时间、参考电压、滤波策略
- 04_pwm_gpt：PWM 生成原理、死区插入、周期/占空比配置、GPT 定时器
- 05_spi_i2c：SPI 四种模式、片选时序、I2C 仲裁与时钟拉伸
- 06_mcal_integration：MCAL 在 AUTOSAR 中的位置、EB tresos 配置流程、IoHwAb 接口[reference:9]

## Part 2：CAN / CAN FD 总线（5 模块）
- 07_can_physical：差分信号、终端电阻、共模范围、总线拓扑
- 08_can_protocol：帧格式、仲裁、错误检测、位定时与采样点
- 09_canfd：可变数据速率、64 字节 payload、BRS/ESI、与 CAN CC 共存[reference:10]
- 10_can_driver_autosar：Can Driver / CanIf / PduR 的收发路径与配置
- 11_can_troubleshooting：Bus-off 恢复、错误帧分析、采样点优化、EMC 问题

## Part 3：AUTOSAR CP 协议栈逐模块精讲（8 模块）
- 12_autosar_architecture：BSW/RTE/SWC 分层、方法论、R25-11 关键变化（DDS、VDP、Time Sync over CAN）
- 13_com_stack：Com / PduR / IpduM / CanTp 的信号打包、超时监控、TP 分段
- 14_diagnostic_stack：Dcm / Dem / FiM 的诊断会话、DTC 处理、老化与 debounce
- 15_nvm_memory：NvM / MemIf / Fee / Ea 的存储抽象、CRC 保护、写入策略
- 16_mode_management：EcuM / BswM 的状态机、启动/关机流程、RUN 请求
- 17_watchdog_reset：WdgM、看门狗窗口模式、复位原因诊断
- 18_os_multicore：AUTOSAR OS 的 Task/ISR/Event、多核分配、Spinlock
- 19_stbm_timesync：StbM 时间同步、EthTSyn / CAN Time Sync、gPTP 概念

## Part 4：车载网络管理（3 模块）
- 20_nm_basics：直接 NM / 间接 NM、睡眠/唤醒机制、网络请求
- 21_nm_autosar：AUTOSAR Nm 状态机、NmIf、CanNm 报文格式与定时参数
- 22_partial_networking：部分网络、PN 过滤、局部唤醒

## Part 5：UDS 与 OBD 诊断（5 模块）
- 23_uds_fundamentals：ISO 14229 服务分类（10/11/14/19/22/27/2E/31/34-37）、NRC、P2/P2*[reference:13]
- 24_uds_transport：ISO 15765-2（CAN TP）单帧/首帧/连续帧/流控帧、STmin、BS
- 25_dcm_dem_deep：Dcm DSL/DSD/DSP 三层、Dem 事件管理、DTC 状态位、快照数据[reference:14]
- 26_obd_emissions：OBD-II 模式、PID、MIL、就绪状态、与 UDS 共存策略[reference:15]
- 27_diagnostic_engineering：诊断数据库（ODX/CDD）、安全访问 27 服务种子-密钥、刷写前置条件

## Part 6：传感器原理与信号链（4 模块）
- 28_position_sensors：霍尔/磁阻/编码器原理、电气角与机械角、偏移标定[reference:16]
- 29_pressure_sensors：压阻/电容式压力传感器、桥式信号调理、ratiometric 输出
- 30_current_voltage_sensing：分流电阻 + 运放、隔离采样、ADC 同步采样时机
- 31_sensor_fault_detection：开路/短路/合理性诊断、冗余信号比较

## Part 7：无刷电机预驱与控制（5 模块）
- 32_bldc_pmsm_basics：BLDC 与 PMSM 结构差异、反电动势、六步换相 vs FOC
- 33_gate_driver：预驱芯片功能（电荷泵、死区、过流保护 DESAT）、自举电路
- 34_foc_algorithm：Clarke/Park 变换、SVPWM、电流环整定、弱磁[reference:17]
- 35_position_sensorless：霍尔 FOC、无感启动、观测器（滑模/龙伯格）概念
- 36_motor_control_engineering：死区补偿、电流采样窗口、参数辨识、标定流程

## Part 8：Bootloader 与 OTA（3 模块）
- 37_bootloader_architecture：PBL/SBL 概念、Flash 分区、跳转条件、向量表重映射
- 38_flash_driver：Flash 擦写时序、ECC、写入对齐、掉电保护
- 39_ota_ab_rollback：A/B 分区 Active/Bootable/Success 标志、UDS 34-37 刷写流程、回滚触发条件[reference:18]

## Part 9：功能安全与网络安全（4 模块）
- 40_iso26262_fundamentals：ASIL 等级、安全目标、安全机制、ASIL 分解[reference:19]
- 41_software_safety_mechanisms：内存保护、程序流监控、RAM/Flash 测试、锁步核
- 42_iso21434_tara：TARA 方法、资产识别、威胁场景、安全概念[reference:20]
- 43_secure_communication_boot：SecOC、HSM、Secure Boot 链、IDS 运行时监控[reference:21]

## Part 10：综合实战与知识串联（2 模块）
- 44_end_to_end_case：一个电机控制器 ECU 从 MCAL 配置→CAN 通信→UDS 诊断→FOC 控制→OTA 的完整数据流
- 45_review_checklist：全栈自检清单与进阶学习路径