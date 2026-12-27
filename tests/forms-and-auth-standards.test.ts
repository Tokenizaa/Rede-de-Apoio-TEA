import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

test('AuthScreen segue padrões de cadastro, LGPD e acessibilidade', () => {
  const auth = read('src/components/AuthScreen.tsx');

  // LGPD consent must never start pre-checked
  assert.match(auth, /useState\(false\);\s*\n\s*const \[loading/);
  assert.doesNotMatch(auth, /const \[acceptedLgpd, setAcceptedLgpd\] = useState\(true\)/);

  // Confirm password field and validation
  assert.match(auth, /confirmPassword/);
  assert.match(auth, /id="auth-confirm-password"/);
  assert.match(auth, /As senhas não coincidem/);

  // LGPD consent sits at the bottom of the fields, right above submit
  const confirmIdx = auth.indexOf('id="auth-confirm-password"');
  const lgpdIdx = auth.indexOf('id="auth-lgpd"');
  const submitIdx = auth.indexOf('type="submit"');
  assert.ok(confirmIdx > -1 && lgpdIdx > confirmIdx && submitIdx > lgpdIdx, 'checkbox LGPD deve ficar após confirmar senha e antes do botão submit');

  // Show/hide password toggles for both password inputs
  assert.match(auth, /showPassword/);
  assert.match(auth, /showConfirmPassword/);
  assert.match(auth, /Mostrar senha/);
  assert.match(auth, /Ocultar senha/);
  assert.match(auth, /Mostrar confirmação de senha/);
  assert.match(auth, /Ocultar confirmação de senha/);

  // Standard autocomplete, labels, and strength checklist
  assert.match(auth, /autoComplete="name"/);
  assert.match(auth, /autoComplete="email"/);
  assert.match(auth, /current-password/);
  assert.match(auth, /new-password/);
  assert.match(auth, /evaluatePasswordRules/);
  assert.match(auth, /8 ou mais caracteres/);

  // Complete Portuguese Firebase Auth error handling
  assert.match(auth, /operation-not-allowed/);
  assert.match(auth, /email-already-in-use/);
  assert.match(auth, /weak-password/);
  assert.match(auth, /invalid-email/);
});

test('formulários de perfil, profissionais, grupos, eventos e admin possuem labels explícitos e erros em modal', () => {
  const profile = read('src/components/ProfileAndLgpdView.tsx');
  assert.match(profile, /htmlFor="profile-display-name"/);
  assert.match(profile, /htmlFor="child-nickname"/);
  assert.match(profile, /htmlFor="child-age-range"/);
  assert.match(profile, /htmlFor="child-comm"/);
  assert.match(profile, /htmlFor="child-focus"/);
  assert.match(profile, /htmlFor="child-sensory"/);

  const professionals = read('src/components/ProfessionalsDirectory.tsx');
  assert.match(professionals, /htmlFor="prof-name"/);
  assert.match(professionals, /htmlFor="prof-specialty"/);
  assert.match(professionals, /htmlFor="prof-city"/);
  assert.match(professionals, /htmlFor="prof-state"/);
  assert.match(professionals, /htmlFor="prof-contact"/);
  assert.match(professionals, /htmlFor="prof-description"/);
  assert.match(professionals, /const \[formError, setFormError\]/);

  const groups = read('src/components/SupportGroups.tsx');
  assert.match(groups, /htmlFor="group-post-title"/);
  assert.match(groups, /htmlFor="group-name"/);
  assert.match(groups, /htmlFor="group-desc"/);

  const events = read('src/components/EventsView.tsx');
  assert.match(events, /htmlFor="event-title"/);
  assert.match(events, /htmlFor="event-starts-at"/);
  assert.match(events, /htmlFor="event-location"/);
  assert.match(events, /htmlFor="event-description"/);
  assert.match(events, /const \[formError, setFormError\]/);

  const admin = read('src/components/AdminPanelView.tsx');
  assert.match(admin, /htmlFor="ai-primary-model"/);
  assert.match(admin, /htmlFor="gen-agent-id"/);
  assert.match(admin, /htmlFor="lib-title"/);
  assert.match(admin, /htmlFor="lib-source"/);
  assert.match(admin, /htmlFor="lib-body"/);

  const feed = read('src/components/CommunityFeed.tsx');
  assert.match(feed, /htmlFor="report-reason"/);
});
