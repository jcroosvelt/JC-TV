import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

import 'palette.dart';

class NavEntry {
  final String label;
  final IconData icon;
  const NavEntry(this.label, this.icon);
}

/// Barre de navigation « vague » : l'onglet actif sort de la barre dans une bulle, la découpe glisse sous lui.
class CurvedNavBar extends StatelessWidget {
  final List<NavEntry> items;
  final int index;
  final ValueChanged<int> onChanged;
  const CurvedNavBar({
    super.key,
    required this.items,
    required this.index,
    required this.onChanged,
  });

  static const _bubble = 58.0, _bar = 66.0, _side = 18.0, _lift = _bubble / 2;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
        child: SizedBox(
          height: _bar + _lift,
          child: LayoutBuilder(
            builder: (context, box) {
              final inner = box.maxWidth - 2 * _side;
              final slot = inner / items.length;
              return TweenAnimationBuilder<double>(
                tween: Tween(end: index.toDouble()),
                duration: const Duration(milliseconds: 420),
                curve: Curves.easeOutCubic,
                builder: (context, pos, _) {
                  final cx = (_side + slot * (pos + 0.5))
                      .clamp(_side + 40, box.maxWidth - _side - 40)
                      .toDouble();
                  final nearest = pos.round().clamp(0, items.length - 1);
                  return Stack(
                    clipBehavior: Clip.none,
                    children: [
                      Positioned(
                        left: 0,
                        right: 0,
                        top: _lift,
                        height: _bar,
                        child: CustomPaint(
                          painter: _BarPainter(
                            cx,
                            p.card,
                            p.dark ? Colors.black : p.primary,
                          ),
                        ),
                      ),
                      Positioned(
                        left: cx - _bubble / 2,
                        top: 0,
                        width: _bubble,
                        height: _bubble,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            gradient: LinearGradient(
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                              colors: p.gradient,
                            ),
                            boxShadow: [
                              BoxShadow(
                                color: p.primary.withValues(alpha: 0.35),
                                blurRadius: 14,
                                offset: const Offset(0, 6),
                              ),
                            ],
                          ),
                          child: Icon(
                            items[nearest].icon,
                            color: Colors.white,
                            size: 26,
                          ),
                        ),
                      ),
                      for (var i = 0; i < items.length; i++)
                        Positioned(
                          left: _side + slot * i,
                          width: slot,
                          top: _lift,
                          height: _bar,
                          child: Semantics(
                            button: true,
                            selected: i == index,
                            child: InkResponse(
                              onTap: () => onChanged(i),
                              radius: 36,
                              child: Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    // L'icône s'efface quand la bulle passe au-dessus de son onglet.
                                    Opacity(
                                      opacity: (pos - i).abs().clamp(0.0, 1.0),
                                      child: Icon(
                                        items[i].icon,
                                        size: 24,
                                        color: p.muted,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    // Le texte agrandi ne doit pas faire déborder la barre (hauteur fixe) : plafonné à 120 %.
                                    MediaQuery.withClampedTextScaling(
                                      maxScaleFactor: 1.2,
                                      child: Text(
                                      items[i].label,
                                      maxLines: 1,
                                      overflow: TextOverflow.clip,
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: i == index
                                            ? FontWeight.w700
                                            : FontWeight.w500,
                                        color: i == index ? p.primary : p.muted,
                                      ),
                                    ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }
}

class _BarPainter extends CustomPainter {
  final double cx;
  final Color color, shadow;
  _BarPainter(this.cx, this.color, this.shadow);

  @override
  void paint(Canvas canvas, Size size) {
    const r = 26.0, half = 46.0, depth = 34.0;
    final w = size.width, h = size.height;
    final path = Path()
      ..moveTo(0, r)
      ..quadraticBezierTo(0, 0, r, 0)
      ..lineTo(math.max(r, cx - half - 14), 0)
      ..cubicTo(cx - half + 8, 0, cx - half + 6, depth, cx, depth)
      ..cubicTo(cx + half - 6, depth, cx + half - 8, 0, math.min(w - r, cx + half + 14), 0)
      ..lineTo(w - r, 0)
      ..quadraticBezierTo(w, 0, w, r)
      ..lineTo(w, h - r)
      ..quadraticBezierTo(w, h, w - r, h)
      ..lineTo(r, h)
      ..quadraticBezierTo(0, h, 0, h - r)
      ..close();
    canvas.drawShadow(path, shadow.withValues(alpha: 0.55), 10, false);
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_BarPainter o) =>
      o.cx != cx || o.color != color || o.shadow != shadow;
}
