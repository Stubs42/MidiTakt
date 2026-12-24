// INTEGRA-7 Data Request (RQ1) and Data Set (DT1) from Roland's MIDI implementation.
export type Address = readonly [number, number, number, number];

const MODEL = [0, 0, 0x64];
const validByte = (v: number): boolean => Number.isInteger(v) && v >= 0 && v <= 127;
const checksum = (values: readonly number[]): number => (-values.reduce((sum, v) => sum + v, 0)) & 0x7f;
export const addressNumber = (address: Address): number => address.reduce((value, digit) => value * 128 + digit, 0);

function digits(value: number): Address {
  if (!Number.isInteger(value) || value < 0 || value >= 128 ** 4) throw new RangeError("Invalid Roland address or size");
  return [value >>> 21, (value >>> 14) & 127, (value >>> 7) & 127, value & 127];
}

export const addressPlus = (address: Address, offset: number): Address => digits(addressNumber(address) + offset);

function packet(device: number, command: number, address: Address, data: readonly number[]): number[] {
  if (!Number.isInteger(device) || device < 17 || device > 32 || ![...address, ...data].every(validByte))
    throw new RangeError("Invalid Roland device ID, address, or data");
  const content = [...address, ...data];
  return [0xf0, 0x41, device - 1, ...MODEL, command, ...content, checksum(content), 0xf7];
}

export const dataRequest = (device: number, address: Address, size: number): number[] => packet(device, 0x11, address, digits(size));
export const dataSet = (device: number, address: Address, data: readonly number[]): number[] => packet(device, 0x12, address, data);

export function parseDataSet(bytes: readonly number[], device: number): { address: Address; data: number[] } | null {
  if (bytes.length < 14 || bytes[0] !== 0xf0 || bytes.at(-1) !== 0xf7 || bytes[1] !== 0x41 ||
      bytes[2] !== device - 1 || !MODEL.every((v, i) => bytes[i + 3] === v) || bytes[6] !== 0x12 ||
      !bytes.slice(7, -1).every(validByte) || checksum(bytes.slice(7, -2)) !== bytes.at(-2)) return null;
  return { address: [bytes[7], bytes[8], bytes[9], bytes[10]], data: bytes.slice(11, -2) };
}

/** Reported to emulate pressing the hardware Preview button. Part 0 stops playback. */
export function previewMessage(device: number, part: number): number[] {
  if (!Number.isInteger(part) || part < 0 || part > 16) throw new RangeError("Invalid preview part");
  return dataSet(device, [0x0f, 0, 0x20, 0], [part]);
}
