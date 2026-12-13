import type { TrainingConfig } from '@training-framework/core';

/**
 * 课程配置。
 *
 * 10 个 Part / 45 个模块，按“原理 → 标准映射 → 配置 / 代码 → 工程陷阱 → 自检”组织。
 * 本轮已交付全部 Part；后续可在同一结构下继续补充案例与实验。
 */
export const course: TrainingConfig = {
	id: 'ecu-bsw-fullstack',
	title: 'ECU // BSW',
	subtitle: '车载基础软件全栈讲义 · CP R25-11',
	contentBasePath: '/curriculum',
	theme: {
		themes: ['dark', 'light', 'nord', 'dracula'],
		defaultTheme: 'dark'
	},
	welcome: {
		heading: '车载 ECU 基础软件全栈讲义',
		description:
			'从 GPIO 的一次翻转，到 ASIL-D 的安全目标——沿着 MCU、总线、AUTOSAR、诊断、电机控制与安全的完整信号链。',
		features: [
			{
				icon: '◈',
				title: '10 个 Part',
				description: '45 个模块，逐层建立从寄存器到系统的完整认知。'
			},
			{
				icon: '◎',
				title: '原理 → 配置 → 陷阱',
				description: '每个模块固定六节：问题、机制、标准映射、实现、陷阱、自检。'
			},
			{
				icon: '▣',
				title: '工程基线',
				description: 'AUTOSAR CP R25-11，AURIX TC3xx / S32K3，TI TCAN 系列参考。'
			}
		]
	},
	languages: [
		{
			name: 'c',
			// shiki/langs/c.mjs 默认导出的是语言注册数组；框架不会展开数组，
			// 因此这里取第一个元素，否则 Shiki 会把 C 代码退化为纯文本。
			register: () =>
				import('shiki/langs/c.mjs').then((m) =>
					Array.isArray(m.default) ? m.default[0] : m.default
				)
		}
	],
	parts: [
		{
			id: 1,
			name: 'P01 · MCU 外设与 MCAL 原理',
			modules: [
				{ id: '01_mcu_architecture', name: '01 · MCU 架构与启动', contentPath: '/curriculum/01_mcu_architecture.md' },
				{ id: '02_gpio_dio_port', name: '02 · GPIO / DIO 与 Port', contentPath: '/curriculum/02_gpio_dio_port.md' },
				{ id: '03_adc', name: '03 · ADC 采样链', contentPath: '/curriculum/03_adc.md' },
				{ id: '04_pwm_gpt', name: '04 · PWM / GPT 定时', contentPath: '/curriculum/04_pwm_gpt.md' },
				{ id: '05_spi_i2c', name: '05 · SPI 与 I2C', contentPath: '/curriculum/05_spi_i2c.md' },
				{ id: '06_mcal_integration', name: '06 · MCAL 集成', contentPath: '/curriculum/06_mcal_integration.md' }
			]
		},
		{
			id: 2,
			name: 'P02 · CAN / CAN FD 总线',
			modules: [
				{ id: '07_can_physical', name: '07 · CAN 物理层', contentPath: '/curriculum/07_can_physical.md' },
				{ id: '08_can_protocol', name: '08 · CAN 帧与仲裁', contentPath: '/curriculum/08_can_protocol.md' },
				{ id: '09_canfd', name: '09 · CAN FD', contentPath: '/curriculum/09_canfd.md' },
				{ id: '10_can_driver_autosar', name: '10 · CanIf 与 PduR', contentPath: '/curriculum/10_can_driver_autosar.md' },
				{ id: '11_can_troubleshooting', name: '11 · CAN 故障排查', contentPath: '/curriculum/11_can_troubleshooting.md' }
			]
		},
		{
			id: 3,
			name: 'P03 · AUTOSAR CP 协议栈',
			modules: [
				{ id: '12_autosar_architecture', name: '12 · AUTOSAR 架构', contentPath: '/curriculum/12_autosar_architecture.md' },
				{ id: '13_com_stack', name: '13 · Com 通信栈', contentPath: '/curriculum/13_com_stack.md' },
				{ id: '14_diagnostic_stack', name: '14 · 诊断栈 Dcm / Dem / FiM', contentPath: '/curriculum/14_diagnostic_stack.md' },
				{ id: '15_nvm_memory', name: '15 · NvM 与存储', contentPath: '/curriculum/15_nvm_memory.md' },
				{ id: '16_mode_management', name: '16 · EcuM / BswM', contentPath: '/curriculum/16_mode_management.md' },
				{ id: '17_watchdog_reset', name: '17 · 看门狗与复位', contentPath: '/curriculum/17_watchdog_reset.md' },
				{ id: '18_os_multicore', name: '18 · OS 与多核', contentPath: '/curriculum/18_os_multicore.md' },
				{ id: '19_stbm_timesync', name: '19 · StbM 时间同步', contentPath: '/curriculum/19_stbm_timesync.md' }
			]
		},
		{
			id: 4,
			name: 'P04 · 车载网络管理',
			modules: [
				{ id: '20_nm_basics', name: '20 · 网络管理基础', contentPath: '/curriculum/20_nm_basics.md' },
				{ id: '21_nm_autosar', name: '21 · AUTOSAR Nm', contentPath: '/curriculum/21_nm_autosar.md' },
				{ id: '22_partial_networking', name: '22 · 部分网络 PN', contentPath: '/curriculum/22_partial_networking.md' }
			]
		},
		{
			id: 5,
			name: 'P05 · UDS 与 OBD 诊断',
			modules: [
				{ id: '23_uds_fundamentals', name: '23 · UDS 基础', contentPath: '/curriculum/23_uds_fundamentals.md' },
				{ id: '24_uds_transport', name: '24 · ISO 15765-2 传输', contentPath: '/curriculum/24_uds_transport.md' },
				{ id: '25_dcm_dem_deep', name: '25 · Dcm / Dem 深入', contentPath: '/curriculum/25_dcm_dem_deep.md' },
				{ id: '26_obd_emissions', name: '26 · OBD-II', contentPath: '/curriculum/26_obd_emissions.md' },
				{ id: '27_diagnostic_engineering', name: '27 · 诊断工程与安全访问', contentPath: '/curriculum/27_diagnostic_engineering.md' }
			]
		},
		{
			id: 6,
			name: 'P06 · 传感器原理与信号链',
			modules: [
				{ id: '28_position_sensors', name: '28 · 位置传感器', contentPath: '/curriculum/28_position_sensors.md' },
				{ id: '29_pressure_sensors', name: '29 · 压力传感器', contentPath: '/curriculum/29_pressure_sensors.md' },
				{ id: '30_current_voltage_sensing', name: '30 · 电流 / 电压采样', contentPath: '/curriculum/30_current_voltage_sensing.md' },
				{ id: '31_sensor_fault_detection', name: '31 · 传感器故障诊断', contentPath: '/curriculum/31_sensor_fault_detection.md' }
			]
		},
		{
			id: 7,
			name: 'P07 · 无刷电机预驱与控制',
			modules: [
				{ id: '32_bldc_pmsm_basics', name: '32 · BLDC 与 PMSM', contentPath: '/curriculum/32_bldc_pmsm_basics.md' },
				{ id: '33_gate_driver', name: '33 · 栅极预驱', contentPath: '/curriculum/33_gate_driver.md' },
				{ id: '34_foc_algorithm', name: '34 · FOC 算法', contentPath: '/curriculum/34_foc_algorithm.md' },
				{ id: '35_position_sensorless', name: '35 · 无感与霍尔 FOC', contentPath: '/curriculum/35_position_sensorless.md' },
				{ id: '36_motor_control_engineering', name: '36 · 电机控制工程', contentPath: '/curriculum/36_motor_control_engineering.md' }
			]
		},
		{
			id: 8,
			name: 'P08 · Bootloader 与 OTA',
			modules: [
				{ id: '37_bootloader_architecture', name: '37 · Bootloader 架构', contentPath: '/curriculum/37_bootloader_architecture.md' },
				{ id: '38_flash_driver', name: '38 · Flash 驱动', contentPath: '/curriculum/38_flash_driver.md' },
				{ id: '39_ota_ab_rollback', name: '39 · OTA 与 A/B 回滚', contentPath: '/curriculum/39_ota_ab_rollback.md' }
			]
		},
		{
			id: 9,
			name: 'P09 · 功能安全与网络安全',
			modules: [
				{ id: '40_iso26262_fundamentals', name: '40 · ISO 26262 基础', contentPath: '/curriculum/40_iso26262_fundamentals.md' },
				{ id: '41_software_safety_mechanisms', name: '41 · 软件安全机制', contentPath: '/curriculum/41_software_safety_mechanisms.md' },
				{ id: '42_iso21434_tara', name: '42 · ISO/SAE 21434 与 TARA', contentPath: '/curriculum/42_iso21434_tara.md' },
				{ id: '43_secure_communication_boot', name: '43 · SecOC / HSM / Secure Boot / IDS', contentPath: '/curriculum/43_secure_communication_boot.md' }
			]
		},
		{
			id: 10,
			name: 'P10 · 综合实战与知识串联',
			modules: [
				{ id: '44_end_to_end_case', name: '44 · 端到端案例', contentPath: '/curriculum/44_end_to_end_case.md' },
				{ id: '45_review_checklist', name: '45 · 全栈自检与进阶', contentPath: '/curriculum/45_review_checklist.md' }
			]
		}
	]
};

export interface RoadmapPart {
	code: string;
	title: string;
	scope: string;
	modules: number;
	status: 'ready' | 'planned';
	firstModule: string;
}

/** 课程总图：与 curriculum-map.md 对齐。 */
export const roadmap: RoadmapPart[] = [
	{ code: 'P01', title: 'MCU 外设与 MCAL 原理', scope: '启动、时钟、中断、GPIO、ADC、PWM、SPI / I2C、MCAL 集成', modules: 6, status: 'ready', firstModule: '01_mcu_architecture' },
	{ code: 'P02', title: 'CAN / CAN FD 总线', scope: '差分物理层、帧格式与仲裁、CAN FD、CanIf / PduR、故障排查', modules: 5, status: 'ready', firstModule: '07_can_physical' },
	{ code: 'P03', title: 'AUTOSAR CP 协议栈', scope: '分层架构、Com 栈、诊断栈、NvM、模式管理、看门狗、OS、时间同步', modules: 8, status: 'ready', firstModule: '12_autosar_architecture' },
	{ code: 'P04', title: '车载网络管理', scope: '直接 / 间接 NM、AUTOSAR Nm 状态机、部分网络与局部唤醒', modules: 3, status: 'ready', firstModule: '20_nm_basics' },
	{ code: 'P05', title: 'UDS 与 OBD 诊断', scope: 'ISO 14229 服务集、ISO 15765-2、Dcm / Dem、OBD-II、ODX 与安全访问', modules: 5, status: 'ready', firstModule: '23_uds_fundamentals' },
	{ code: 'P06', title: '传感器原理与信号链', scope: '位置 / 压力 / 电流传感器、桥式调理、故障识别与冗余比较', modules: 4, status: 'ready', firstModule: '28_position_sensors' },
	{ code: 'P07', title: '无刷电机预驱与控制', scope: 'BLDC / PMSM、栅极预驱、FOC、无感观测器、死区与采样窗口', modules: 5, status: 'ready', firstModule: '32_bldc_pmsm_basics' },
	{ code: 'P08', title: 'Bootloader 与 OTA', scope: 'PBL / SBL、Flash 驱动、A/B 分区标志位与回滚、34–37 刷写流程', modules: 3, status: 'ready', firstModule: '37_bootloader_architecture' },
	{ code: 'P09', title: '功能安全与网络安全', scope: 'ISO 26262、ASIL 分解、软件安全机制、ISO/SAE 21434、SecOC / HSM', modules: 4, status: 'ready', firstModule: '40_iso26262_fundamentals' },
	{ code: 'P10', title: '综合实战与知识串联', scope: '电机控制器 ECU 端到端数据流、全栈自检清单与进阶路径', modules: 2, status: 'ready', firstModule: '44_end_to_end_case' }
];

export const totalPlannedModules = roadmap.reduce((sum, part) => sum + part.modules, 0);
export const deliveredModules = course.parts.reduce((sum, part) => sum + part.modules.length, 0);
export const firstModuleId = course.parts[0]?.modules[0]?.id ?? '';
