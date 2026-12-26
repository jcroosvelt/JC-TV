import '../../core/api_client.dart';

/// Adresse d'envoi d'un direct. La clé est un secret : gardée en mémoire seulement, jamais affichée ni enregistrée.
class Ingest {
  final String url, streamKey;
  const Ingest(this.url, this.streamKey);
}

/// Les étapes d'un direct côté serveur : entrée chez le fournisseur → annonce aux fidèles → clôture.
class BroadcastSession {
  final ApiClient api;
  BroadcastSession(this.api);

  String? _inputId, _mediaId;
  Ingest? ingest;

  /// Vrai entre l'annonce aux fidèles et la clôture.
  bool live = false;

  Future<bool> configured() async => (await api.call('GET', '/api/admin/live-inputs') as Map)['configured'] == true;

  Future<Ingest> prepare(String title, String rights) async {
    await abandon();
    final r = await api.call('POST', '/api/admin/live-inputs', {'title': title, 'rights': rights}) as Map;
    final i = r['ingest'] as Map;
    _inputId = r['id'] as String;
    _mediaId = r['mediaId'] as String;
    return ingest = Ingest(i['rtmpsUrl'] as String, i['streamKey'] as String);
  }

  Future<void> goLive() async {
    await api.call('PATCH', '/api/media/$_mediaId', {'status': 'published', 'liveStatus': 'live'});
    live = true;
  }

  Future<void> end() async {
    if (!live) return abandon();
    await api.call('PATCH', '/api/media/$_mediaId', {'status': 'published', 'liveStatus': 'ended'});
    live = false;
    _inputId = _mediaId = null;
    ingest = null;
  }

  /// Direct jamais annoncé : on supprime l'entrée pour ne rien laisser (ni coût) chez le fournisseur.
  Future<void> abandon() async {
    final id = _inputId;
    if (id == null || live) return;
    _inputId = _mediaId = null;
    ingest = null;
    try {
      await api.call('DELETE', '/api/admin/live-inputs/$id');
    } catch (_) {/* visible et supprimable depuis le tableau de bord */}
  }
}
