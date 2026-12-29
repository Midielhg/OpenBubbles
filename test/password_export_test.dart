import 'dart:convert';
import 'dart:typed_data';

import 'package:bluebubbles/app/layouts/settings/pages/passwords/password_export.dart';
import 'package:bluebubbles/app/layouts/settings/pages/passwords/password_import.dart';
import 'package:bluebubbles/src/rust/api/api.dart' as api;
import 'package:flutter_test/flutter_test.dart';

Uint8List b(String s) => Uint8List.fromList(utf8.encode(s));

api.PasswordRawEntry raw(String site, String user, Uint8List data) =>
    api.PasswordRawEntry(cdat: 0, mdat: 0, srvr: site, acct: user, agrp: "com.apple.cfnetwork", data: data);

api.PasswordManagerMeta meta(String site, String user, [String data = ""]) => api.PasswordManagerMeta(
    cdat: 0, mdat: 0, srvr: site, acct: user, agrp: "com.apple.password-manager", data: b(data));

api.PasswordManagerTotp totp({int algorithm = 0, int start = 0}) => api.PasswordManagerTotp(
    secret: b("12345678901234567890"), digits: 6, period: 30, initialDate: start, algorithm: algorithm);

api.PasswordManagerMetaData details({String? title, String? notes, api.PasswordManagerTotp? code}) =>
    api.PasswordManagerMetaData(
        history: [], altDomains: [], ctxt: {}, title: title == null ? null : b(title), notes: notes == null ? null : b(notes), totp: code);

void main() {
  GroupExport collect(Map<String, (String?, api.PasswordRawEntry)> passwords,
          [Map<String, (String?, api.PasswordManagerMeta)> metas = const {},
          Map<String, api.PasswordManagerMetaData> data = const {}]) =>
      PasswordExport.collect(
          groupId: "work", passwords: passwords, metas: metas, dataOf: (m) => data[utf8.decode(m.data)]!);

  test("only the chosen group is exported", () {
    final out = collect({
      "1": ("work", raw("a.com", "me", b("one"))),
      "2": ("family", raw("b.com", "me", b("two"))),
      "3": (null, raw("c.com", "me", b("three"))),
    }, {
      "m": ("family", meta("a.com", "me", "x")),
    }, {
      "x": details(notes: "family note"),
    });
    expect(out.logins.map((l) => l.password), ["one"]);
    expect(out.logins.single.notes, "");
  });

  test("details are matched, and codes without a password are kept", () {
    final out = collect({
      "1": ("work", raw("a.com", "Me", b("one"))),
    }, {
      "m1": ("work", meta("A.com", "me", "full")),
      "m2": ("work", meta("code.com", "me", "code")),
      "m3": ("work", meta("empty.com", "me", "empty")),
    }, {
      "full": details(title: "Alpha", notes: "line 1\nline 2"),
      "code": details(code: totp()),
      "empty": details(),
    });
    expect(out.logins.map((l) => l.title), ["Alpha", "code.com"]);
    expect(out.logins.first.notes, "line 1\nline 2");
    expect(out.logins.last.otpAuth, contains("secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&"));
    expect(out.incomplete, 0);
  });

  test("anything that can't be exported is counted, not dropped silently", () {
    final out = collect({
      "1": ("work", raw("bad.com", "me", Uint8List.fromList([0xff, 0xfe]))),
      "2": ("work", raw("odd.com", "me", b("two"))),
      "3": ("work", raw("broken.com", "me", b("three"))),
    }, {
      "m2": ("work", meta("odd.com", "me", "odd")),
      "m3": ("work", meta("broken.com", "me", "missing")),
    }, {
      "odd": details(code: totp(algorithm: 9)),
    });
    expect(out.unreadable, 1);
    expect(out.incomplete, 2);
    expect(out.logins.map((l) => l.password), ["three", "two"]);
    expect(PasswordExport.otpAuthUri(totp(start: 5000), site: "a.com", account: "me"), "");
  });

  test("awkward passwords survive an export and import", () {
    const passwords = ['a,b', 'say "hi"', ' spaces ', 'ñ€😀', 'two\nlines', '=1+1', "it's"];
    final csv = PasswordExport.toCsv([
      for (final password in passwords)
        ExportedLogin(title: "T, 1", url: "https://a.com/", username: "me", password: password, notes: '"n"'),
    ]);
    expect(PasswordImport.logins(csv).map((l) => l.password), passwords);
    expect(csv.split("\r\n").first, "Title,URL,Username,Password,Notes,OTPAuth");
  });

  test("OneDrive folders are recognised", () {
    const env = {"OneDrive": r"C:\Users\me\OneDrive - Work"};
    expect(PasswordExport.isInOneDrive(r"c:\users\me\onedrive - work\Desktop\x.csv", env), isTrue);
    expect(PasswordExport.isInOneDrive(r"C:\Users\me\Downloads\x.csv", env), isFalse);
    expect(PasswordExport.isInOneDrive(r"C:\Users\me\Downloads\x.csv", const {}), isFalse);
  });
}
