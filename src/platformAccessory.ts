import { Service, PlatformAccessory, CharacteristicValue } from 'homebridge';
import { CasperGlowPlatform } from './platform.js';
import noble from '@abandonware/noble';

const SERVICE_UUID = 'ce13f000410a47ec98443151eb42b322';
const ON_OFF_CHAR_UUID = 'ce13f002410a47ec98443151eb42b322';
const BRIGHTNESS_CHAR_UUID = 'ce13f006410a47ec98443151eb42b322';

export class CasperGlowAccessory {
  private service: Service;
  public isConnected = false;
  private peripheral: noble.Peripheral | null = null;
  private characteristics: { [key: string]: noble.Characteristic } = {};

  private state = {
    isOn: false,
    brightness: 100,
  };

  constructor(
    private readonly platform: CasperGlowPlatform,
    private readonly accessory: PlatformAccessory,
  ) {
    this.service = this.accessory.getService(this.platform.Service.Lightbulb) || this.accessory.addService(this.platform.Service.Lightbulb);

    this.service.setCharacteristic(this.platform.Characteristic.Name, accessory.context.device.name);

    this.service.getCharacteristic(this.platform.Characteristic.On)
      .onGet(this.getOn.bind(this))
      .onSet(this.setOn.bind(this));

    this.service.getCharacteristic(this.platform.Characteristic.Brightness)
      .onGet(this.getBrightness.bind(this))
      .onSet(this.setBrightness.bind(this));
  }

  public setPeripheral(peripheral: noble.Peripheral) {
    this.peripheral = peripheral;
    this.connectToDevice();
  }

  private connectToDevice() {
    this.isConnected = true;
    
    if (!this.peripheral) {
      return;
    }

    this.peripheral.connect((error: string | Error | null | undefined) => {
      if (error) {
        this.platform.log.error(`[${this.accessory.displayName}] Connection failed:`, error);
        this.isConnected = false;
        return;
      }
      this.platform.log.info(`[${this.accessory.displayName}] Connected successfully.`);

      this.peripheral?.discoverSomeServicesAndCharacteristics(
        [SERVICE_UUID],
        [ON_OFF_CHAR_UUID, BRIGHTNESS_CHAR_UUID],
        (err: string | Error | null | undefined, services: noble.Service[], characteristics: noble.Characteristic[]) => {
          if (err) {
            this.platform.log.error(`[${this.accessory.displayName}] Error mapping characteristics:`, err);
            return;
          }

          characteristics.forEach((char) => {
            this.characteristics[char.uuid] = char;
          });

          this.platform.log.info(`[${this.accessory.displayName}] Ready for HomeKit commands.`);
        },
      );
    });

    this.peripheral.on('disconnect', () => {
      this.platform.log.warn(`[${this.accessory.displayName}] Lost connection.`);
      this.characteristics = {};
      this.isConnected = false;
      this.peripheral = null;
    });
  }

  async getOn(): Promise<CharacteristicValue> {
    return this.state.isOn;
  }

  async setOn(value: CharacteristicValue) {
    this.state.isOn = value as boolean;
    const char = this.characteristics[ON_OFF_CHAR_UUID];
    if (char) {
      const buffer = Buffer.from([value ? 0x01 : 0x00]);
      char.write(buffer, false, (err: string | Error | null | undefined) => {
        if (err) {
          this.platform.log.error(`[${this.accessory.displayName}] Power write failed:`, err);
        }
      });
    }
  }

  async getBrightness(): Promise<CharacteristicValue> {
    return this.state.brightness;
  }

  async setBrightness(value: CharacteristicValue) {
    this.state.brightness = value as number;
    const char = this.characteristics[BRIGHTNESS_CHAR_UUID];
    if (char) {
      const buffer = Buffer.from([this.state.brightness]);
      char.write(buffer, false, (err: string | Error | null | undefined) => {
        if (err) {
          this.platform.log.error(`[${this.accessory.displayName}] Brightness write failed:`, err);
        }
      });
    }
  }
}
