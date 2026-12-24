import {
  assert,
  clearStore,
  createMockedFunction,
  dataSourceMock,
  describe,
  newMockEvent,
  test
} from "matchstick-as/assembly";
import { Address, DataSourceContext, ethereum } from "@graphprotocol/graph-ts";
import { configuredHooksTemplateContextKey } from "../src/factory-context";
import {
  generateHooksTemplateId,
  getOrCreateHooksTemplate
} from "../src/hooks-template-domain";

const STORED_INIT_CODE = Address.fromString(
  "0x0000000000000000000000000000000000004001"
);

describe("hooks template identity", () => {
  test("leaves unsupported instance versions unclassified", () => {
    clearStore();
    let instance = Address.fromString("0x0000000000000000000000000000000000004002");
    createMockedFunction(instance, "version", "version():(string)")
      .returns([ethereum.Value.fromString("AuctionHooks")]);
    let template = getOrCreateHooksTemplate(newMockEvent(), STORED_INIT_CODE, "test", null, instance);
    assert.fieldEquals("HooksTemplate", template.id, "version", "AuctionHooks");
    assert.fieldEquals("HooksTemplate", template.id, "kind", "Unknown");
    assert.entityCount("IndexerDiagnostic", 1);
  });

  test("classifies configured stored initcode without calling version", () => {
    clearStore();
    let context = new DataSourceContext();
    context.setString(
      configuredHooksTemplateContextKey(STORED_INIT_CODE),
      "OpenTermHooks|OpenTerm"
    );
    dataSourceMock.setContext(context);

    getOrCreateHooksTemplate(newMockEvent(), STORED_INIT_CODE, "test");

    let id = generateHooksTemplateId(STORED_INIT_CODE);
    assert.fieldEquals(
      "HooksTemplate",
      id,
      "address",
      STORED_INIT_CODE.toHexString()
    );
    assert.fieldEquals("HooksTemplate", id, "version", "OpenTermHooks");
    assert.fieldEquals("HooksTemplate", id, "kind", "OpenTerm");
    assert.fieldEquals("HooksTemplate", id, "abiFamily", "test");
    assert.fieldEquals("HooksTemplate", id, "invalidatesDetachedCredentials", "false");
    context.setString(configuredHooksTemplateContextKey(STORED_INIT_CODE), "OpenTermHooks|OpenTerm|invalidate");
    dataSourceMock.setContext(context);
    getOrCreateHooksTemplate(newMockEvent(), STORED_INIT_CODE, "test");
    assert.fieldEquals("HooksTemplate", id, "invalidatesDetachedCredentials", "true");
    assert.entityCount("IndexerDiagnostic", 0);
    dataSourceMock.resetValues();
  });
});
