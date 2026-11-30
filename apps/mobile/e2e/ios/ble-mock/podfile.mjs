// Check builds only: adds CoreBluetoothMock to the generated Podfile, pinned to a commit.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PODFILE = join(dirname(fileURLToPath(import.meta.url)), '../../../ios/Podfile');
const ANCHOR = '  use_expo_modules!\n';
const POD = "  pod 'CoreBluetoothMock', :git => 'https://github.com/NordicSemiconductor/IOS-CoreBluetooth-Mock.git', :commit => '96a8c75a29148f9bb506da0d29ff80eb0fbe7a17'\n";

const text = readFileSync(PODFILE, 'utf8');
if (!text.includes(ANCHOR)) throw new Error('the Podfile no longer calls use_expo_modules!');
writeFileSync(PODFILE, text.replace(ANCHOR, ANCHOR + POD));
