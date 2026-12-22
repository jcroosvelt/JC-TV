import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:material_ui/material_ui.dart';

/// Image du logo de l'église. Application Android : fichier embarqué à la compilation (assets/church/logo.jpg).
/// Application web (PWA) : un seul build sert toutes les églises, le logo est donc lu sur le serveur de l'église (/logo.jpg).
Widget churchLogoImage({required double size}) {
  const align = Alignment(0, -0.6);
  Widget none(BuildContext _, Object _, StackTrace? _) => const SizedBox.shrink();
  if (kIsWeb) return Image.network('/logo.jpg', width: size, height: size, fit: BoxFit.cover, alignment: align, excludeFromSemantics: true, errorBuilder: none);
  return Image.asset('assets/church/logo.jpg', width: size, height: size, fit: BoxFit.cover, alignment: align, excludeFromSemantics: true, errorBuilder: none);
}
