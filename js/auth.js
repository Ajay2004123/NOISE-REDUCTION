// auth.js — SoundClear Authentication System

const Auth = {
  // ── Supabase config (replace for production) ──
  SUPABASE_URL: 'https://kfifhruuzcxrexrzpmtu.supabase.co',
   SUPABASE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtmaWZocnV1emN4cmV4cnpwbXR1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI4ODM0MDEsImV4cCI6MjA4ODQ1OTQwMX0.p49gUcaHxNLb-PA92fduOBxu-f-0HO5yjQ9hB45lk9k',

  DEMO: { email: 'demo@soundclear.io', password: 'demo1234', name: 'Demo User', id: 'demo' },

  getUsers() { return JSON.parse(localStorage.getItem('sc_users') || '[]'); },
  saveUsers(u) { localStorage.setItem('sc_users', JSON.stringify(u)); },
  getCurrentUser() {
    try { return JSON.parse(localStorage.getItem('sc_session') || 'null'); } catch { return null; }
  },

  login(email, password) {
    if (!email || !password) return { ok: false, error: 'Please fill in all fields.' };
    if (!this.isValidEmail(email)) return { ok: false, error: 'Please enter a valid email.' };
    if (email === this.DEMO.email && password === this.DEMO.password) {
      const user = { email: this.DEMO.email, name: this.DEMO.name, id: this.DEMO.id };
      localStorage.setItem('sc_session', JSON.stringify(user));
      return { ok: true, user };
    }
    const users = this.getUsers();
    const found = users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (!found) return { ok: false, error: 'No account found with this email.' };
    if (found.password !== this.hashPassword(password)) return { ok: false, error: 'Incorrect password.' };
    const user = { email: found.email, name: found.name, id: found.id };
    localStorage.setItem('sc_session', JSON.stringify(user));
    return { ok: true, user };
  },

  signup(name, email, password, confirm) {
    if (!name || !email || !password || !confirm) return { ok: false, error: 'All fields are required.' };
    if (name.trim().length < 2) return { ok: false, error: 'Name must be at least 2 characters.' };
    if (!this.isValidEmail(email)) return { ok: false, error: 'Please enter a valid email address.' };
    if (password.length < 8) return { ok: false, error: 'Password must be at least 8 characters.' };
    if (password !== confirm) return { ok: false, error: 'Passwords do not match.' };
    const users = this.getUsers();
    if (users.find(u => u.email.toLowerCase() === email.toLowerCase())) {
      return { ok: false, error: 'An account already exists with this email.' };
    }
    const user = {
      id: 'u_' + Date.now(),
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: this.hashPassword(password),
      createdAt: new Date().toISOString()
    };
    users.push(user);
    this.saveUsers(users);
    const session = { email: user.email, name: user.name, id: user.id };
    localStorage.setItem('sc_session', JSON.stringify(session));
    return { ok: true, user: session };
  },

  logout() {
    localStorage.removeItem('sc_session');
    window.location.reload();
  },

  requireAuth(callback) {
    const user = this.getCurrentUser();
    if (!user) { AuthUI.show(); return false; }
    callback(user); return true;
  },

  isValidEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); },

  // Simple deterministic hash (not cryptographic — for demo only)
  hashPassword(p) {
    let h = 0;
    for (let i = 0; i < p.length; i++) h = ((h << 5) - h + p.charCodeAt(i)) | 0;
    return 'h' + Math.abs(h).toString(36) + p.length;
  }
};

// ── Auth UI Controller ──
const AuthUI = {
  show(tab = 'login') {
    const m = document.getElementById('authModal');
    if (m) {
      m.style.display = 'flex';
      if (tab === 'signup') this.switchTo('signup');
      else this.switchTo('login');
    }
  },
  hide() {
    const m = document.getElementById('authModal');
    if (m) m.style.display = 'none';
  },
  switchTo(tab) {
    const loginForm  = document.getElementById('authLoginForm');
    const signupForm = document.getElementById('authSignupForm');
    const tabLogin   = document.getElementById('authTabLogin');
    const tabSignup  = document.getElementById('authTabSignup');
    if (!loginForm) return;
    if (tab === 'login') {
      loginForm.style.display = ''; signupForm.style.display = 'none';
      tabLogin.classList.add('active'); tabSignup.classList.remove('active');
    } else {
      signupForm.style.display = ''; loginForm.style.display = 'none';
      tabSignup.classList.add('active'); tabLogin.classList.remove('active');
    }
    // Clear errors
    ['loginError','signupError'].forEach(id => {
      const el = document.getElementById(id); if (el) el.textContent = '';
    });
  }
};

function updateNavUser(user) {
  const navGuest = document.getElementById('navGuest');
  const navUser  = document.getElementById('navUser');
  const avatar   = document.getElementById('userAvatar');
  const nameEl   = document.getElementById('userNameNav');
  const dropName = document.getElementById('dropName');
  const dropEmail= document.getElementById('dropEmail');

  if (user) {
    if (navGuest) navGuest.style.display = 'none';
    if (navUser) navUser.style.display = 'flex';
    if (avatar) avatar.textContent = (user.name || user.email)[0].toUpperCase();
    if (nameEl) nameEl.textContent = user.name ? user.name.split(' ')[0] : user.email;
    if (dropName) dropName.textContent = user.name || 'User';
    if (dropEmail) dropEmail.textContent = user.email;
  } else {
    if (navGuest) navGuest.style.display = 'flex';
    if (navUser) navUser.style.display = 'none';
  }
}

function showToast(msg, type = '') {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
  t.innerHTML = `<span style="font-size:16px">${icon}</span><span>${msg}</span>`;
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateY(8px)'; t.style.transition = 'all .3s'; setTimeout(() => t.remove(), 300); }, 3000);
}

// ── DOM Ready ──
document.addEventListener('DOMContentLoaded', () => {
  const user = Auth.getCurrentUser();
  updateNavUser(user);

  // Show modal if not logged in — but allow use as guest
  // Only prompt on explicit actions

  // Nav buttons
  document.getElementById('navLoginBtn')?.addEventListener('click', () => AuthUI.show('login'));
  document.getElementById('navSignupBtn')?.addEventListener('click', () => AuthUI.show('signup'));
  document.getElementById('authClose')?.addEventListener('click', AuthUI.hide);
  document.getElementById('logoutBtn')?.addEventListener('click', e => { e.preventDefault(); Auth.logout(); });

  // Tab switching
  document.getElementById('authTabLogin')?.addEventListener('click', () => AuthUI.switchTo('login'));
  document.getElementById('authTabSignup')?.addEventListener('click', () => AuthUI.switchTo('signup'));
  document.getElementById('switchToSignup')?.addEventListener('click', e => { e.preventDefault(); AuthUI.switchTo('signup'); });
  document.getElementById('switchToLogin')?.addEventListener('click', e => { e.preventDefault(); AuthUI.switchTo('login'); });

  // Password eye toggles
  document.getElementById('loginEye')?.addEventListener('click', () => {
    const inp = document.getElementById('loginPass');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  document.getElementById('signupEye')?.addEventListener('click', () => {
    const inp = document.getElementById('signupPass');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });

  // Password strength meter
  document.getElementById('signupPass')?.addEventListener('input', e => {
    const val = e.target.value;
    const strength = getPasswordStrength(val);
    updateStrengthUI(strength);
  });

  // Login
  document.getElementById('loginSubmit')?.addEventListener('click', () => {
    const email = document.getElementById('loginEmail').value.trim();
    const pass  = document.getElementById('loginPass').value;
    const errEl = document.getElementById('loginError');
    errEl.textContent = '';
    const r = Auth.login(email, pass);
    if (r.ok) {
      updateNavUser(r.user);
      AuthUI.hide();
      showToast('Welcome back, ' + r.user.name + '! 👋', 'success');
    } else {
      errEl.innerHTML = '⚠ ' + r.error;
      document.getElementById('loginEmail').classList.toggle('error', r.error.includes('email'));
      document.getElementById('loginPass').classList.toggle('error', r.error.includes('password') || r.error.includes('Password'));
    }
  });

  // Demo login
  document.getElementById('demoLogin')?.addEventListener('click', () => {
    const r = Auth.login(Auth.DEMO.email, Auth.DEMO.password);
    if (r.ok) { updateNavUser(r.user); AuthUI.hide(); showToast('Signed in as Demo User 👋', 'success'); }
  });

  // Signup
  document.getElementById('signupSubmit')?.addEventListener('click', () => {
    const name    = document.getElementById('signupName').value.trim();
    const email   = document.getElementById('signupEmail').value.trim();
    const pass    = document.getElementById('signupPass').value;
    const confirm = document.getElementById('signupConfirm').value;
    const errEl   = document.getElementById('signupError');
    errEl.textContent = '';
    // Clear error states
    ['signupName','signupEmail','signupPass','signupConfirm'].forEach(id => document.getElementById(id)?.classList.remove('error'));
    const r = Auth.signup(name, email, pass, confirm);
    if (r.ok) {
      updateNavUser(r.user);
      AuthUI.hide();
      showToast('Account created! Welcome, ' + r.user.name + ' 🎉', 'success');
    } else {
      errEl.innerHTML = '⚠ ' + r.error;
    }
  });

  // Enter key support
  document.getElementById('loginPass')?.addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('loginSubmit').click(); });
  document.getElementById('signupConfirm')?.addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('signupSubmit').click(); });

  // Click outside to close
  document.getElementById('authModal')?.addEventListener('click', e => {
    if (e.target === document.getElementById('authModal')) AuthUI.hide();
  });

  // Decorative auth wave
  setTimeout(() => drawAuthWave(), 100);
});

function getPasswordStrength(pass) {
  if (!pass) return 0;
  let s = 0;
  if (pass.length >= 8) s++;
  if (/[A-Z]/.test(pass)) s++;
  if (/[0-9]/.test(pass)) s++;
  if (/[^A-Za-z0-9]/.test(pass)) s++;
  return s;
}

function updateStrengthUI(strength) {
  const bars  = ['pwb1','pwb2','pwb3','pwb4'];
  const label = document.getElementById('pwLabel');
  const classes = ['','weak','fair','strong','strong'];
  const labels  = ['Enter password','Weak','Fair','Good','Strong'];
  bars.forEach((id, i) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = 'pw-bar ' + (i < strength ? classes[strength] : '');
  });
  if (label) label.textContent = labels[strength];
}

function drawAuthWave() {
  const c = document.getElementById('authWaveCanvas');
  if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,229,255,0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x < W; x++) {
    const y = H/2 + Math.sin(x * 0.06) * 12 + Math.sin(x * 0.02) * 8;
    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
}
