// Check builds only: patches the installed copy of react-native-ble-manager so that it talks to CoreBluetoothMock.
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIBRARY = join(HERE, '../../../node_modules/react-native-ble-manager');
const IOS = join(LIBRARY, 'ios');
const MOCK_VERSION = '1.1.1';

function patch(path, replacements) {
  let text = readFileSync(path, 'utf8');
  for (const [from, to] of replacements) {
    const next = text.replaceAll(from, to);
    if (next === text) throw new Error(`${path}: nothing matches ${from}`);
    text = next;
  }
  writeFileSync(path, text);
}

patch(join(LIBRARY, 'RNBleManager.podspec'), [['  install_modules_dependencies(s)', `  s.dependency 'CoreBluetoothMock', '${MOCK_VERSION}'\n  install_modules_dependencies(s)`]]);

for (const name of readdirSync(IOS).filter((file) => file.endsWith('.swift'))) {
  const path = join(IOS, name);
  const text = readFileSync(path, 'utf8');
  writeFileSync(path, text.replaceAll('import CoreBluetooth\n', 'import CoreBluetoothMock\n'));
}
patch(join(IOS, 'SwiftBleManager.swift'), [['CBCentralManager(\n', 'MockBand.central(\n']]);
patch(join(IOS, 'BleManager.mm'), [['return [SwiftBleManager getCentralManager]', 'return (CBCentralManager *)(id)[SwiftBleManager getCentralManager]']]);
copyFileSync(join(HERE, 'MockBand.swift'), join(IOS, 'MockBand.swift'));
console.log('react-native-ble-manager now uses CoreBluetoothMock');
