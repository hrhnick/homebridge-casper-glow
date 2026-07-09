import { API, DynamicPlatformPlugin, Logger, PlatformAccessory, PlatformConfig, Service, Characteristic } from 'homebridge';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';
import { CasperGlowAccessory } from './platformAccessory.js';
import noble from '@abandonware/noble';

export class CasperGlowPlatform implements DynamicPlatformPlugin {
  public readonly Service: typeof Service;
  public readonly Characteristic: typeof Characteristic;
  public readonly accessories: Map<string, PlatformAccessory> = new Map();
  public readonly activeAccessories: Map<string, CasperGlowAccessory> = new Map();

  constructor(
    public readonly log: Logger,
    public readonly config: PlatformConfig,
    public readonly api: API,
  ) {
    this.Service = this.api.hap.Service;
    this.Characteristic = this.api.hap.Characteristic;

    this.api.on('didFinishLaunching', () => {
      this.discoverDevices();
    });
  }

  configureAccessory(accessory: PlatformAccessory) {
    this.accessories.set(accessory.UUID, accessory);
  }

  discoverDevices() {
    const devices = this.config.devices as Array<{ name: string; macAddress: string }> || [];

    for (const device of devices) {
      if (!device.macAddress) {
        continue;
      }
      
      const uuid = this.api.hap.uuid.generate(device.macAddress.toLowerCase());
      let accessory = this.accessories.get(uuid);

      if (accessory) {
        this.log.info('Restoring existing accessory from cache:', accessory.displayName);
      } else {
        this.log.info('Adding new accessory:', device.name);
        accessory = new this.api.platformAccessory(device.name, uuid);
        accessory.context.device = device;
        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        this.accessories.set(uuid, accessory);
      }

      // Map the normalized MAC address to the accessory handler
      const normalizedMac = device.macAddress.toLowerCase().replace(/[^a-z0-9]/g, '');
      this.activeAccessories.set(normalizedMac, new CasperGlowAccessory(this, accessory));
    }

    this.initBluetooth();
  }

  initBluetooth() {
    noble.on('stateChange', (state) => {
      if (state === 'poweredOn') {
        this.log.info('Bluetooth powered on. Scanning for Casper Glow lights...');
        noble.startScanning([], true);
      } else {
        noble.stopScanning();
      }
    });

    noble.on('discover', (peripheral) => {
      const address = peripheral.address.toLowerCase().replace(/[^a-z0-9]/g, '');
      const handler = this.activeAccessories.get(address);

      if (handler && !handler.isConnected) {
        this.log.info(`Discovered configured light: ${peripheral.advertisement.localName} [${peripheral.address}]`);
        handler.setPeripheral(peripheral);
      }
    });
  }
}
