import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart';

/// Keeps settings from being lost when the PC loses power while they're being saved.
///
/// On desktop, shared_preferences overwrites its JSON file in place and can't start when the file is
/// unreadable. The account files next to it are looked after by rustpush's state_files.rs, which uses
/// the same backup folder (and empties it on sign-out).
class SettingsFileGuard {
  static const fileName = "shared_preferences.json";
  static const backupFolder = "account-backup";

  /// Restores the settings file if it's damaged, otherwise backs it up. Call before it's first read.
  static Future<void> check(String folder) async {
    try {
      final file = File(join(folder, fileName));
      if (!await file.exists()) return;
      final backup = File(join(folder, backupFolder, fileName));

      if (await _isReadable(file)) {
        await _replace(file, backup);
      } else if (await backup.exists() && await _isReadable(backup)) {
        await _replace(backup, file);
      } else {
        // no good copy: starting with default settings beats not starting
        await file.rename("${file.path}.damaged");
      }
    } catch (_) {
      // never keep the app from starting over a backup
    }
  }

  /// Throws if the file can't be opened: one that's in use for a moment isn't a damaged one.
  static Future<bool> _isReadable(File file) async {
    final bytes = await file.readAsBytes();
    try {
      return jsonDecode(utf8.decode(bytes)) is Map;
    } on FormatException {
      return false;
    }
  }

  static Future<void> _replace(File from, File to) async {
    await to.parent.create(recursive: true);
    final temp = File("${to.path}.saving");
    await temp.writeAsBytes(await from.readAsBytes(), flush: true);
    await temp.rename(to.path);
  }
}
