import 'package:flutter_test/flutter_test.dart';
import 'package:jc_church_app/features/staff/dashboard_page.dart';

void main() {
  test('la gestion n\'est proposée qu\'à l\'équipe', () {
    expect(isStaff(null), isFalse);
    expect(isStaff({'role': 'member'}), isFalse);
    expect(isStaff({'role': 'church_admin'}), isTrue);
    expect(isStaff({'role': 'media'}), isTrue);
  });
}
