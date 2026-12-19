import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

/// Pastille de profil : photo si elle existe, sinon l'initiale (ou les initiales).
class UserAvatar extends StatelessWidget {
  final Uint8List? bytes;
  final String initials;
  final double radius;
  final Color? background;
  final Color foreground;
  const UserAvatar({super.key, required this.bytes, required this.initials, this.radius = 22, this.background, this.foreground = Colors.white});
  @override
  Widget build(BuildContext context) => CircleAvatar(
        radius: radius,
        backgroundColor: background ?? Theme.of(context).colorScheme.primary,
        backgroundImage: bytes == null ? null : MemoryImage(bytes!),
        child: bytes != null ? null : Text(initials, style: TextStyle(color: foreground, fontWeight: FontWeight.w700, fontSize: radius * .8)),
      );
}

/// Taille maximale acceptée par le serveur (image après compression).
const avatarMaxBytes = 150000;

/// Ouvre la galerie ; l'image est réduite et compressée (≈ 40 Ko). Remplaçable dans les tests.
typedef AvatarPicker = Future<Uint8List?> Function();
AvatarPicker avatarPicker = () async {
  final f = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 384, maxHeight: 384, imageQuality: 70);
  return f?.readAsBytes();
};

/// Octets → data-URL envoyée au serveur (JPEG).
String avatarDataUrl(Uint8List b) => 'data:image/jpeg;base64,${base64Encode(b)}';

/// data-URL du serveur → octets (null si absent ou illisible).
Uint8List? avatarFromDataUrl(Object? v) {
  if (v is! String) return null;
  final i = v.indexOf('base64,');
  if (i < 0) return null;
  try {
    return base64Decode(v.substring(i + 7));
  } catch (_) {
    return null;
  }
}
