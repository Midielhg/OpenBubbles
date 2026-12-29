import 'dart:convert';
import 'dart:typed_data';

import 'package:bluebubbles/helpers/helpers.dart';
import 'package:bluebubbles/services/backend/browser_passwords.dart';
import 'package:bluebubbles/src/rust/api/api.dart' as api;
import 'package:bluebubbles/src/rust/lib.dart' as lib;
import 'package:bluebubbles/utils/logger/logger.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:universal_io/io.dart';

class ExportedLogin {
  const ExportedLogin({
    required this.title,
    required this.url,
    required this.username,
    required this.password,
    this.notes = "",
    this.otpAuth = "",
  });

  final String title;
  final String url;
  final String username;
  final String password;
  final String notes;
  final String otpAuth;
}

class GroupExport {
  final List<ExportedLogin> logins = [];

  /// Logins left out because their password isn't readable text.
  int unreadable = 0;

  /// Logins exported without their title, notes and verification code, or without a code that the
  /// otpauth format can't describe.
  int incomplete = 0;
}

/// Exports one shared group to a CSV file with the columns Apple's Passwords app uses, which other
/// password managers can import. The file is plain text, so it's only written after Windows Hello.
class PasswordExport {
  static bool get supported => Platform.isWindows;

  /// Every saved login in the group, one row per website. Verification codes and notes saved
  /// without a password get a row of their own. [dataOf] decodes a login's Passwords app details.
  static GroupExport collect({
    required String groupId,
    required Map<String, (String?, api.PasswordRawEntry)> passwords,
    required Map<String, (String?, api.PasswordManagerMeta)> metas,
    required api.PasswordManagerMetaData Function(api.PasswordManagerMeta) dataOf,
  }) {
    final out = GroupExport();
    String key(String site, String user) => "${site.trim().toLowerCase()}\u0000${user.trim().toLowerCase()}";
    bool inGroup(String? group) => (group ?? "").trim() == groupId.trim();

    final details = <String, List<api.PasswordManagerMeta>>{};
    for (final (group, meta) in metas.values) {
      if (inGroup(group)) details.putIfAbsent(key(meta.srvr, meta.acct), () => []).add(meta);
    }

    void add(String site, String user, String password, api.PasswordManagerMeta? meta) {
      api.PasswordManagerMetaData? data;
      var otp = "";
      var complete = true;
      if (meta != null) {
        try {
          data = dataOf(meta);
          final totp = data.totp;
          if (totp != null) {
            otp = otpAuthUri(totp, site: site, account: user);
            complete = otp.isNotEmpty;
          }
        } catch (_) {
          complete = false;
        }
      }
      final title = _text(data?.title);
      final notes = _text(data?.notes);
      // details with no password behind them only matter when they hold something of their own
      if (password.isEmpty && otp.isEmpty && notes.isEmpty && complete) return;
      if (!complete) out.incomplete++;
      out.logins.add(ExportedLogin(
        title: title.isNotEmpty ? title : site,
        url: _url(site),
        username: user,
        password: password,
        notes: notes,
        otpAuth: otp,
      ));
    }

    for (final (group, raw) in passwords.values) {
      if (!inGroup(group)) continue;
      final found = details[key(raw.srvr, raw.acct)];
      final meta = found == null || found.isEmpty ? null : found.removeAt(0);
      final String password;
      try {
        password = utf8.decode(raw.data);
      } on FormatException {
        out.unreadable++;
        continue;
      }
      add(raw.srvr, raw.acct, password, meta);
    }
    for (final meta in details.values.expand((m) => m)) {
      add(meta.srvr, meta.acct, "", meta);
    }
    out.logins.sort((a, b) {
      final byTitle = a.title.toLowerCase().compareTo(b.title.toLowerCase());
      return byTitle != 0 ? byTitle : a.username.toLowerCase().compareTo(b.username.toLowerCase());
    });
    return out;
  }

  static String toCsv(List<ExportedLogin> logins) {
    String field(String value) =>
        RegExp(r'[",\r\n]').hasMatch(value) || value != value.trim() ? '"${value.replaceAll('"', '""')}"' : value;
    final List<List<String>> rows = [
      ["Title", "URL", "Username", "Password", "Notes", "OTPAuth"],
      for (final l in logins) [l.title, l.url, l.username, l.password, l.notes, l.otpAuth],
    ];
    return rows.map((r) => "${r.map(field).join(",")}\r\n").join();
  }

  /// Empty when the format can't describe the code (an unknown algorithm, or a start date other
  /// than 1970, which would make the exported code wrong).
  static String otpAuthUri(api.PasswordManagerTotp totp, {required String site, required String account}) {
    final algorithm = const {0: "SHA1", 1: "SHA256", 2: "SHA512"}[totp.algorithm];
    if (algorithm == null || totp.secret.isEmpty || totp.initialDate != 0) return "";
    final issuer = (totp.issuer ?? "").trim().isNotEmpty ? totp.issuer!.trim() : site;
    final name = (totp.accountName ?? "").trim().isNotEmpty ? totp.accountName!.trim() : account;
    final e = Uri.encodeComponent;
    return "otpauth://totp/${e(issuer)}:${e(name)}?secret=${base32(totp.secret)}&issuer=${e(issuer)}"
        "&algorithm=$algorithm&digits=${totp.digits}&period=${totp.period}";
  }

  static String base32(Uint8List bytes) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    final out = StringBuffer();
    var buffer = 0, bits = 0;
    for (final b in bytes) {
      buffer = ((buffer << 8) | b) & 0xFFFF;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out.write(alphabet[(buffer >> bits) & 31]);
      }
    }
    if (bits > 0) out.write(alphabet[(buffer << (5 - bits)) & 31]);
    return out.toString();
  }

  static String _url(String site) => site.contains("://") || !site.contains(".") ? site : "https://$site/";

  static String _text(Uint8List? bytes) => bytes == null ? "" : utf8.decode(bytes, allowMalformed: true).trim();

  /// Whether a file saved here is uploaded by OneDrive.
  static bool isInOneDrive(String path, Map<String, String> environment) {
    for (final name in ["OneDrive", "OneDriveCommercial", "OneDriveConsumer"]) {
      final root = environment[name];
      if (root != null && root.isNotEmpty && p.windows.isWithin(root, path)) return true;
    }
    return false;
  }

  static Future<bool> _confirm(BuildContext context, String title, String text, String action) async {
    return await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
            backgroundColor: context.theme.colorScheme.properSurface,
            title: Text(title, style: context.theme.textTheme.titleLarge),
            content: Text(text, style: context.textTheme.bodyLarge),
            actions: [
              TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text("Cancel")),
              TextButton(onPressed: () => Navigator.of(context).pop(true), child: Text(action)),
            ],
          ),
        ) ??
        false;
  }

  /// Confirms, checks Windows Hello, asks where to save, then writes the file.
  static Future<void> run(
    BuildContext context, {
    required lib.ArcPasswordManagerDefaultAnisetteProvider provider,
    required String groupId,
    required String groupName,
  }) async {
    try {
      if (!await _confirm(
        context,
        "Export $groupName?",
        "Every password in this group will be saved to a file that isn't protected: anyone who opens it can "
            "read them. Delete it as soon as you've used it.\n\nPasskeys can't be exported.",
        "Export",
      )) return;
      if (!await BrowserPasswords.confirmWithHello("Export the passwords in $groupName")) {
        showSnackbar("Export", "Nothing was exported, because Windows Hello didn't confirm it was you.");
        return;
      }

      final result = collect(
        groupId: groupId,
        passwords: await api.getPasswords(passwords: provider),
        metas: await api.getPasswordsMeta(passwords: provider),
        dataOf: (meta) => meta.getPasswordData(),
      );
      if (result.logins.isEmpty) {
        showSnackbar("Export", "This group has no passwords to export.");
        return;
      }

      final picked = await FilePicker.platform.saveFile(
        dialogTitle: "Save the passwords in $groupName",
        initialDirectory: (await getDownloadsDirectory())?.path,
        fileName: "${groupName.replaceAll(RegExp(r'[<>:"/\\|?*]'), "-")} passwords.csv",
        type: FileType.custom,
        allowedExtensions: ["csv"],
      );
      if (picked == null) return;
      final path = picked.toLowerCase().endsWith(".csv") ? picked : "$picked.csv";
      // the save dialog only asked about replacing the name as it was typed
      if (path != picked && await File(path).exists()) {
        showSnackbar("Export", "${p.basename(path)} already exists there. Choose another name.");
        return;
      }
      if (isInOneDrive(path, Platform.environment)) {
        if (!context.mounted) return;
        if (!await _confirm(
          context,
          "Save to OneDrive?",
          "This folder is uploaded to OneDrive, so a copy of these passwords would be stored there too, and "
              "could stay in its recycle bin after you delete the file.",
          "Save Anyway",
        )) return;
      }

      await File(path).writeAsString(toCsv(result.logins), flush: true);
      showSnackbar(
        "Export finished",
        "Saved ${result.logins.length} logins to ${p.basename(path)}."
            "${result.unreadable > 0 ? " ${result.unreadable} couldn't be read and were left out." : ""}"
            "${result.incomplete > 0 ? " ${result.incomplete} are missing their code or notes." : ""}"
            " Delete the file when you're done with it.",
        durationMs: 8000,
      );
    } catch (e) {
      // only the kind of error: its text could quote what was being written
      Logger.error("Password export failed: ${e.runtimeType}");
      showSnackbar("Export", "The export failed. Check that you can save files in that folder.");
    }
  }
}
