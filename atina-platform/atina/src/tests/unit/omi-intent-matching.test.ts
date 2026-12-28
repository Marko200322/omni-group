import { inferClusterFromText } from '../../modules/omi/omi-clusters';
import { classifyOmiProblems, isOmiPackageNamedInMessage } from '../../modules/omi/omi-problem-model';

describe('Omi multilingual problem classification', () => {
  it.each([
    ['Treba mi sajt i online rezervacije za restoran.', ['WEAK_WEB_PRESENCE', 'BOOKING_FRICTION']],
    ['Треба ми сајт и онлајн резервације за ресторан.', ['WEAK_WEB_PRESENCE', 'BOOKING_FRICTION']],
    ['Wir brauchen eine neue Webseite mit Online-Buchung für Termine.', ['WEAK_WEB_PRESENCE', 'BOOKING_FRICTION']],
    ['Our site gets visitors but no conversions, the bounce rate is high.', ['TRAFFIC_WITHOUT_CONVERSION']],
  ])('%s', (message, expected) => {
    expect(classifyOmiProblems(message).concepts).toEqual(expect.arrayContaining(expected));
  });

  it('does not read a payment-method question as scattered billing', () => {
    expect(classifyOmiProblems('Can I pay by card or bank transfer?').concepts).not.toContain('BILLING_SCATTERED');
    expect(classifyOmiProblems('Kann ich per Kreditkarte oder Überweisung bezahlen?').concepts).not.toContain(
      'BILLING_SCATTERED',
    );
  });
});

describe('Omi industry inference from free text', () => {
  it.each([
    ['imam mali restoran u Novom Sadu', 'local_services'],
    ['имамо фризерски салон у Београду', 'local_services'],
    ['wir sind ein Handwerksbetrieb in München', 'local_services'],
    ['I run a small dental clinic in Belgrade', 'regulated_ops'],
    ['stomatološka ordinacija u Nišu', 'regulated_ops'],
    ['Zahnarztpraxis in Wien', 'regulated_ops'],
  ])('%s → %s', (text, cluster) => {
    expect(inferClusterFromText(text)).toBe(cluster);
  });
});

describe('Omi named package detection', () => {
  it('matches a named package regardless of case and diacritics', () => {
    expect(isOmiPackageNamedInMessage('How much is the SEO audit?', 'seo-audit', 'SEO audit + 90-day roadmap')).toBe(true);
    expect(isOmiPackageNamedInMessage('Koliko košta quick setup?', 'setup-quick', 'Quick setup')).toBe(true);
    expect(isOmiPackageNamedInMessage('Treba mi sajt.', 'setup-quick', 'Quick setup')).toBe(false);
  });
});
