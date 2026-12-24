import { BigInt } from "@graphprotocol/graph-ts";

// One unit is 20 ppm. Older deployments emit whole basis points. Never
// reconstruct a units-based rate from the rounded compatibility fields.
export const UNITS_PER_BIP: i32 = 5;
export const UNITS_ABI = "hooks-v2-5-units";

export function rateUnits(raw: BigInt, abiFamily: string): BigInt {
  return abiFamily == UNITS_ABI ? raw : raw.times(BigInt.fromI32(UNITS_PER_BIP));
}

export function wholeBips(units: BigInt): BigInt {
  return units.div(BigInt.fromI32(UNITS_PER_BIP));
}
