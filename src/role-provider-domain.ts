import { Bytes } from "@graphprotocol/graph-ts";
import { RoleProviderInstance } from "../generated/schema";

// Attachments are per hooks instance. The same provider can serve many hooks.
export function getOrCreateRoleProviderInstance(address: Bytes): RoleProviderInstance {
  let id = address.toHexString();
  let provider = RoleProviderInstance.load(id);
  if (provider == null) {
    provider = new RoleProviderInstance(id);
    provider.address = address;
    provider.kind = "UNKNOWN";
    provider.save();
  }
  return provider;
}
