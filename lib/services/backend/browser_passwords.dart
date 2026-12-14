import 'dart:async';
import 'dart:convert';
import 'dart:ffi';
import 'dart:math';
import 'dart:typed_data';

import 'package:bluebubbles/database/database.dart';
import 'package:bluebubbles/database/models.dart';
import 'package:bluebubbles/app/layouts/settings/pages/passwords/password_models.dart';
import 'package:bluebubbles/app/layouts/settings/pages/passwords/recently_deleted_store.dart';
import 'package:bluebubbles/services/backend/verification_codes.dart';
import 'package:bluebubbles/services/backend/webauthn.dart';
import 'package:bluebubbles/services/ui/passwords/passwords_quick_open.dart';
import 'package:bluebubbles/services/rustpush/rustpush_service.dart';
import 'package:bluebubbles/services/services.dart';
import 'package:bluebubbles/src/rust/api/api.dart' as api;
import 'package:bluebubbles/src/rust/lib.dart' as lib;
import 'package:bluebubbles/utils/logger/logger.dart';
import 'package:collection/collection.dart';
import 'package:ffi/ffi.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path/path.dart' as p;
import 'package:universal_io/io.dart';
import 'package:uuid/uuid.dart';
import 'package:win32/win32.dart';

/// Windows: lets the Passwords browser extension (browser_extension/) fill iCloud
/// passwords on websites.
///
/// Chrome/Edge start openbubbles_password_host.exe for that extension only (the host manifest
/// written here allows just its fixed ID). The host relays the extension's messages to the loopback
/// server below, first proving itself with a random per-launch token stored in
/// %LOCALAPPDATA%\OpenBubbles\browser-bridge.txt, which only this Windows user can read.
///
/// The page address comes from the browser, not the page, and a password is only handed out for
/// the site it was saved for.
class BrowserPasswords {
  static const extensionId = "odfmlmhmmoamgcgboaclpookgfjnehin";
  static const hostName = "com.openbubbles.passwords";
  static const firefoxExtensionId = "passwords@openbubbles";

  /// The Firefox copy of the extension (same files, Firefox manifest).
  static String get firefoxExtensionDir => p.join(p.dirname(Platform.resolvedExecutable), "browser_extension_firefox");
  static const _authWindow = Duration(minutes: 10);
  static const _maxFrame = 1024 * 1024;

  static ServerSocket? _server;
  static String? _token;
  static DateTime? _authorizedUntil;
  static Future<bool>? _authInFlight;

  static bool get supported => !kIsWeb && Platform.isWindows;

  /// Folder users pick in the browser's "Load unpacked".
  static String get extensionDir => p.join(p.dirname(Platform.resolvedExecutable), "browser_extension");
  static String get _hostExe => p.join(p.dirname(Platform.resolvedExecutable), "openbubbles_password_host.exe");
  static String get _dataDir => p.join(Platform.environment["LOCALAPPDATA"] ?? "", "OpenBubbles");
  static File get _bridgeFile => File(p.join(_dataDir, "browser-bridge.txt"));

  static bool get running => _server != null;

  static Future<void> start() async {
    if (!supported || _server != null || !ss.settings.browserPasswordFill.value) return;
    if ((Platform.environment["LOCALAPPDATA"] ?? "").isEmpty) return;
    try {
      final random = Random.secure();
      _token = List.generate(32, (_) => random.nextInt(256).toRadixString(16).padLeft(2, "0")).join();
      _server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
      _server!.listen(_handleClient);
      await Directory(_dataDir).create(recursive: true);
      await _bridgeFile.writeAsString("${_server!.port}\n$_token\n", flush: true);
      await _registerHost();
      Logger.info("Browser password bridge listening on ${_server!.port}");
      // the browser's helper finds the app through this file; put it back if something removed or
      // replaced it (e.g. another copy of the app starting and quitting during an update)
      _watchdog?.cancel();
      _watchdog = Timer.periodic(const Duration(minutes: 1), (_) => _checkBridgeFile());
    } catch (e, s) {
      Logger.error("Couldn't start the browser password bridge", error: e, trace: s);
      await stop();
    }
  }

  static Timer? _watchdog;

  static Future<String?> _bundledExtensionVersion() async {
    try {
      final manifest = jsonDecode(await File(p.join(extensionDir, "manifest.json")).readAsString());
      return manifest is Map ? manifest["version"]?.toString() : null;
    } catch (_) {
      return null;
    }
  }

  static Future<void> _checkBridgeFile() async {
    final server = _server;
    final token = _token;
    if (server == null || token == null) return;
    final expected = "${server.port}\n$token\n";
    try {
      if (await _bridgeFile.exists() && await _bridgeFile.readAsString() == expected) return;
      Logger.warn("Browser password bridge file was missing or stale; rewriting it");
      await Directory(_dataDir).create(recursive: true);
      await _bridgeFile.writeAsString(expected, flush: true);
      await _registerHost();
    } catch (e) {
      Logger.warn("Couldn't check the browser password bridge file: $e");
    }
  }

  /// Starts the connection point again, with a fresh port and token.
  static Future<void> restart() async {
    await stop();
    await start();
  }

  static Future<void> stop() async {
    _watchdog?.cancel();
    _watchdog = null;
    final server = _server;
    _server = null;
    _token = null;
    _authorizedUntil = null;
    await server?.close();
    try {
      if (await _bridgeFile.exists()) await _bridgeFile.delete();
    } catch (_) {}
  }

  static Future<void> setEnabled(bool enabled) async {
    ss.settings.browserPasswordFill.value = enabled;
    await ss.saveSettings();
    if (enabled) {
      await start();
    } else {
      await stop();
    }
  }

  // ---------- native messaging host registration ----------

  static Future<void> _registerHost() async {
    final manifest = File(p.join(_dataDir, "$hostName.json"));
    await manifest.writeAsString(jsonEncode({
      "name": hostName,
      "description": "Passwords (OpenBubbles)",
      "path": _hostExe,
      "type": "stdio",
      "allowed_origins": ["chrome-extension://$extensionId/"],
    }));
    for (final browserKey in const [
      r"Software\Google\Chrome\NativeMessagingHosts",
      r"Software\Microsoft\Edge\NativeMessagingHosts",
      r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts",
    ]) {
      _setRegistryDefault("$browserKey\\$hostName", manifest.path);
    }
    // Firefox names allowed extensions by id, in its own manifest
    final firefoxManifest = File(p.join(_dataDir, "$hostName.firefox.json"));
    await firefoxManifest.writeAsString(jsonEncode({
      "name": hostName,
      "description": "Passwords (OpenBubbles)",
      "path": _hostExe,
      "type": "stdio",
      "allowed_extensions": [firefoxExtensionId],
    }));
    _setRegistryDefault("Software\\Mozilla\\NativeMessagingHosts\\$hostName", firefoxManifest.path);
  }

  static void _setRegistryDefault(String subKey, String value) {
    final key = calloc<IntPtr>();
    final subKeyPtr = subKey.toNativeUtf16();
    final valuePtr = value.toNativeUtf16();
    try {
      final created = RegCreateKeyEx(HKEY_CURRENT_USER, subKeyPtr, 0, nullptr,
          REG_OPEN_CREATE_OPTIONS.REG_OPTION_NON_VOLATILE, REG_SAM_FLAGS.KEY_SET_VALUE, nullptr, key, nullptr);
      if (created != WIN32_ERROR.ERROR_SUCCESS) {
        Logger.warn("Couldn't register browser host at $subKey ($created)");
        return;
      }
      RegSetValueEx(key.value, nullptr, 0, REG_VALUE_TYPE.REG_SZ, valuePtr.cast<Uint8>(), (value.length + 1) * 2);
      RegCloseKey(key.value);
    } finally {
      calloc.free(key);
      calloc.free(subKeyPtr);
      calloc.free(valuePtr);
    }
  }

  // ---------- connection handling ----------

  static void _handleClient(Socket socket) {
    var buffer = BytesBuilder(copy: false);
    var authenticated = false;

    void send(Map<String, dynamic> message) {
      final body = utf8.encode(jsonEncode(message));
      final header = ByteData(4)..setUint32(0, body.length, Endian.little);
      socket.add(header.buffer.asUint8List());
      socket.add(body);
    }

    Future<void> handle(Map<String, dynamic> message) async {
      if (!authenticated) {
        if (message["type"] == "hello" &&
            _token != null &&
            _constantTimeEquals(message["token"]?.toString() ?? "", _token!) &&
            (message["origin"] == "chrome-extension://$extensionId/" || message["origin"] == "moz-extension://$firefoxExtensionId/")) {
          authenticated = true;
        } else {
          socket.destroy();
        }
        return;
      }
      final id = message["id"];
      try {
        final result = await _handleRequest(message);
        send({"id": id, "result": result});
      } on _BridgeError catch (e) {
        send({"id": id, "error": e.code});
      } catch (e, s) {
        Logger.error("Browser password request failed", error: e, trace: s);
        send({"id": id, "error": "failed"});
      }
    }

    socket.listen((data) {
      buffer.add(data);
      var bytes = buffer.takeBytes();
      while (bytes.length >= 4) {
        final length = ByteData.sublistView(bytes, 0, 4).getUint32(0, Endian.little);
        if (length > _maxFrame) {
          socket.destroy();
          return;
        }
        if (bytes.length < 4 + length) break;
        final frame = bytes.sublist(4, 4 + length);
        bytes = bytes.sublist(4 + length);
        try {
          final decoded = jsonDecode(utf8.decode(frame));
          if (decoded is Map<String, dynamic>) handle(decoded);
        } catch (_) {
          socket.destroy();
          return;
        }
      }
      buffer = BytesBuilder(copy: false)..add(bytes);
    }, onError: (_) => socket.destroy(), cancelOnError: true);
  }

  static bool _constantTimeEquals(String a, String b) {
    if (a.length != b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a.codeUnitAt(i) ^ b.codeUnitAt(i);
    }
    return diff == 0;
  }

  // ---------- requests ----------

  static Future<Map<String, dynamic>> _handleRequest(Map<String, dynamic> message) async {
    if (!ss.settings.browserPasswordFill.value) throw _BridgeError("disabled");
    switch (message["type"]) {
      case "status":
        final passwords = await _passwords();
        return {
          "count": passwords.length,
          "version": (await PackageInfo.fromPlatform()).version,
          // the extension copy installed with the app, so an older loaded copy can update itself
          if (await _bundledExtensionVersion() case final v?) "extensionVersion": v,
        };
      case "lookup":
        final host = _pageHost(message["url"]);
        if (host == null) return {"accounts": []};
        // the same login is often saved for several of a site's addresses (e.g. account.apple.com
        // and idmsa.apple.com): list each user name + password once, under its best-matching site
        final seen = <String>{};
        final matches = (await _matches(host)).where((m) =>
            seen.add("${m.entry.acct.trim().toLowerCase()}\u0000${utf8.decode(m.entry.data, allowMalformed: true)}"));
        return {
          "accounts": matches
              .take(8)
              .map((m) => {"id": m.id, "username": m.entry.acct, "site": _siteHost(m.entry.srvr)})
              .toList(),
        };
      case "fill":
        final host = _pageHost(message["url"]);
        final credentialId = message["credentialId"]?.toString();
        if (host == null || credentialId == null) throw _BridgeError("not_found");
        final match = (await _matches(host)).firstWhereOrNull((m) => m.id == credentialId);
        // only hand out a password for the site it was saved for
        if (match == null) throw _BridgeError("not_found");
        if (!await _authorize(host)) throw _BridgeError("denied");
        return {
          "username": match.entry.acct,
          "password": utf8.decode(match.entry.data, allowMalformed: true),
        };
      case "checkSave":
        final host = _pageHost(message["url"]);
        if (host == null) return {"state": "none"};
        final password = message["password"]?.toString() ?? "";
        final username = await _resolveUsername(
          host,
          message["username"]?.toString().trim() ?? "",
          oldPassword: message["oldPassword"]?.toString() ?? "",
          hints: ((message["hints"] as List?) ?? const []).map((h) => h.toString()).toList(),
        );
        final found = await _existingLogin(host, username);
        return {"state": _saveState(found, password), "site": host, "username": username};
      case "save":
        final host = _pageHost(message["url"]);
        final username = message["username"]?.toString().trim() ?? "";
        final password = message["password"]?.toString() ?? "";
        if (host == null || password.isEmpty) throw _BridgeError("not_found");
        // if iCloud's sign-in is lost, the app asks to verify the account and then saves
        await pushService.withICloudSignIn(() => _save(host, username, password));
        return {"saved": true};
      case "open":
        // "Open Passwords" in the extension's popup
        PasswordsQuickOpen.open();
        return {};
      case "passkeys":
        final rpId = _passkeySite(message);
        final allow = ((message["allow"] as List?) ?? const []).map((e) => e.toString()).toSet();
        final forSite = await _passkeysFor(rpId);
        final list = forSite.where((p) => allow.isEmpty || allow.contains(WebAuthn.b64url(p.entry.klbl)));
        final manager = pushService.state!.icloudServices!.passwords!;
        return {
          // for the extension's popup when nothing matches
          "forSite": forSite.length,
          "total": (await api.getPasskeys(passwords: manager)).length,
          "passkeys": list.map((p) {
            final user = WebAuthn.readUserTag(p.entry.atag);
            return {
              "id": p.id,
              "username": user.name ?? user.displayName ?? "",
              "site": rpId,
            };
          }).toList(),
        };
      case "passkeyAssert":
        final rpId = _passkeySite(message);
        final passkey = (await _passkeysFor(rpId)).firstWhereOrNull((p) => p.id == message["passkeyId"]);
        if (passkey == null) throw _BridgeError("not_found");
        final verified = await _verifyUser(rpId, required: message["userVerification"] == "required");
        final assertion = WebAuthn.assert_(
          rpId: rpId,
          appleKey: passkey.entry.data,
          clientDataHash: WebAuthn.fromB64url(message["clientDataHash"].toString()),
          userVerified: verified,
        );
        final user = WebAuthn.readUserTag(passkey.entry.atag);
        return {
          "credentialId": WebAuthn.b64url(passkey.entry.klbl),
          "authenticatorData": WebAuthn.b64url(assertion.authenticatorData),
          "signature": WebAuthn.b64url(assertion.signature),
          if (user.id != null) "userHandle": WebAuthn.b64url(user.id!),
        };
      case "codes":
        // one-time-code boxes: recent texted codes (any site, like Safari), and which of this site's
        // logins have an authenticator code (the code itself comes with "fillCode")
        final host = _pageHost(message["url"]);
        if (host == null) return {"texted": [], "authenticator": []};
        return {"texted": _textedCodes(), "authenticator": await _authenticatorLogins(host)};
      case "codeUsed":
        // a texted code was filled on a site: Delete After Use (only codes still on offer)
        // ("codeId": "id" is the request's own id)
        final codeId = message["codeId"]?.toString() ?? "";
        if (_textedCodes().any((c) => c["id"] == codeId)) VerificationCodes.used(codeId.substring("__code__".length));
        return {};
      case "fillCode":
        final host = _pageHost(message["url"]);
        final credentialId = message["credentialId"]?.toString();
        if (host == null || credentialId == null) throw _BridgeError("not_found");
        final totp = (await _authenticatorFor(host)).firstWhereOrNull((t) => t.id == credentialId);
        if (totp == null) throw _BridgeError("not_found");
        if (!await _authorize(host)) throw _BridgeError("denied");
        final (code, _) = totp.totp.generateOtp();
        return {"code": code.toString().padLeft(totp.totp.digits, "0")};
      case "passkeyRegister":
        return await _registerPasskey(message);
      default:
        throw _BridgeError("unknown");
    }
  }

  static Future<Map<String, (String?, api.PasswordRawEntry)>> _passwords() async {
    final manager = pushService.state?.icloudServices?.passwords;
    if (manager == null || !pushService.cachedInClique) throw _BridgeError("not_ready");
    return await api.getPasswords(passwords: manager);
  }

  static Future<List<_Match>> _matches(String pageHost) async {
    final passwords = await _passwords();
    final pageSite = _registrable(pageHost);
    final manager = pushService.state!.icloudServices!.passwords!;

    // extra domains a password was saved for ("Also used on ...")
    final altDomains = <String, Set<String>>{};
    try {
      final metas = await api.getPasswordsMeta(passwords: manager);
      for (final meta in metas.values) {
        final data = meta.$2.getPasswordData();
        if (data.altDomains.isEmpty) continue;
        altDomains
            .putIfAbsent("${_registrable(_siteHost(meta.$2.srvr))}|${meta.$2.acct.trim().toLowerCase()}", () => {})
            .addAll(data.altDomains.map((d) => _registrable(_siteHost(d.domain))));
      }
    } catch (_) {}

    final matches = <_Match>[];
    for (final entry in passwords.entries) {
      final password = entry.value.$2;
      final host = _siteHost(password.srvr);
      if (host.isEmpty) continue;
      final site = _registrable(host);
      int score;
      if (host == pageHost) {
        score = 3;
      } else if (site == pageSite) {
        score = 2;
      } else if (altDomains["$site|${password.acct.trim().toLowerCase()}"]?.contains(pageSite) ?? false) {
        score = 1;
      } else {
        continue;
      }
      matches.add(_Match(entry.key, password, score));
    }
    matches.sort((a, b) => a.score != b.score ? b.score - a.score : b.entry.mdat - a.entry.mdat);
    return matches;
  }

  // ---------- saving ----------

  static bool _sameUser(String a, String b) => a.trim().toLowerCase() == b.trim().toLowerCase();

  /// Saved logins for this site and user name, best match (same host) first.
  static Future<List<_Match>> _existingLogin(String host, String username) async =>
      (await _matches(host)).where((m) => m.score >= 2 && _sameUser(m.entry.acct, username)).toList();

  /// The user name a captured password belongs to. Change-password pages usually have no user name
  /// box: find the saved login by the current password typed on the form, a user name shown on the
  /// page, or the site's only login.
  static Future<String> _resolveUsername(String host, String username,
      {String oldPassword = "", List<String> hints = const []}) async {
    if (username.isNotEmpty) return username;
    final logins = (await _matches(host)).where((m) => m.score >= 2).toList();
    String? only(Iterable<_Match> candidates) {
      final names = candidates.map((m) => m.entry.acct.trim().toLowerCase()).toSet();
      return names.length == 1 ? candidates.first.entry.acct : null;
    }

    if (oldPassword.isNotEmpty) {
      final byOld = only(logins.where((m) => utf8.decode(m.entry.data, allowMalformed: true) == oldPassword));
      if (byOld != null) return byOld;
    }
    final byHint = only(logins.where((m) => hints.any((h) => _sameUser(h, m.entry.acct))));
    if (byHint != null) return byHint;
    return only(logins) ?? "";
  }

  static String _saveState(List<_Match> found, String password) {
    if (found.isEmpty) return "new";
    final same = found.any((m) => utf8.decode(m.entry.data, allowMalformed: true) == password);
    return same ? "same" : "update";
  }

  static int _now() => DateTime.now().toUtc().millisecondsSinceEpoch;

  static String _newId([String? avoid]) {
    var id = const Uuid().v4().toUpperCase();
    while (id == avoid) {
      id = const Uuid().v4().toUpperCase();
    }
    return id;
  }

  /// Stores a login the way the Passwords editor does: the password record plus a password-manager
  /// record that carries its history, so it shows up properly on Apple devices too.
  /// Imports one login (from a browser's password export). Logins already saved for the site and
  /// user name are left alone. Returns true when it was added.
  static Future<bool> importLogin(String url, String username, String password) async {
    final manager = pushService.state?.icloudServices?.passwords;
    if (manager == null || !pushService.cachedInClique) throw _BridgeError("not_ready");
    final host = _pageHost(url.contains("://") ? url : "https://$url");
    if (host == null || password.isEmpty) return false;
    if ((await _existingLogin(host, username)).isNotEmpty) return false;
    final now = _now();
    final id = _newId();
    await Future.wait([
      api.savePassword(
        passwords: manager,
        id: id,
        entry: api.PasswordRawEntry(
          cdat: now,
          mdat: now,
          srvr: host,
          acct: username,
          agrp: "com.apple.cfnetwork",
          data: Uint8List.fromList(utf8.encode(password)),
        ),
      ),
      api.savePasswordMeta(passwords: manager, id: _newId(id), entry: _newMeta(id, host, username, password, now)),
    ]);
    return true;
  }

  static Future<void> _save(String host, String username, String password) async {
    final manager = pushService.state?.icloudServices?.passwords;
    if (manager == null || !pushService.cachedInClique) throw _BridgeError("not_ready");
    final found = await _existingLogin(host, username);
    if (_saveState(found, password) == "same") return;
    final now = _now();

    if (found.isEmpty) {
      final id = _newId();
      await Future.wait([
        api.savePassword(
          passwords: manager,
          id: id,
          entry: api.PasswordRawEntry(
            cdat: now,
            mdat: now,
            srvr: host,
            acct: username,
            agrp: "com.apple.cfnetwork",
            data: Uint8List.fromList(utf8.encode(password)),
          ),
        ),
        api.savePasswordMeta(passwords: manager, id: _newId(id), entry: _newMeta(id, host, username, password, now)),
      ]);
      Logger.info("Saved a new password for $host from the browser");
      return;
    }

    // update the existing login (in whatever group it lives in)
    final existing = found.first;
    await _updateLogin(manager, existing.id, existing.entry, password, now);
    Logger.info("Updated the saved password for $host from the browser");
  }

  /// Changes a saved login's password, adding the change to its history like the Passwords app does.
  static Future<void> _updateLogin(lib.ArcPasswordManagerDefaultAnisetteProvider manager, String id,
      api.PasswordRawEntry entry, String password, int now) async {
    final existing = _Match(id, entry, 0);
    final passwords = await api.getPasswords(passwords: manager);
    final group = passwords[existing.id]?.$1;
    final oldPassword = utf8.decode(existing.entry.data, allowMalformed: true);
    final site = _registrable(_siteHost(existing.entry.srvr));
    final metas = await api.getPasswordsMeta(passwords: manager);
    final meta = metas.entries.firstWhereOrNull((e) =>
        e.value.$1 == group &&
        _registrable(_siteHost(e.value.$2.srvr)) == site &&
        _sameUser(e.value.$2.acct, existing.entry.acct));

    api.PasswordManagerMeta metaEntry;
    if (meta == null) {
      metaEntry = _newMeta(existing.id, existing.entry.srvr, existing.entry.acct, password, now);
    } else {
      final data = meta.value.$2.getPasswordData();
      metaEntry = api.PasswordManagerMeta(
        cdat: meta.value.$2.cdat,
        mdat: now,
        srvr: meta.value.$2.srvr,
        acct: meta.value.$2.acct,
        agrp: meta.value.$2.agrp,
        data: api.PasswordManagerMeta.getData(
          data: api.PasswordManagerMetaData(
            history: [
              ...data.history,
              api.PasswordManagerMetaChange(
                date: now,
                password: password,
                oldPassword: oldPassword,
                id: existing.id,
                typ: "pwch",
              ),
            ],
            altDomains: data.altDomains,
            totp: data.totp,
            ctxt: data.ctxt,
            title: data.title,
            notes: data.notes,
            formerlyShared: data.formerlyShared,
            ocpid: data.ocpid,
          ),
        ),
      );
    }

    await Future.wait([
      api.savePassword(
        passwords: manager,
        id: existing.id,
        group: group,
        entry: api.PasswordRawEntry(
          cdat: existing.entry.cdat,
          mdat: now,
          srvr: existing.entry.srvr,
          acct: existing.entry.acct,
          agrp: existing.entry.agrp,
          data: Uint8List.fromList(utf8.encode(password)),
        ),
      ),
      api.savePasswordMeta(passwords: manager, id: meta?.key ?? _newId(existing.id), entry: metaEntry, group: group),
    ]);
  }

  // ---------- IMCDesk sync (imcdesk_sync.dart) ----------

  static String siteHostOf(String server) => _siteHost(server);
  static String registrableOf(String host) => _registrable(host);

  /// Saves a new login from IMCDesk. Returns its id.
  static Future<String> syncCreate(String host, String username, String password) async {
    final manager = pushService.state!.icloudServices!.passwords!;
    final now = _now();
    final id = _newId();
    await Future.wait([
      api.savePassword(
        passwords: manager,
        id: id,
        entry: api.PasswordRawEntry(
          cdat: now,
          mdat: now,
          srvr: host,
          acct: username,
          agrp: "com.apple.cfnetwork",
          data: Uint8List.fromList(utf8.encode(password)),
        ),
      ),
      api.savePasswordMeta(passwords: manager, id: _newId(id), entry: _newMeta(id, host, username, password, now)),
    ]);
    return id;
  }

  /// Changes a login's password from IMCDesk, along with its copies for other addresses of the same
  /// site that had the same password.
  static Future<void> syncUpdate(String id, String password) async {
    final manager = pushService.state!.icloudServices!.passwords!;
    final passwords = await api.getPasswords(passwords: manager);
    final mine = passwords[id];
    if (mine == null) return;
    final now = _now();
    final old = mine.$2.data;
    final site = _registrable(_siteHost(mine.$2.srvr));
    final copies = passwords.entries.where((e) =>
        e.key != id &&
        e.value.$1 == mine.$1 &&
        _sameUser(e.value.$2.acct, mine.$2.acct) &&
        _registrable(_siteHost(e.value.$2.srvr)) == site &&
        listEquals(e.value.$2.data, old));
    await _updateLogin(manager, id, mine.$2, password, now);
    for (final copy in copies) {
      await api.savePassword(
        passwords: manager,
        id: copy.key,
        group: copy.value.$1,
        entry: api.PasswordRawEntry(
          cdat: copy.value.$2.cdat,
          mdat: now,
          srvr: copy.value.$2.srvr,
          acct: copy.value.$2.acct,
          agrp: copy.value.$2.agrp,
          data: Uint8List.fromList(utf8.encode(password)),
        ),
      );
    }
  }

  /// Deletes a login that was deleted in IMCDesk. It's kept in Recently Deleted for 30 days.
  static Future<void> syncDelete(String id) async {
    final manager = pushService.state!.icloudServices!.passwords!;
    final passwords = await api.getPasswords(passwords: manager);
    final mine = passwords[id];
    if (mine == null) return;
    final group = mine.$1;
    final site = _registrable(_siteHost(mine.$2.srvr));
    final copies = passwords.entries
        .where((e) =>
            e.key != id &&
            e.value.$1 == group &&
            _sameUser(e.value.$2.acct, mine.$2.acct) &&
            _registrable(_siteHost(e.value.$2.srvr)) == site &&
            listEquals(e.value.$2.data, mine.$2.data))
        .toList();
    final metas = await api.getPasswordsMeta(passwords: manager);
    final meta = metas.entries.firstWhereOrNull((e) =>
        e.value.$1 == group &&
        _registrable(_siteHost(e.value.$2.srvr)) == site &&
        _sameUser(e.value.$2.acct, mine.$2.acct));
    await RecentlyDeletedStore.remember(
      id: id,
      raw: mine.$2,
      copies: [for (final c in copies) CredentialCopy(id: c.key, raw: c.value.$2, group: c.value.$1)],
      group: group,
      metaId: meta?.key,
      meta: meta?.value.$2,
    );
    await Future.wait([
      api.deletePassword(passwords: manager, id: id, group: group),
      for (final c in copies) api.deletePassword(passwords: manager, id: c.key, group: c.value.$1),
      if (meta != null) api.deletePasswordMeta(passwords: manager, id: meta.key, group: group),
    ]);
  }

  static api.PasswordManagerMeta _newMeta(String id, String server, String username, String password, int now) =>
      api.PasswordManagerMeta(
        cdat: now,
        mdat: now,
        srvr: server,
        acct: username,
        agrp: "com.apple.password-manager",
        data: api.PasswordManagerMeta.getData(
          data: api.PasswordManagerMetaData(
            history: [
              api.PasswordManagerMetaChange(date: now, password: password, oldPassword: null, id: id, typ: "pwcr"),
            ],
            altDomains: const [],
            ctxt: const {},
          ),
        ),
      );

  // ---------- passkeys ----------

  /// The relying party ID for a passkey request, checked against the page address the browser
  /// reported: it must be that host or a parent domain of it (never just a public suffix).
  static String _passkeySite(Map<String, dynamic> message) {
    final uri = Uri.tryParse(message["url"]?.toString() ?? "");
    final rpId = message["rpId"]?.toString().toLowerCase() ?? "";
    if (uri == null || rpId.isEmpty || !rpId.contains(".") && rpId != "localhost") throw _BridgeError("denied");
    final host = uri.host.toLowerCase();
    final secure = uri.scheme == "https" || host == "localhost";
    if (!secure || !(host == rpId || host.endsWith(".$rpId"))) throw _BridgeError("denied");
    if (rpId != "localhost" && _registrable(rpId) != _registrable(host)) throw _BridgeError("denied");
    if (rpId.split(".").length < 2 || _twoPartSuffixes.contains(rpId)) throw _BridgeError("denied");
    return rpId;
  }

  static Future<List<({String id, String? group, api.Passkey entry})>> _passkeysFor(String rpId) async {
    final manager = pushService.state?.icloudServices?.passwords;
    if (manager == null || !pushService.cachedInClique) throw _BridgeError("not_ready");
    final passkeys = await api.getPasskeys(passwords: manager);
    return [
      for (final e in passkeys.entries)
        if (e.value.$2.labl.toLowerCase() == rpId) (id: e.key, group: e.value.$1, entry: e.value.$2),
    ];
  }

  /// Passkeys always confirm with Windows Hello (remembered for a few minutes), which is what lets
  /// them tell the site the user was verified. Without Windows Hello they can only sign in to sites
  /// that don't require it.
  static const _hello = MethodChannel("openbubbles/shortcuts");

  /// Windows Hello. The app's own prompt opens centered and on top even while OpenBubbles is in the
  /// tray or behind the browser (windows/runner/hello_prompt.cpp); the plugin's prompt is the fallback.
  static Future<bool> _helloPrompt(String reason) async {
    if (Platform.isWindows) {
      try {
        return await _hello.invokeMethod<bool>("verifyUser", reason) ?? false;
      } on PlatformException catch (e) {
        if (e.code != "unavailable") {
          Logger.warn("Windows Hello failed: $e");
          return false;
        }
      } on MissingPluginException catch (_) {}
    }
    try {
      return await LocalAuthentication().authenticate(localizedReason: reason);
    } catch (e) {
      Logger.warn("Windows Hello failed: $e");
      return false;
    }
  }

  static Future<bool> _verifyUser(String rpId, {required bool required}) async {
    final until = _authorizedUntil;
    if (until != null && DateTime.now().isBefore(until)) return true;
    final auth = LocalAuthentication();
    bool supported;
    try {
      supported = await auth.isDeviceSupported();
    } catch (_) {
      supported = false;
    }
    if (!supported) {
      if (required) throw _BridgeError("no_windows_hello");
      return false;
    }
    _authInFlight ??= _helloPrompt("Use your passkey for $rpId");
    final ok = await _authInFlight!;
    _authInFlight = null;
    if (!ok) throw _BridgeError("denied");
    _authorizedUntil = DateTime.now().add(_authWindow);
    return true;
  }

  /// Creates a passkey in iCloud Keychain (replacing this site's passkey for the same account).
  static Future<Map<String, dynamic>> _registerPasskey(Map<String, dynamic> message) async {
    final rpId = _passkeySite(message);
    final manager = pushService.state!.icloudServices!.passwords!;
    final user = (message["user"] as Map?) ?? const {};
    final userId = WebAuthn.fromB64url(user["id"]?.toString() ?? "");
    if (userId.isEmpty) throw _BridgeError("denied");
    final exclude = ((message["exclude"] as List?) ?? const []).map((e) => e.toString()).toSet();

    final existing = await _passkeysFor(rpId);
    if (existing.any((p) => exclude.contains(WebAuthn.b64url(p.entry.klbl)))) throw _BridgeError("exists");
    final verified = await _verifyUser(rpId, required: message["userVerification"] == "required");

    final key = WebAuthn.generateKey();
    final credentialId = WebAuthn.randomBytes(20);
    final same = existing.firstWhereOrNull((p) {
      final id = WebAuthn.readUserTag(p.entry.atag).id;
      return id != null && const ListEquality<int>().equals(id, userId);
    });
    final now = _now();
    await api.savePasskey(
      passwords: manager,
      id: same?.id ?? _newId(),
      group: same?.group,
      entry: api.Passkey(
        cdat: same?.entry.cdat ?? now,
        mdat: now,
        agrp: "com.apple.webkit.webauthn",
        labl: rpId,
        data: key,
        atag: WebAuthn.userTag(
          id: userId,
          name: user["name"]?.toString(),
          displayName: user["displayName"]?.toString(),
        ),
        klbl: credentialId,
      ),
    );
    Logger.info("Saved a new passkey for $rpId from the browser");

    final registration = WebAuthn.register(rpId: rpId, appleKey: key, credentialId: credentialId, userVerified: verified);
    return {
      "credentialId": WebAuthn.b64url(credentialId),
      "authenticatorData": WebAuthn.b64url(registration.authenticatorData),
      "attestationObject": WebAuthn.b64url(registration.attestationObject),
      "publicKey": WebAuthn.b64url(WebAuthn.spki(WebAuthn.publicPoint(key))),
    };
  }

  /// Optional Windows Hello check, remembered for a few minutes.
  static Future<bool> _authorize(String host) async {
    if (!ss.settings.browserPasswordFillRequireAuth.value) return true;
    final until = _authorizedUntil;
    if (until != null && DateTime.now().isBefore(until)) return true;
    _authInFlight ??= () async {
      try {
        if (!await LocalAuthentication().isDeviceSupported()) return true;
      } catch (_) {
        return true;
      }
      return _helloPrompt("Fill your password for $host");
    }();
    final ok = await _authInFlight!;
    _authInFlight = null;
    if (ok) _authorizedUntil = DateTime.now().add(_authWindow);
    return ok;
  }

  // ---------- one-time codes ----------

  static const _codeWindow = Duration(minutes: 5);

  /// Codes in messages received in the last few minutes, newest first.
  static List<Map<String, dynamic>> _textedCodes() {
    final since = DateTime.now().subtract(_codeWindow);
    final query = Database.messages
        .query(Message_.dateCreated.greaterThanDate(since).and(Message_.isFromMe.equals(false)))
        .order(Message_.dateCreated, flags: Order.descending)
        .build()
      ..limit = 20;
    final messages = query.find();
    query.close();
    final codes = <Map<String, dynamic>>[];
    final seen = <String>{};
    for (final m in messages) {
      final code = VerificationCodes.codeInMessage(m);
      if (code == null || m.guid == null || !seen.add(code)) continue;
      final handle = m.handle ?? (m.handleId != null ? Handle.findOne(originalROWID: m.handleId) : null);
      final from = handle?.displayName ?? "Messages";
      codes.add({"id": "__code__${m.guid}", "code": code, "from": from});
      if (codes.length == 3) break;
    }
    return codes;
  }

  static Future<List<({String id, String username, api.PasswordManagerTotp totp})>> _authenticatorFor(String host) async {
    final matches = (await _matches(host)).where((m) => m.score >= 2).toList();
    if (matches.isEmpty) return [];
    final manager = pushService.state!.icloudServices!.passwords!;
    final metas = await api.getPasswordsMeta(passwords: manager);
    final out = <({String id, String username, api.PasswordManagerTotp totp})>[];
    final seen = <String>{};
    for (final m in matches) {
      final site = _registrable(_siteHost(m.entry.srvr));
      final user = m.entry.acct.trim().toLowerCase();
      for (final meta in metas.values) {
        if (_registrable(_siteHost(meta.$2.srvr)) != site || meta.$2.acct.trim().toLowerCase() != user) continue;
        final totp = meta.$2.getPasswordData().totp;
        if (totp != null && seen.add(user)) out.add((id: m.id, username: m.entry.acct, totp: totp));
      }
    }
    return out;
  }

  static Future<List<Map<String, dynamic>>> _authenticatorLogins(String host) async {
    try {
      return [for (final t in await _authenticatorFor(host)) {"id": t.id, "username": t.username}];
    } catch (_) {
      return [];
    }
  }

  // ---------- site matching ----------

  static String? _pageHost(dynamic url) {
    final uri = Uri.tryParse(url?.toString() ?? "");
    if (uri == null || (uri.scheme != "https" && uri.scheme != "http") || uri.host.isEmpty) return null;
    return _stripWww(uri.host.toLowerCase());
  }

  static String _siteHost(String server) {
    var s = server.trim().toLowerCase();
    if (s.contains("://")) s = Uri.tryParse(s)?.host ?? s;
    s = s.split("/").first.split(":").first;
    return _stripWww(s);
  }

  static String _stripWww(String host) => host.startsWith("www.") ? host.substring(4) : host;

  static const _twoPartSuffixes = {
    "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "co.jp", "com.br",
    "com.mx", "com.ar", "com.co", "co.in", "co.za", "com.tr", "com.cn", "com.hk", "com.sg", "com.tw",
  };

  /// The part of a host name a site owns (e.g. "accounts.google.com" -> "google.com").
  static String _registrable(String host) {
    if (InternetAddress.tryParse(host) != null) return host;
    final parts = host.split(".");
    if (parts.length <= 2) return host;
    final lastTwo = parts.sublist(parts.length - 2).join(".");
    if (_twoPartSuffixes.contains(lastTwo)) return parts.sublist(parts.length - 3).join(".");
    return lastTwo;
  }
}

class _Match {
  _Match(this.id, this.entry, this.score);
  final String id;
  final api.PasswordRawEntry entry;
  final int score;
}

class _BridgeError implements Exception {
  _BridgeError(this.code);
  final String code;
}
