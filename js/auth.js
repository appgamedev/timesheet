// Sign-in, account creation, password reset. Uses Supabase Auth (email +
// password). Passwords go straight from the form to Supabase over HTTPS and are
// never stored by CircuitTrack.
import { html, icon, setHTML } from './ui/dom.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const MIN_PASSWORD = 8;

export function makeClient() {
  if (!window.supabase?.createClient) return null;
  return window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'circuittrack-auth' },
  });
}

/** Turn Supabase error messages into plain advice. */
export function friendlyError(err) {
  const m = String(err?.message || err || '');
  if (/invalid login credentials/i.test(m)) return 'Email or password is incorrect.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first – open the link we emailed you.';
  if (/user already registered|already been registered/i.test(m)) return 'An account with this email already exists. Sign in instead, or reset your password.';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/password should be|weak password/i.test(m)) return `Choose a stronger password: at least ${MIN_PASSWORD} characters, not a common word.`;
  if (/signups? not allowed|signup is disabled/i.test(m)) return 'New accounts are turned off for this app.';
  if (/fetch|network|load failed/i.test(m)) return 'No connection. Check your internet and try again.';
  if (/same.*password|different from the old/i.test(m)) return 'Choose a password different from your current one.';
  return m || 'Something went wrong. Please try again.';
}

function shell(inner) {
  return html`<div class="auth-wrap"><div class="auth-card">
    <div class="auth-brand"><svg viewBox="0 0 32 32" class="brand-mark" aria-hidden="true"><rect width="32" height="32" rx="7"/><path d="M6 17h6l3-8 4 14 3-6h4"/></svg><span>CircuitTrack</span></div>
    ${inner}</div></div>`;
}

const pwField = (name, label, autocomplete) => html`<label class="field">${label}
  <span class="pw-wrap"><input type="password" name="${name}" autocomplete="${autocomplete}" minlength="${MIN_PASSWORD}" required><button type="button" class="icon-btn pw-toggle" aria-label="Show password" data-pw>${icon('eye')}</button></span></label>`;

/**
 * Show the auth screen. mode: signin | signup | forgot | reset | checkEmail
 * onSignedIn(session) is called after a successful sign-in.
 */
export function showAuth(client, mode = 'signin', { onSignedIn, email = '', message = '' } = {}) {
  const root = document.getElementById('auth-root');
  document.body.classList.add('signed-out');
  root.hidden = false;
  const go = (m, extra = {}) => showAuth(client, m, { onSignedIn, ...extra });
  const views = {
    signin: html`<h1>Sign in</h1><p class="muted">Your hours, circuits and timesheets, on every device.</p>
      <form novalidate><label class="field">Email<input type="email" name="email" autocomplete="username" inputmode="email" value="${email}" required autofocus></label>
      ${pwField('password', 'Password', 'current-password')}
      <div class="auth-msg" role="alert"></div>
      <button class="btn btn-primary btn-lg auth-submit" type="submit">Sign in</button></form>
      <div class="auth-links"><button class="btn-link" data-go="forgot">Forgot password?</button><span>New here? <button class="btn-link" data-go="signup">Create account</button></span></div>`,
    signup: html`<h1>Create your account</h1><p class="muted">Use an email you can open – we send a link to confirm it.</p>
      <form novalidate><label class="field">Email<input type="email" name="email" autocomplete="username" inputmode="email" value="${email}" required autofocus></label>
      ${pwField('password', `Password (at least ${MIN_PASSWORD} characters)`, 'new-password')}
      ${pwField('password2', 'Confirm password', 'new-password')}
      <div class="auth-msg" role="alert"></div>
      <button class="btn btn-primary btn-lg auth-submit" type="submit">Create account</button></form>
      <div class="auth-links"><span>Have an account? <button class="btn-link" data-go="signin">Sign in</button></span></div>`,
    forgot: html`<h1>Reset password</h1><p class="muted">We'll email you a link to set a new password. Open it on this device, in this browser.</p>
      <form novalidate><label class="field">Email<input type="email" name="email" autocomplete="username" inputmode="email" value="${email}" required autofocus></label>
      <div class="auth-msg" role="alert"></div>
      <button class="btn btn-primary btn-lg auth-submit" type="submit">Send reset link</button></form>
      <div class="auth-links"><button class="btn-link" data-go="signin">Back to sign in</button></div>`,
    reset: html`<h1>Set a new password</h1>
      <form novalidate>${pwField('password', `New password (at least ${MIN_PASSWORD} characters)`, 'new-password')}${pwField('password2', 'Confirm new password', 'new-password')}
      <div class="auth-msg" role="alert"></div>
      <button class="btn btn-primary btn-lg auth-submit" type="submit">Save new password</button></form>`,
    checkEmail: html`<h1>Check your email</h1><p>${message}</p>
      <div class="auth-links"><button class="btn-link" data-go="signin">Back to sign in</button></div>`,
  };
  setHTML(root, shell(views[mode]));

  root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go, { email: root.querySelector('input[name=email]')?.value || email })));
  root.querySelectorAll('[data-pw]').forEach(b => b.addEventListener('click', () => {
    const inp = b.previousElementSibling; const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password'; b.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); b.classList.toggle('on', show);
  }));
  const form = root.querySelector('form');
  if (!form) return;
  const msg = root.querySelector('.auth-msg');
  const btn = root.querySelector('.auth-submit');
  const fail = t => { msg.textContent = t; msg.className = 'auth-msg error'; btn.disabled = false; btn.textContent = btn.dataset.label; };
  btn.dataset.label = btn.textContent;
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = form.elements;
    const em = f.email?.value.trim();
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return fail('Enter a valid email address.');
    if (f.password && f.password.value.length < MIN_PASSWORD) return fail(`Password must be at least ${MIN_PASSWORD} characters.`);
    if (f.password2 && f.password.value !== f.password2.value) return fail('The two passwords don\'t match.');
    btn.disabled = true; btn.textContent = 'Please wait…'; msg.textContent = '';
    try {
      if (mode === 'signin') {
        const { data, error } = await client.auth.signInWithPassword({ email: em, password: f.password.value });
        if (error) throw error;
        f.password.value = '';
        onSignedIn && onSignedIn(data.session);
      } else if (mode === 'signup') {
        const { data, error } = await client.auth.signUp({ email: em, password: f.password.value, options: { emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        f.password.value = ''; f.password2.value = '';
        if (data.session) onSignedIn && onSignedIn(data.session);
        else go('checkEmail', { email: em, message: `We sent a confirmation link to ${em}. Open it, then come back here and sign in.` });
      } else if (mode === 'forgot') {
        const { error } = await client.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
        if (error) throw error;
        go('checkEmail', { email: em, message: `If an account exists for ${em}, a reset link is on its way. Open it in this browser on this device.` });
      } else if (mode === 'reset') {
        const { data, error } = await client.auth.updateUser({ password: f.password.value });
        if (error) throw error;
        f.password.value = ''; f.password2.value = '';
        const { data: s } = await client.auth.getSession();
        onSignedIn && onSignedIn(s.session || data, { passwordChanged: true });
      }
    } catch (err) { fail(friendlyError(err)); }
  });
}

export function hideAuth() {
  const root = document.getElementById('auth-root');
  root.hidden = true; root.innerHTML = '';
  document.body.classList.remove('signed-out');
}
