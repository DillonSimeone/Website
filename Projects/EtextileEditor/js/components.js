/* js/components.js - Vector E-Textile PCB Footprints, Parametric Edge Port & Custom Builder */
(function (root) {
  const E = (root.Etextile = root.Etextile || {});

  function rectOutline(w, h, chamfer) {
    const hw = w / 2;
    const hh = h / 2;
    const c = Math.min(chamfer || 0, hw * 0.45, hh * 0.45);
    if (c <= 0) {
      return [
        { x: -hw, y: -hh },
        { x: hw, y: -hh },
        { x: hw, y: hh },
        { x: -hw, y: hh }
      ];
    }
    return [
      { x: -hw + c, y: -hh },
      { x: hw - c, y: -hh },
      { x: hw, y: -hh + c },
      { x: hw, y: hh - c },
      { x: hw - c, y: hh },
      { x: -hw + c, y: hh },
      { x: -hw, y: hh - c },
      { x: -hw, y: -hh + c }
    ];
  }

  function circleOutline(r, steps) {
    const n = steps || 24;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    return pts;
  }

  /**
   * Parametric N-pin washable edge port / snap-off header connector.
   */
  function createEdgePortDef(pinCount, pitchMm, labels, idOverride, nameOverride) {
    const count = Math.max(2, Math.min(300, Math.round(pinCount || 8)));
    const pitch = pitchMm || (count > 48 ? 2.54 : count > 18 ? 3.8 : 5.0);
    const w = Math.max(16, (count - 1) * pitch + 10);
    const h = 14;
    const startX = -((count - 1) * pitch) / 2;
    const pins = [];
    for (let i = 0; i < count; i++) {
      pins.push({
        x: startX + i * pitch,
        y: -h / 2 + 2.5,
        label: (labels && labels[i]) || `P${i + 1}`,
        diameter: 2.6
      });
    }
    return {
      id: idOverride || `edge_port_${count}p`,
      name: nameOverride || `Edge Port ${count}-Pin`,
      category: 'Haptics',
      description: `${count}-pin washable edge connector (${pitch}mm pitch) for ESP32 motor controller`,
      width: w,
      height: h,
      bodyColor: '#1a2332',
      accentColor: '#39c5cf',
      outline: rectOutline(w, h, 2),
      pins
    };
  }

  const BUILTIN_COMPONENTS = [
    {
      id: 'haptic_coin_10mm',
      name: 'Haptic Motor 10mm',
      category: 'Haptics',
      description: '10mm ERM Coin Vibration Motor on sewable 2-pad breakout (+ / -)',
      width: 18,
      height: 12,
      bodyColor: '#1f242d',
      accentColor: '#f0b429',
      isMotor: true,
      motorDia: 10,
      outline: rectOutline(18, 12, 3),
      pins: [
        { x: -7.2, y: 0, label: '+', diameter: 3.0 },
        { x: 7.2, y: 0, label: '-', diameter: 3.0 }
      ]
    },
    {
      id: 'haptic_coin_12mm',
      name: 'Haptic Motor 12mm',
      category: 'Haptics',
      description: '12mm LRA/ERM Coin Vibration Motor on sewable 2-pad breakout (+ / -)',
      width: 21,
      height: 14,
      bodyColor: '#1f242d',
      accentColor: '#f0b429',
      isMotor: true,
      motorDia: 12,
      outline: rectOutline(21, 14, 3.5),
      pins: [
        { x: -8.5, y: 0, label: '+', diameter: 3.2 },
        { x: 8.5, y: 0, label: '-', diameter: 3.2 }
      ]
    },
    {
      id: 'haptic_devkit_1led',
      name: 'DevKit: Haptic + 1 LED',
      category: 'Haptics',
      description: 'Sewable 10mm Coin Motor + 1 Addressable WS2812 LED below for camera HIL testing',
      width: 22,
      height: 22,
      bodyColor: '#1a202c',
      accentColor: '#39c5cf',
      isMotor: true,
      motorDia: 10,
      ledPositions: [{ x: 0, y: 7.2 }],
      outline: rectOutline(22, 22, 4),
      pins: [
        { x: -9.2, y: -3.5, label: 'M+', diameter: 2.8 },
        { x: 9.2, y: -3.5, label: 'M-', diameter: 2.8 },
        { x: -9.2, y: 5.5, label: 'DIN', diameter: 2.6 },
        { x: 9.2, y: 5.5, label: 'DOUT', diameter: 2.6 },
        { x: -4.2, y: 9.2, label: '5V', diameter: 2.6 },
        { x: 4.2, y: 9.2, label: 'GND', diameter: 2.6 }
      ]
    },
    {
      id: 'haptic_devkit_4led',
      name: 'DevKit: Haptic + 4 LEDs',
      category: 'Haptics',
      description: 'Sewable 10mm Coin Motor surrounded by 4 WS2812 LEDs for camera HIL intensity/direction tracking',
      width: 26,
      height: 26,
      bodyColor: '#1a202c',
      accentColor: '#bc8cff',
      isMotor: true,
      motorDia: 10,
      ledPositions: [
        { x: 0, y: -8.2 },
        { x: 8.2, y: 0 },
        { x: 0, y: 8.2 },
        { x: -8.2, y: 0 }
      ],
      outline: rectOutline(26, 26, 5.5),
      pins: [
        { x: -11.0, y: -4.0, label: 'M+', diameter: 2.8 },
        { x: 11.0, y: -4.0, label: 'M-', diameter: 2.8 },
        { x: -11.0, y: 4.5, label: 'DIN', diameter: 2.6 },
        { x: 11.0, y: 4.5, label: 'DOUT', diameter: 2.6 },
        { x: -4.5, y: 11.0, label: '5V', diameter: 2.6 },
        { x: 4.5, y: 11.0, label: 'GND', diameter: 2.6 }
      ]
    },
    {
      id: 'haptic_devkit_6led',
      name: 'DevKit: Haptic + 6 LED Ring',
      category: 'Haptics',
      description: 'Sewable 10mm Coin Motor + 6-LED WS2812 intensity ring (lights up as a circular gauge for AI vision HIL)',
      width: 28,
      height: 28,
      bodyColor: '#1a202c',
      accentColor: '#f778ba',
      isMotor: true,
      motorDia: 10,
      ledPositions: [0, 60, 120, 180, 240, 300].map((deg) => ({
        x: Math.cos(((deg - 90) * Math.PI) / 180) * 8.6,
        y: Math.sin(((deg - 90) * Math.PI) / 180) * 8.6
      })),
      outline: rectOutline(28, 28, 6.5),
      pins: [
        { x: -12.0, y: -4.0, label: 'M+', diameter: 2.8 },
        { x: 12.0, y: -4.0, label: 'M-', diameter: 2.8 },
        { x: -12.0, y: 4.5, label: 'DIN', diameter: 2.6 },
        { x: 12.0, y: 4.5, label: 'DOUT', diameter: 2.6 },
        { x: -5.0, y: 12.0, label: '5V', diameter: 2.6 },
        { x: 5.0, y: 12.0, label: 'GND', diameter: 2.6 }
      ]
    },
    createEdgePortDef(8, 5.0, ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'], 'edge_port_8p', 'Edge Port 8-Pin'),
    createEdgePortDef(16, 4.5, null, 'edge_port_16p', 'Edge Port 16-Pin'),
    {
      id: 'xiao_esp32',
      name: 'Xiao ESP32',
      category: 'Digital Fiber',
      description: 'Seeed Xiao ESP32 Sewable Carrier (34.5×27.25mm, 14 pads)',
      width: 34.5,
      height: 27.25,
      bodyColor: '#141920',
      accentColor: '#58a6ff',
      outline: rectOutline(34.5, 27.25, 3),
      pins: [
        { x: -16.0, y: -9.5, label: 'D0', diameter: 2.8 },
        { x: -16.0, y: -5.0, label: 'D1', diameter: 2.8 },
        { x: -16.0, y: -0.5, label: 'D2', diameter: 2.8 },
        { x: -16.0, y: 4.0, label: 'D3', diameter: 2.8 },
        { x: -16.0, y: 8.5, label: 'D4', diameter: 2.8 },
        { x: -9.5, y: 12.2, label: '3V3', diameter: 2.8 },
        { x: -4.5, y: 12.2, label: 'GND', diameter: 2.8 },
        { x: 4.5, y: 12.2, label: '5V', diameter: 2.8 },
        { x: 9.5, y: 12.2, label: 'D5', diameter: 2.8 },
        { x: 16.0, y: 8.5, label: 'D6', diameter: 2.8 },
        { x: 16.0, y: 4.0, label: 'D7', diameter: 2.8 },
        { x: 16.0, y: -0.5, label: 'D8', diameter: 2.8 },
        { x: 16.0, y: -5.0, label: 'D9', diameter: 2.8 },
        { x: 16.0, y: -9.5, label: 'D10', diameter: 2.8 }
      ]
    },
    {
      id: 'connector_4pos',
      name: 'Connector 4Pos',
      category: 'Digital Fiber',
      description: '4-Position Generic Sewable Connector (19×21mm)',
      width: 19,
      height: 21.1,
      bodyColor: '#141920',
      accentColor: '#bc8cff',
      outline: rectOutline(19, 21.1, 2.5),
      pins: [
        { x: -6, y: -9.2, label: '1', diameter: 2.6 },
        { x: -2, y: -9.2, label: '2', diameter: 2.6 },
        { x: 2, y: -9.2, label: '3', diameter: 2.6 },
        { x: 6, y: -9.2, label: '4', diameter: 2.6 },
        { x: -5, y: 9.2, label: 'M1', diameter: 2.6 },
        { x: 5, y: 9.2, label: 'M2', diameter: 2.6 }
      ]
    },
    {
      id: 'addr_led',
      name: 'Addr LED (WS2812)',
      category: 'Digital Fiber',
      description: 'Octagonal Addressable LED WS2812 Sewable Breakout (16×16mm)',
      width: 16,
      height: 16,
      bodyColor: '#141920',
      accentColor: '#3fb950',
      outline: rectOutline(16, 16, 4.5),
      pins: [
        { x: -6.5, y: 0, label: 'In', diameter: 2.8 },
        { x: 6.5, y: 0, label: 'Out', diameter: 2.8 },
        { x: 0, y: -6.5, label: '5V', diameter: 2.8 },
        { x: 0, y: 6.5, label: 'GND', diameter: 2.8 }
      ]
    },
    {
      id: 'matrix_controller',
      name: 'Matrix Controller',
      category: 'Digital Fiber',
      description: 'Digital Fiber Matrix Controller Board (36×36mm, 16 pads)',
      width: 36,
      height: 36,
      bodyColor: '#141920',
      accentColor: '#f778ba',
      outline: rectOutline(36, 36, 3),
      pins: [
        { x: -16.5, y: -10, label: 'R1', diameter: 2.5 },
        { x: -16.5, y: -5, label: 'R2', diameter: 2.5 },
        { x: -16.5, y: 0, label: 'R3', diameter: 2.5 },
        { x: -16.5, y: 5, label: 'R4', diameter: 2.5 },
        { x: -16.5, y: 10, label: 'R5', diameter: 2.5 },
        { x: 16.5, y: -10, label: 'C1', diameter: 2.5 },
        { x: 16.5, y: -5, label: 'C2', diameter: 2.5 },
        { x: 16.5, y: 0, label: 'C3', diameter: 2.5 },
        { x: 16.5, y: 5, label: 'C4', diameter: 2.5 },
        { x: 16.5, y: 10, label: 'C5', diameter: 2.5 },
        { x: -9, y: -16.5, label: '5V', diameter: 2.6 },
        { x: -3, y: -16.5, label: 'GND', diameter: 2.6 },
        { x: 3, y: -16.5, label: 'SDA', diameter: 2.6 },
        { x: 9, y: -16.5, label: 'SCL', diameter: 2.6 }
      ]
    },
    {
      id: 'adc_8pos',
      name: 'ADC 8Pos',
      category: 'Digital Fiber',
      description: '8-Position Analog-to-Digital Converter (24×16mm)',
      width: 24,
      height: 16,
      bodyColor: '#141920',
      accentColor: '#58a6ff',
      outline: rectOutline(24, 16, 4),
      pins: [
        { x: -10.5, y: -4, label: 'A2', diameter: 2.4 },
        { x: -10.5, y: 4, label: 'A1', diameter: 2.4 },
        { x: -5, y: -6.8, label: 'A3', diameter: 2.4 },
        { x: -1.5, y: -6.8, label: 'A4', diameter: 2.4 },
        { x: 1.5, y: -6.8, label: 'B1', diameter: 2.4 },
        { x: 5, y: -6.8, label: 'B2', diameter: 2.4 },
        { x: 10.5, y: -4, label: 'B3', diameter: 2.4 },
        { x: 10.5, y: 4, label: 'B4', diameter: 2.4 },
        { x: -6, y: 6.8, label: 'SDA', diameter: 2.4 },
        { x: -2, y: 6.8, label: 'SCL', diameter: 2.4 },
        { x: 2, y: 6.8, label: 'GND', diameter: 2.4 },
        { x: 6, y: 6.8, label: '3-5V', diameter: 2.4 }
      ]
    },
    {
      id: 'cap_touch_8pos',
      name: 'Cap Touch 8Pos',
      category: 'Digital Fiber',
      description: '8-Position Capacitive Touch Sensor (24×16mm)',
      width: 24,
      height: 16,
      bodyColor: '#141920',
      accentColor: '#39c5cf',
      outline: rectOutline(24, 16, 4),
      pins: [
        { x: -10.5, y: -4, label: 'T1', diameter: 2.4 },
        { x: -10.5, y: 4, label: 'T2', diameter: 2.4 },
        { x: -5, y: -6.8, label: 'T3', diameter: 2.4 },
        { x: 0, y: -6.8, label: 'T4', diameter: 2.4 },
        { x: 5, y: -6.8, label: 'T5', diameter: 2.4 },
        { x: 10.5, y: -4, label: 'T6', diameter: 2.4 },
        { x: 10.5, y: 4, label: 'T7', diameter: 2.4 },
        { x: 6, y: 6.8, label: 'T8', diameter: 2.4 },
        { x: -6, y: 6.8, label: 'SDA', diameter: 2.4 },
        { x: -2, y: 6.8, label: 'SCL', diameter: 2.4 },
        { x: 2, y: 6.8, label: 'GND', diameter: 2.4 }
      ]
    },
    {
      id: 'mpu6050',
      name: 'MPU6050 IMU',
      category: 'Digital Fiber',
      description: '6-Axis Accelerometer & Gyroscope Sewable Breakout (18×16mm)',
      width: 18,
      height: 16,
      bodyColor: '#141920',
      accentColor: '#f0883e',
      outline: rectOutline(18, 16, 3),
      pins: [
        { x: -7.5, y: -4, label: 'VCC', diameter: 2.6 },
        { x: -7.5, y: 4, label: 'GND', diameter: 2.6 },
        { x: 7.5, y: -4, label: 'SCL', diameter: 2.6 },
        { x: 7.5, y: 4, label: 'SDA', diameter: 2.6 }
      ]
    },
    {
      id: 'basic_led',
      name: 'Basic LED',
      category: 'Digital Fiber',
      description: '2-Pad Sewable SMD LED Breakout (12×7mm)',
      width: 12,
      height: 7,
      bodyColor: '#141920',
      accentColor: '#ff5c5c',
      outline: rectOutline(12, 7, 1.5),
      pins: [
        { x: -4.8, y: 0, label: '+', diameter: 2.6 },
        { x: 4.8, y: 0, label: '-', diameter: 2.6 }
      ]
    }
  ];

  function createCustomComponentDef(opts) {
    const w = Math.max(5, Number(opts.width) || 24);
    const h = Math.max(5, Number(opts.height) || 18);
    const pinCount = Math.max(1, Math.min(36, Math.round(Number(opts.pins) || 4)));
    const labels = (opts.labels || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    let outline;
    if (opts.shape === 'circle') {
      outline = circleOutline(Math.max(w, h) / 2, 24);
    } else if (opts.shape === 'oct') {
      outline = rectOutline(w, h, Math.min(w, h) * 0.22);
    } else {
      outline = rectOutline(w, h, 1.5);
    }

    const pins = [];
    const layout = opts.layout || 'dual';

    if (layout === 'perimeter' || opts.shape === 'circle') {
      const rx = w / 2 - 2.2;
      const ry = h / 2 - 2.2;
      for (let i = 0; i < pinCount; i++) {
        const a = (i / pinCount) * Math.PI * 2 - Math.PI / 2;
        pins.push({
          x: Math.cos(a) * rx,
          y: Math.sin(a) * ry,
          label: labels[i] || `P${i + 1}`,
          diameter: 2.6
        });
      }
    } else if (layout === 'bottom' || layout === 'top') {
      const y = layout === 'bottom' ? h / 2 - 2.2 : -h / 2 + 2.2;
      const span = Math.max(0, w - 8);
      for (let i = 0; i < pinCount; i++) {
        const x = pinCount === 1 ? 0 : -span / 2 + (i / (pinCount - 1)) * span;
        pins.push({ x, y, label: labels[i] || `P${i + 1}`, diameter: 2.6 });
      }
    } else {
      // dual side rows
      const leftCount = Math.ceil(pinCount / 2);
      const rightCount = pinCount - leftCount;
      const span = Math.max(0, h - 7);
      for (let i = 0; i < leftCount; i++) {
        const y = leftCount === 1 ? 0 : -span / 2 + (i / (leftCount - 1)) * span;
        pins.push({ x: -w / 2 + 2.2, y, label: labels[i] || `P${i + 1}`, diameter: 2.6 });
      }
      for (let i = 0; i < rightCount; i++) {
        const y = rightCount === 1 ? 0 : -span / 2 + (i / (rightCount - 1)) * span;
        pins.push({
          x: w / 2 - 2.2,
          y,
          label: labels[leftCount + i] || `P${leftCount + i + 1}`,
          diameter: 2.6
        });
      }
    }

    return {
      id: `custom_${Date.now().toString(36)}`,
      name: opts.name || 'Custom Part',
      category: 'Custom',
      description: `Custom ${w}×${h}mm ${pinCount}-pin component`,
      width: w,
      height: h,
      bodyColor: '#1a2030',
      accentColor: '#58a6ff',
      outline,
      pins
    };
  }

  function getAllDefs(doc) {
    return BUILTIN_COMPONENTS.concat((doc && doc.customComponents) || []);
  }

  function getDefById(defId, doc) {
    const all = getAllDefs(doc);
    return all.find((d) => d.id === defId) || BUILTIN_COMPONENTS[0];
  }

  E.Components = {
    BUILTIN_COMPONENTS,
    createEdgePortDef,
    createCustomComponentDef,
    getAllDefs,
    getDefById,
    rectOutline
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = E.Components;
  }
})(typeof window !== 'undefined' ? window : globalThis);
