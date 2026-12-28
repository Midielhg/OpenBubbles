import 'dart:io';

import 'package:bluebubbles/services/backend/settings/settings_file_guard.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart';

void main() {
  late Directory dir;
  late File settings, backup;
  const good = '{"flutter.finishedSetup":true,"flutter.name":"\u00e9"}';

  setUp(() {
    dir = Directory.systemTemp.createTempSync("settings-guard");
    settings = File(join(dir.path, "shared_preferences.json"));
    backup = File(join(dir.path, "account-backup", "shared_preferences.json"));
  });
  tearDown(() => dir.deleteSync(recursive: true));

  test("damaged settings come back from the last good copy", () async {
    for (final damage in [List.filled(9790, 0), <int>[], good.codeUnits.sublist(0, 20), [0xff, 0xfe, 0x80]]) {
      settings.writeAsStringSync(good);
      await SettingsFileGuard.check(dir.path);
      settings.writeAsBytesSync(damage);
      await SettingsFileGuard.check(dir.path);
      expect(settings.readAsStringSync(), good);
      expect(backup.readAsStringSync(), good);
    }
  });

  test("the copy follows new settings", () async {
    settings.writeAsStringSync(good);
    await SettingsFileGuard.check(dir.path);
    settings.writeAsStringSync('{"a":1}');
    await SettingsFileGuard.check(dir.path);
    expect(backup.readAsStringSync(), '{"a":1}');
  });

  test("without a copy, a damaged file is set aside so the app can start", () async {
    settings.writeAsBytesSync(List.filled(100, 0));
    await SettingsFileGuard.check(dir.path);
    expect(settings.existsSync(), false);
    expect(File("${settings.path}.damaged").existsSync(), true);
  });

  test("a first launch creates nothing", () async {
    await SettingsFileGuard.check(dir.path);
    expect(dir.listSync(), isEmpty);
  });
}
