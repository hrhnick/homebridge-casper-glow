const noble = require('@abandonware/noble');

// --- BLE UUID Configuration (Dashes removed for Noble compatibility) ---
const CASPER_GLOW_BLUETOOTH_NAME = 'Jar'; 
const SERVICE_UUID = 'ce13f000410a47ec98443151eb42b322';
const ON_OFF_CHAR_UUID = 'ce13f002410a47ec98443151eb42b322';
const BRIGHTNESS_CHAR_UUID = 'ce13f006410a47ec98443151eb42b322';

let Service, Characteristic;

module.exports = (api) => {
  Service = api.hap.Service;
  Characteristic = api.hap.Characteristic;
  api.registerPlatform('homebridge-casper-glow', 'CasperGlowPlatform', CasperGlowPlatform);
};

class CasperGlowPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config;
    this.api = api;

    if (!config || !config.devices || !Array.isArray(config.devices)) {
      this.log.warn('No Casper Glow devices configured in settings.');
      return;
    }

    // Initialize all configured devices
    this.devices = config.devices.map(deviceConfig => {
      return new CasperGlowAccessory(this.log, deviceConfig, this.api);
    });

    this.initBluetooth();
  }

  initBluetooth() {
    noble.on('stateChange', (state) => {
      if (state === 'poweredOn') {
        this.log.info('Bluetooth initialized. Scanning for Casper Glow lights...');
        // Allow duplicates so we can rediscover lights if they drop offline and reconnect
        noble.startScanning([], true); 
      } else {
        noble.stopScanning();
      }
    });

    noble.on('discover', (peripheral) => {
      const name = peripheral.advertisement.localName;
      // Normalize MAC address format (lowercase, no colons)
      const address = peripheral.address.toLowerCase().replace(/[^a-z0-9]/g, ''); 

      // Find a configured device matching this peripheral's MAC address
      const matchedDevice = this.devices.find(device => {
        if (device.macAddress) {
          const configMac = device.macAddress.toLowerCase().replace(/[^a-z0-9]/g, '');
          return address === configMac;
        }
        // Fallback to name matching if no MAC was provided (Only reliable for 1 light)
        return name === CASPER_GLOW_BLUETOOTH_NAME && !device.peripheral;
      });

      if (matchedDevice && !matchedDevice.isConnected) {
        this.log.info(`Discovered light: ${matchedDevice.name} [${peripheral.address}]`);
        matchedDevice.setPeripheral(peripheral);
      }
    });
  }

  // Homebridge platform callback to expose the accessories
  accessories(callback) {
    callback(this.devices);
  }
}

class CasperGlowAccessory {
  constructor(log, config, api) {
    this.log = log;
    this.name = config.name || 'Casper Glow';
    this.macAddress = config.macAddress;
    this.api = api;

    this.state = {
      isOn: false,
      brightness: 100
    };

    this.peripheral = null;
    this.characteristics = {};
    this.isConnected = false;

    // HomeKit Setup
    this.service = new Service.Lightbulb(this.name);

    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.state.isOn)
      .onSet(this.handleOnSet.bind(this));

    this.service.getCharacteristic(Characteristic.Brightness)
      .onGet(() => this.state.brightness)
      .onSet(this.handleBrightnessSet.bind(this));
  }

  setPeripheral(peripheral) {
    this.peripheral = peripheral;
    this.connectToDevice();
  }

  connectToDevice() {
    this.isConnected = true;
    
    this.peripheral.connect((error) => {
      if (error) {
        this.log.error(`[${this.name}] Connection failed:`, error);
        this.isConnected = false;
        return;
      }
      this.log.info(`[${this.name}] Connected successfully.`);

      this.peripheral.discoverSomeServicesAndCharacteristics(
        [SERVICE_UUID],
        [ON_OFF_CHAR_UUID, BRIGHTNESS_CHAR_UUID],
        (err, services, characteristics) => {
          if (err) {
            this.log.error(`[${this.name}] Error mapping characteristics:`, err);
            return;
          }

          characteristics.forEach((char) => {
            this.characteristics[char.uuid] = char;
          });

          this.log.info(`[${this.name}] Ready for HomeKit commands.`);
        }
      );
    });

    this.peripheral.on('disconnect', () => {
      this.log.warn(`[${this.name}] Lost connection. Re-scanning...`);
      this.characteristics = {};
      this.isConnected = false;
      this.peripheral = null;
    });
  }

  async handleOnSet(value) {
    this.state.isOn = value;
    const char = this.characteristics[ON_OFF_CHAR_UUID];
    if (char) {
      const buffer = Buffer.from([value ? 0x01 : 0x00]);
      char.write(buffer, false, (err) => {
        if (err) this.log.error(`[${this.name}] Power write failed:`, err);
      });
    }
  }

  async handleBrightnessSet(value) {
    this.state.brightness = value;
    const char = this.characteristics[BRIGHTNESS_CHAR_UUID];
    if (char) {
      const buffer = Buffer.from([value]); 
      char.write(buffer, false, (err) => {
        if (err) this.log.error(`[${this.name}] Brightness write failed:`, err);
      });
    }
  }

  getServices() {
    return [this.service];
  }
}