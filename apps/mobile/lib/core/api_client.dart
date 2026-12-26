import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiException implements Exception {
  final int? status;
  final String message;
  const ApiException(this.message, {this.status});
  bool get isNetwork => status == null;
  @override
  String toString() => 'ApiException($status, $message)';
}

/// Client unique de l'API de l'église. Le jeton n'est jamais journalisé.
class ApiClient {
  final String baseUrl;
  final http.Client _http;
  String? token;

  ApiClient({required this.baseUrl, http.Client? client}) : _http = client ?? http.Client();

  Uri _uri(String path) => Uri.parse(baseUrl).resolve(path);
  Map<String, String> get _headers => {
        'content-type': 'application/json',
        if (token != null) 'authorization': 'Bearer $token',
      };

  Future<dynamic> _send(Future<http.Response> Function() call) async {
    final http.Response r;
    try {
      r = await call().timeout(const Duration(seconds: 15));
    } catch (_) {
      throw const ApiException('network');
    }
    dynamic body;
    try {
      body = r.body.isEmpty ? null : jsonDecode(utf8.decode(r.bodyBytes));
    } catch (_) {
      body = null;
    }
    if (r.statusCode >= 400) {
      final msg = body is Map && body['error'] is String ? body['error'] as String : 'error';
      throw ApiException(msg, status: r.statusCode);
    }
    return body;
  }

  /// Tableau de bord dans l'app : le serveur transforme le jeton en cookie pour la vue web (voir /api/auth/app-session).
  Uri get dashboardEntry => _uri('/api/auth/app-session');
  Map<String, String> get authHeaders => {if (token != null) 'authorization': 'Bearer $token'};
  Future<void> openWebSession() async => await _send(() => _http.post(dashboardEntry, headers: authHeaders));
  Future<List<int>> download(Uri url) async {
    final r = await _http.get(url, headers: authHeaders).timeout(const Duration(seconds: 30));
    if (r.statusCode >= 400) throw ApiException('error', status: r.statusCode);
    return r.bodyBytes;
  }

  Future<Map<String, dynamic>> getConfig() async =>
      (await _send(() => _http.get(_uri('/api/config'), headers: _headers))) as Map<String, dynamic>;

  Future<String> login(String email, String password) async {
    final b = await _send(() => _http.post(_uri('/api/auth/login'),
        headers: _headers, body: jsonEncode({'email': email, 'password': password, 'client': 'mobile'})));
    return (b as Map)['token'] as String;
  }

  Future<String> register(String email, String displayName, String password) async {
    final b = await _send(() => _http.post(_uri('/api/auth/register'),
        headers: _headers, body: jsonEncode({'email': email, 'displayName': displayName, 'password': password, 'acceptTerms': true, 'client': 'mobile'})));
    return (b as Map)['token'] as String;
  }

  Future<Map<String, dynamic>> me() async =>
      (await _send(() => _http.get(_uri('/api/auth/me'), headers: _headers))) as Map<String, dynamic>;

  Future<void> logout() async {
    await _send(() => _http.post(_uri('/api/auth/logout'), headers: _headers, body: '{}'));
  }

  Future<Map<String, dynamic>> daily([String? date]) async => (await _send(() =>
      _http.get(_uri('/api/daily${date == null ? '' : '?date=$date'}'), headers: _headers))) as Map<String, dynamic>;

  Future<List<Map<String, dynamic>>> announcements() async =>
      ((await _send(() => _http.get(_uri('/api/announcements'), headers: _headers))) as List).cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> events() async =>
      ((await _send(() => _http.get(_uri('/api/events'), headers: _headers))) as List).cast<Map<String, dynamic>>();

  Future<Map<String, dynamic>> registerEvent(String id) async =>
      (await _send(() => _http.post(_uri('/api/events/$id/register'), headers: _headers, body: '{}'))) as Map<String, dynamic>;

  Future<Map<String, dynamic>> unregisterEvent(String id) async =>
      (await _send(() => _http.delete(_uri('/api/events/$id/register'), headers: _headers))) as Map<String, dynamic>;

  Future<List<Map<String, dynamic>>> groups() async =>
      ((await _send(() => _http.get(_uri('/api/groups'), headers: _headers))) as List).cast<Map<String, dynamic>>();

  Future<List<Map<String, dynamic>>> media() async =>
      ((await _send(() => _http.get(_uri('/api/media'), headers: _headers))) as List).cast<Map<String, dynamic>>();

  /// Appel JSON générique (profil, demandes) : renvoie le corps décodé.
  Future<dynamic> call(String method, String path, [Object? body]) {
    final uri = _uri(path);
    final b = body == null ? null : jsonEncode(body);
    return _send(() => switch (method) {
          'GET' => _http.get(uri, headers: _headers),
          'POST' => _http.post(uri, headers: _headers, body: b ?? '{}'),
          'PATCH' => _http.patch(uri, headers: _headers, body: b ?? '{}'),
          'PUT' => _http.put(uri, headers: _headers, body: b ?? '{}'),
          'DELETE' => _http.delete(uri, headers: _headers),
          _ => throw ArgumentError(method),
        });
  }
}
