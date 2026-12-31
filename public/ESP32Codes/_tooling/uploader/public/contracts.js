// Version 1 of the uploader's board setup contract. Keys match saved setups.
const ModuleContracts = (() => {
  function describe({ ember, c6, pins, audio }) {
    const fields = {};
    const straps = c6 ? {
      8: 'Check the C6 reset level.',
      9: 'Check the C6 reset level.',
      15: 'Check the C6 reset level.'
    } : {
      2: 'Keep high during reset to avoid glitches.',
      8: 'Keep high for download mode when GPIO 9 is low.',
      9: 'Keep high at reset for normal flash boot.'
    };
    const conflicts = c6 ? [] : ['micData', 'micGnd', 'micSel'];
    function gpio(key, label, direction, allowed = pins, defaultValue = -1) {
      fields[key] = {
        key, label, direction, type: 'gpio', unit: 'GPIO', editable: true,
        choices: pins.filter(pin => allowed.includes(pin)), defaultValue
      };
    }
    function integer(key, label, unit, min, max, defaultValue) {
      fields[key] = { key, label, type: 'integer', unit, min, max, defaultValue, editable: true };
    }

    const analog = pins.filter(pin => pin <= 4);
    const led = pins.filter(pin => ember || pin >= (c6 ? 4 : 2));
    const motor = pins.filter(pin => !(c6 ? [9, 15] : [2, 9]).includes(pin));
    gpio('pin', 'LED data', 'output', led, !ember && c6 ? -1 : 5);
    gpio('micBCLK', 'I2S clock', 'output');
    gpio('micWS', 'I2S WS', 'output');
    gpio('micData', 'Mic DO', 'input');
    gpio('micADC', 'Analog mic', 'input', analog, audio ? 3 : -1);
    integer('count', 'Pixels per line', 'pixels', 1, ember ? 1200 : 100, ember ? (audio ? 100 : 30) : 20);
    if (ember) {
      gpio('micSel', 'SEL low', 'output');
      gpio('micGnd', 'Mic GND', 'output', pins, audio ? 4 : -1);
      integer('brightness', 'Brightness', 'level', 1, 255, 255);
      integer('cycleSec', 'Set all', 'seconds', 5, 600, 15);
      // Preserve the device's off state and factory interval independently of setup presets.
      fields.brightness.deviceMin = 0;
      fields.cycleSec.deviceDefault = 5;
      if (c6) {
        gpio('mirrorA', 'LED mirror A', 'output');
        gpio('mirrorB', 'LED mirror B', 'output');
      }
    } else {
      gpio('knobPin', 'Speed knob', 'input', analog);
      gpio('oledSda', 'OLED SDA', 'bidirectional');
      gpio('oledScl', 'OLED SCL', 'bidirectional');
      if (c6) {
        for (const [index, pin] of [16, 17, 19, 20].entries()) {
          const label = 'Motor ' + (index < 2 ? 'A' : 'B') + ' IN' + (index % 2 + 1);
          gpio('in' + (index + 1), label, 'output', motor, pin);
        }
      } else {
        gpio('gate', 'MOSFET gate', 'output', motor, 6);
      }
    }
    const groups = [
      { id: 'i2s', keys: ['micBCLK', 'micWS', 'micData'], message: 'Assign clock, WS and DO together' },
      { id: 'analog', keys: ['micADC'], excludes: ['i2s'], message: 'Use one mic only. Analog requires GPIO 0 to 4' }
    ];
    if (ember) {
      groups.push({ id: 'led', keys: ['pin'], required: true, message: 'Assign LED data' });
      fields.micSel.requires = 'i2s';
      fields.micGnd.requires = 'analog';
    } else {
      groups.push({
        id: 'motor', keys: c6 ? ['in1', 'in2', 'in3', 'in4'] : ['gate'],
        required: true, message: 'Assign all motor inputs'
      });
    }
    return { version: 1, fields, groups, straps, conflicts };
  }

  function bootHazards(contract, input) {
    const hazards = [];
    for (const field of Object.values(contract.fields)) {
      const pin = input[field.key];
      if (field.type !== 'gpio' || !Number.isInteger(pin) || !contract.straps[pin]) {
        continue;
      }
      const blocked = pin === 9 && contract.conflicts.includes(field.key);
      const message = field.label + ' on GPIO ' + pin + '. ' + contract.straps[pin];
      hazards.push({
        key: field.key, pin, blocked,
        message: blocked ? message + ' Move this mic connection to another GPIO.' : message
      });
    }
    return hazards;
  }
  function validatePins(contract, input) {
    const pins = {};
    const used = new Set();
    for (const field of Object.values(contract.fields)) {
      if (field.type !== 'gpio') {
        continue;
      }
      const pin = field.editable ? input[field.key] ?? -1 : field.defaultValue;
      if (pin !== -1) {
        if (!field.choices.includes(pin) || used.has(pin)) {
          throw Error('Invalid or duplicate GPIO ' + pin);
        }
        used.add(pin);
      }
      pins[field.key] = pin;
    }
    const enabled = {};
    for (const group of contract.groups) {
      const count = group.keys.filter(key => pins[key] >= 0).length;
      enabled[group.id] = count > 0;
      if ((count || group.required) && count !== group.keys.length) {
        throw Error(group.message);
      }
    }
    for (const group of contract.groups) {
      if (enabled[group.id] && group.excludes?.some(id => enabled[id])) {
        throw Error(group.message);
      }
    }
    for (const field of Object.values(contract.fields)) {
      if (field.requires && pins[field.key] >= 0 && !enabled[field.requires]) {
        throw Error('Assign a matching mic first');
      }
    }
    const hazards = bootHazards(contract, pins);
    const conflict = hazards.find(hazard => hazard.blocked);
    if (conflict) {
      throw Error(conflict.message);
    }
    return { pins, enabled, used, hazards };
  }

  return { describe, validatePins, bootHazards };
})();
if (typeof module !== 'undefined') {
  module.exports = ModuleContracts;
}
