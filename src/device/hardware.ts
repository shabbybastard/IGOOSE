/** Read the charger and holder DUSN over SCP and turn it into component models. */
import { type HardwareDetection, hardwareFromTypes, readSerialPayload } from '../protocol/dusn';
import { REG_SERIAL, registerCommand, registerPayload } from '../protocol/registers';
import type { Transport } from '../transport/session';

async function readSerial(transport: Transport, address: number): Promise<ReturnType<typeof readSerialPayload> | null> {
  try {
    const frame = await transport.request(registerCommand(address, REG_SERIAL));
    return readSerialPayload(registerPayload(frame));
  } catch {
    return null;
  }
}

export async function detectHardware(transport: Transport): Promise<HardwareDetection | null> {
  const charger = await readSerial(transport, 0xc0);
  const chargerType = charger?.type;
  // A one-piece device answers its charger/control DUSN on C0 and has no holder.
  const explicit = hardwareFromTypes(chargerType, undefined, charger?.serial);
  if (explicit?.onePiece !== undefined) return explicit;

  const holder = await readSerial(transport, 0xc9);
  const detection = hardwareFromTypes(chargerType, holder?.type, charger?.serial ?? holder?.serial);
  if (detection !== null) return detection;
  return charger?.serial === undefined ? null : { serial: charger.serial };
}
