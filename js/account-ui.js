// Account screens: the welcome gate (create an account or sign in with a QR code), and the
// account page (profile, sync status, devices, "Sign in a new device" with QR code / link / short code).
import * as acct from './account.js';
import * as lock from './lock.js';

const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 8h3v3H8zM13 13h3v3h-3zM13 8h3M8 13v3h3"/></svg>';
const CAM = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
export const avatarHTML = (p, cls = '') => p?.picture
  ? `<span class="ex-avatar has-pic ${cls}"><img src="${p.picture}" alt="" decoding="async"></span>`
  : `<span class="ex-avatar ${cls} noimg">${initials(p?.name)}</span>`;
const FACE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5a3.5 3.5 0 0 0 5 0"/></svg>';
const LOCKI = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const PHONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>';
const ago = t => { if (!t) return 'never'; const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

let H = null;   // hooks from the app
export function initAccountUI(hooks) {
  H = hooks;
  // main device: a locked linked device asks to be let back in
  acct.on('approval', req => openApproval(req));
}

// ================================================================ welcome gate
/** Resolves once this device has an account. joinSecret / joinCode: sign in straight away (from a link). */
export function ensureAccount({ joinSecret = null, joinCode = null } = {}) {
  if (acct.signedIn()) { acct.restore(); return Promise.resolve(acct.profile()); }
  return new Promise(resolve => {
    const root = document.createElement('div');
    root.id = 'auth'; root.className = 'auth'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'auth-title');
    document.body.appendChild(root); document.body.classList.add('auth-open');
    let scanner = null, picture = '', scanGen = 0;
    const $ = s => root.querySelector(s);
    const stopScan = () => { scanGen++; try { scanner?.stop(); } catch {} scanner = null; };
    const done = p => { stopScan(); try { approvalAbort?.abort(); } catch {} root.classList.add('leaving'); document.body.classList.remove('auth-open'); setTimeout(() => root.remove(), 500); H.toast(`Welcome${p?.name ? `, ${H.esc(p.name.split(' ')[0])}` : ''}! ✦`); resolve(p); };
    const shell = inner => `<div class="auth-card">
        <div class="auth-logo">${LOGO}</div>${inner}
        <p class="auth-legal">By continuing you agree to the <a href="#terms" data-auth-legal="terms">Terms</a> and <a href="#privacy" data-auth-legal="privacy">Privacy Policy</a>. © 2026 Abbel Dawit.</p>
      </div>`;

    function choose() {
      stopScan();
      root.innerHTML = shell(`
        <h1 class="auth-title" id="auth-title">Welcome to<br>EXHIBIT</h1>
        <p class="auth-lede">Create a free account to keep your living posters, likes and orders together on all your devices. Already have one? Sign in by scanning the QR code on your other device.</p>
        <div class="auth-actions">
          <button class="btn btn-gold btn-lg btn-block" data-a="create">Create account</button>
          <button class="btn btn-ghost btn-lg btn-block" data-a="signin">${H.svgIcon('qr')}Sign in with QR code</button>
        </div>
        <ul class="auth-points">
          <li><b>Your devices are your key.</b> A password and face recognition only come in when you sign out.</li>
          <li><b>Private.</b> Everything is encrypted on your phone before it syncs.</li>
          <li><b>Free.</b> No email, no card, nothing to pay.</li>
        </ul>`);
    }
    function createForm() {
      stopScan();
      root.innerHTML = shell(`
        <button class="auth-back" data-a="back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <h1 class="auth-title" id="auth-title">Create your<br>account</h1>
        <p class="auth-lede">Just a name. Add a photo if you like.</p>
        <form class="auth-form" id="auth-create" autocomplete="on">
          <label class="auth-pic" title="Add a photo">
            <span class="auth-pic-img">${picture ? `<img src="${picture}" alt="">` : CAM}</span>
            <span class="auth-pic-lbl">${picture ? 'Change photo' : 'Add photo (optional)'}</span>
            <input type="file" accept="image/*" id="auth-pic" hidden>
          </label>
          <div class="field"><label for="auth-name">Your name</label><input type="text" id="auth-name" autocomplete="name" maxlength="40" placeholder="e.g. Selam" required></div>
          <label class="auth-check"><input type="checkbox" id="auth-agree"><span>I agree to the <a href="#terms" data-auth-legal="terms">Terms of Use</a> and <a href="#privacy" data-auth-legal="privacy">Privacy Policy</a></span></label>
          <button class="btn btn-gold btn-lg btn-block" type="submit">Create account</button>
          <p class="err" id="auth-err"></p>
        </form>`);
      const name = $('#auth-name'); setTimeout(() => name.focus(), 250);
      $('#auth-pic').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { picture = await acct.pictureFromFile(f); const nm = name.value; createForm(); $('#auth-name').value = nm; } catch { $('#auth-err').textContent = 'That photo couldn\'t be used. Try another.'; } });
      $('#auth-create').addEventListener('submit', async e => {
        e.preventDefault();
        const err = $('#auth-err'); err.textContent = '';
        if (!name.value.trim()) { err.textContent = 'Please enter your name.'; return name.focus(); }
        if (!$('#auth-agree').checked) { err.textContent = 'Please accept the Terms and Privacy Policy.'; return; }
        try { done(await acct.create({ name: name.value, picture })); } catch (ex) { err.textContent = ex.message; }
      });
    }
    function signIn(mode = 'scan') {
      stopScan();
      root.innerHTML = shell(`
        <button class="auth-back" data-a="back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <h1 class="auth-title" id="auth-title">Sign in</h1>
        <p class="auth-lede">On your other device, open EXHIBIT, tap your <b>picture</b> (top right), then <b>Sign in a new device</b>. Scan the QR code it shows.</p>
        <div class="tabs auth-tabs" role="tablist">
          <button class="tab" role="tab" data-mode="scan" aria-selected="${mode === 'scan'}">${H.svgIcon('qr')}Scan QR</button>
          <button class="tab" role="tab" data-mode="code" aria-selected="${mode === 'code'}">${H.svgIcon('key')}Enter code</button>
        </div>
        <div id="auth-body"></div>
        <p class="auth-status" id="auth-status" aria-live="polite"></p>`);
      const body = $('#auth-body');
      if (mode === 'scan') {
        body.innerHTML = `<div class="scanbox auth-scan"><video muted playsinline></video><div class="reticle"></div><div class="scanmsg" id="auth-scanmsg">Point at the QR code on your other device</div></div>`;
        (async () => {
          if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { body.innerHTML = '<p class="err">The camera needs a secure (https://) connection. Use <b>Enter code</b> instead.</p>'; return; }
          const gen = scanGen;
          try {
            const { startScanner } = await H.loadScanner();
            const v = $('video'); if (!v || gen !== scanGen) return;
            let handled = false;
            const sc = await startScanner(v, text => {
              if (handled) return;
              const s = acct.secretFrom(text), c = acct.codeFrom(text);
              if (!s && !c) { const m = $('#auth-scanmsg'); if (m) m.textContent = 'That QR isn\'t an EXHIBIT sign-in code'; return; }
              handled = true; try { navigator.vibrate?.(20); } catch {} stopScan();
              go(s ? { secret: s } : { code: c });
            });
            if (gen !== scanGen) sc.stop(); else scanner = sc;
          } catch (err) {
            if (gen !== scanGen) return;
            const { cameraErrorMessage } = await H.loadScanner().catch(() => ({ cameraErrorMessage: () => 'The camera couldn\'t start.' }));
            body.innerHTML = `<p class="err">${H.esc(cameraErrorMessage(err))}</p><button class="btn btn-ghost btn-block" data-mode="code">Enter a code instead</button>`;
          }
        })();
      } else {
        body.innerHTML = `<form class="auth-form" id="auth-code" autocomplete="off">
            <input class="code-input" id="auth-codein" inputmode="text" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" maxlength="9" aria-label="Sign-in code">
            <button class="btn btn-gold btn-lg btn-block" type="submit">Sign in</button>
            <p class="help">Under the QR code on your other device, tap <b>Get a code</b>. Codes work for 15 minutes.</p>
          </form>`;
        const inp = $('#auth-codein');
        inp.addEventListener('input', () => { const n = acct.cleanCode(inp.value); const f = n.length > 4 ? n.slice(0, 4) + '-' + n.slice(4) : n; if (inp.value !== f) inp.value = f; });
        $('#auth-code').addEventListener('submit', e => { e.preventDefault(); go({ code: inp.value }); });
        setTimeout(() => inp.focus(), 250);
      }
    }
    async function go({ secret = null, code = null }) {
      const st = $('#auth-status'), set = t => { if (st) st.innerHTML = t ? `<span class="spin-dot"></span>${H.esc(t)}` : ''; };
      root.querySelectorAll('button, input').forEach(b => { b.disabled = true; });
      try {
        if (!secret) { set('Checking your code…'); secret = await acct.redeemCode(code); }
        const p = await acct.join(secret, set);
        done(p);
      } catch (err) {
        root.querySelectorAll('button, input').forEach(b => { b.disabled = false; });
        if (st) st.innerHTML = `<span class="err">${H.esc(err.message || 'Sign in failed.')}</span>`;
      }
    }
    root.addEventListener('click', e => {
      const l = e.target.closest('[data-auth-legal]'); if (l) { e.preventDefault(); return H.openLegal(l.dataset.authLegal); }
      const b = e.target.closest('[data-a]');
      if (b?.dataset.a === 'create') createForm();
      if (b?.dataset.a === 'signin') signIn('scan');
      if (b?.dataset.a === 'back') { if (lock.hasVault()) locked(); else choose(); }
      const m = e.target.closest('[data-mode]'); if (m) signIn(m.dataset.mode);
    });
    // ---------------- locked account on this device
    function locked(msg = '') {
      stopScan(); approvalAbort?.abort();
      const v = lock.vaultInfo();
      const face = lock.faceLabel();
      root.innerHTML = shell(`
        <div class="lock-head">${avatarHTML({ name: v.name, picture: v.picture }, 'xl')}<span class="lock-badge">${LOCKI}</span></div>
        <h1 class="auth-title" id="auth-title">Welcome back${v.name ? `,<br>${H.esc(v.name.split(' ')[0])}` : ''}</h1>
        <p class="auth-lede">Your account is locked on this device. Enter your password to open it.</p>
        <form class="auth-form" id="lock-pw" autocomplete="on">
          <input type="text" name="username" value="${H.esc(v.name || '')}" autocomplete="username" hidden>
          <div class="field"><label for="lock-pass">Password</label><input type="password" id="lock-pass" autocomplete="current-password" required></div>
          <button class="btn btn-gold btn-lg btn-block" type="submit">${LOCKI}Unlock</button>
          <p class="err" id="lock-err">${H.esc(msg)}</p>
        </form>
        <div class="lock-alt">
          <p class="lock-or"><span>Forgot your password?</span></p>
          ${v.face ? `<button class="btn btn-ghost btn-lg btn-block" data-a="lock-face">${FACE}Unlock with ${face}</button>` : ''}
          ${!v.main ? `<button class="btn btn-ghost btn-lg btn-block" data-a="lock-approve">${PHONE}Approve on my main device</button>` : ''}
          ${!v.face && v.main ? '<p class="help">Face recognition wasn\'t set up on this device. Restore a backup file to get your posters back.</p>' : ''}
          <button class="link-btn" data-a="lock-other">Use a different account</button>
        </div>
        <p class="auth-status" id="auth-status" aria-live="polite"></p>`);
      const inp = $('#lock-pass'); setTimeout(() => inp?.focus(), 250);
      $('#lock-pw').addEventListener('submit', async e => {
        e.preventDefault();
        const err = $('#lock-err'); err.textContent = '';
        busy(true, 'Unlocking…');
        try { const st = await lock.unlockWithPassword(inp.value); await reopen(st); }
        catch (ex) { busy(false); err.textContent = ex.message; inp.select(); }
      });
    }
    const busy = (on, label = '') => {
      root.querySelectorAll('button, input').forEach(b => { b.disabled = on; });
      const st = $('#auth-status'); if (st) st.innerHTML = on && label ? `<span class="spin-dot"></span>${H.esc(label)}` : '';
    };
    async function reopen(state, { forgot = false } = {}) {
      busy(true, 'Opening your account…');
      const p = await acct.importState(state);
      lock.finish();
      if (forgot) { await lock.clearPassword(); return newPassword(p); }
      done(p);
    }
    function newPassword(p) {
      root.innerHTML = shell(`
        <h1 class="auth-title" id="auth-title">Set a new<br>password</h1>
        <p class="auth-lede">You're back in. Choose a new password for the next time this device signs out.</p>
        <form class="auth-form" id="lock-new" autocomplete="on">
          <input type="text" name="username" value="${H.esc(p?.name || '')}" autocomplete="username" hidden>
          <div class="field"><label for="np1">New password</label><input type="password" id="np1" autocomplete="new-password" minlength="6" required></div>
          <div class="field"><label for="np2">Repeat it</label><input type="password" id="np2" autocomplete="new-password" minlength="6" required></div>
          <button class="btn btn-gold btn-lg btn-block" type="submit">Save password</button>
          <button class="link-btn" type="button" data-a="np-skip">Later (you'll be asked when you sign out)</button>
          <p class="err" id="np-err"></p>
        </form>`);
      $('#lock-new').addEventListener('submit', async e => {
        e.preventDefault();
        const a = $('#np1').value, b = $('#np2').value, err = $('#np-err');
        if (a !== b) { err.textContent = 'The passwords don\'t match.'; return; }
        try { await lock.setPassword(a); done(p); } catch (ex) { err.textContent = ex.message; }
      });
      root.querySelector('[data-a="np-skip"]').addEventListener('click', () => done(p));
    }
    let approvalAbort = null;
    async function approve() {
      const v = lock.vaultInfo();
      approvalAbort = new AbortController();
      root.innerHTML = shell(`
        <button class="auth-back" data-a="lock-back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <div class="lock-head"><span class="lock-phone">${PHONE}</span></div>
        <h1 class="auth-title" id="auth-title">Approve on your<br>main device</h1>
        <p class="auth-lede">Open EXHIBIT on the device you first signed up on. A request appears there: check the code matches, then approve it with ${H.esc(lock.faceLabel() === 'face recognition' ? 'face recognition' : 'face recognition (' + lock.faceLabel() + ')')}.</p>
        <div class="match-code" id="match-code" aria-live="polite"><span class="spin-dot"></span></div>
        <p class="auth-status" id="auth-status" aria-live="polite"><span class="spin-dot"></span>Waiting for your main device…</p>`);
      try {
        const secret = await acct.requestApproval({ topicId: v.topicId, signal: approvalAbort.signal, onCode: c => { const el = $('#match-code'); if (el) el.innerHTML = `${c.slice(0, 3)}<i></i>${c.slice(3)}`; } });
        const st = $('#auth-status'); if (st) st.innerHTML = '<span class="spin-dot"></span>Approved. Signing you in…';
        const p = await acct.join(secret, t => { const el = $('#auth-status'); if (el) el.innerHTML = `<span class="spin-dot"></span>${H.esc(t)}`; });
        await lock.discardVault();   // the account is back from the relay; the old sealed copy and password are retired
        newPassword(p);
      } catch (err) {
        if (err.code === 'cancelled') return;
        locked(err.message || 'Approval didn\'t work. Try again.');
      }
    }
    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'lock-face') {
        busy(true, `Waiting for ${lock.faceLabel()}…`);
        try { await reopen(await lock.unlockWithFace(), { forgot: true }); }
        catch (ex) { busy(false); const err = $('#lock-err'); if (err) err.textContent = ex.message; }
      }
      if (b.dataset.a === 'lock-approve') approve();
      if (b.dataset.a === 'lock-back') { approvalAbort?.abort(); locked(); }
      if (b.dataset.a === 'lock-other') {
        if (!confirm('Use a different account? The locked account will be removed from this device. It stays on your other devices, and you can sign in again with a QR code.')) return;
        await lock.discardVault(); choose();
      }
    });

    if (joinSecret || joinCode) { signIn('code'); go({ secret: joinSecret, code: joinCode }); }
    else if (lock.hasVault()) locked();
    else choose();
  });
}

// ================================================================ account page
export function openAccount({ showLink = false } = {}) {
  const p = acct.profile(); if (!p) return;
  const st = acct.syncState();
  const devices = acct.listDevices();
  const statusText = { synced: `Synced ${ago(st.lastSync)}`, syncing: 'Syncing…', offline: 'Offline. Syncs when you\'re back online', error: st.error || 'Sync problem', off: 'Not syncing' }[st.status] || 'Sync ready';
  const html = `<div class="acct">
    <div class="acct-head">
      <label class="acct-pic" title="Change photo">${avatarHTML(p, 'xl')}<span class="acct-pic-edit">${CAM}</span><input type="file" accept="image/*" id="acct-pic" hidden></label>
      <div class="acct-id">
        <input class="acct-name" id="acct-name" value="${H.esc(p.name)}" maxlength="40" aria-label="Your name">
        <p class="acct-since">Member since ${new Date(p.createdAt || Date.now()).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>
      </div>
    </div>
    <div class="story-specs acct-stats">
      <div><small>Posters</small><b>${H.stats().posters}</b></div>
      <div class="c"><small>Liked</small><b>${H.stats().liked}</b></div>
      <div class="r"><small>Devices</small><b>${devices.length}</b></div>
    </div>
    <div class="acct-sync ${st.status}"><span class="acct-dot"></span><span id="acct-status">${H.esc(statusText)}</span><button class="link-btn" data-acct="sync">Sync now</button></div>

    <div class="panel acct-link" id="acct-link">
      <div class="panel-head"><span class="seal">${H.svgIcon('qr')}</span>Sign in a new device</div>
      <div id="acct-link-body">
        <p class="tip" style="margin:0 0 12px">Show a QR code to sign in on another phone, tablet or computer. It brings your posters, likes and details with it.</p>
        <button class="btn btn-gold btn-block" data-acct="show-qr">${H.svgIcon('qr')}Show sign-in QR code</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><span class="seal"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="13" height="10" rx="1.5"/><path d="M1 18.5h13"/><rect x="16.5" y="8" width="6" height="12" rx="1.5"/><path d="M19 17.5h1"/></svg></span>Your devices</div>
      <ul class="acct-devices">${devices.map(d => `<li><div><b>${H.esc(d.name)}</b><small>${d.me ? 'This device' : `Active ${ago(d.lastSeen)}`}</small></div>${d.me ? '<span class="mini-badge ok">This device</span>' : `<button class="link-btn" data-acct-remove="${H.esc(d.id)}">Remove</button>`}</li>`).join('')}</ul>
    </div>

    <div class="acct-actions">
      <button class="btn btn-ghost btn-block" data-acct="backup">${H.svgIcon('save')}Back up my posters</button>
      ${H.canInstall?.() ? `<button class="btn btn-ghost btn-block" data-acct="install">${H.svgIcon('download')}Install EXHIBIT on this device</button>` : ''}
      <button class="btn btn-ghost btn-block" data-acct="signout">${LOCKI}Sign out and lock this device</button>
      <button class="link-btn danger" data-acct="delete">Delete my account from all devices</button>
    </div>
    <p class="tip acct-note">Your account lives on your devices, not on a server. It syncs encrypted through a free relay, so keep at least one device signed in (or a backup) to keep your posters.</p>
  </div>`;
  H.openSheet(html, body => {
    let codeTimer = null;
    const offStatus = acct.on('status', s => { const el = body.querySelector('#acct-status'); if (el) el.textContent = s.status === 'synced' ? `Synced ${ago(s.lastSync)}` : s.status === 'syncing' ? 'Syncing…' : s.status === 'error' ? (s.error || 'Sync problem') : s.status === 'offline' ? 'Offline. Syncs when you\'re back online' : 'Not syncing'; body.querySelector('.acct-sync')?.setAttribute('class', `acct-sync ${s.status}`); });
    const name = body.querySelector('#acct-name');
    name.addEventListener('change', () => { const v = name.value.trim(); if (v) { acct.updateProfile({ name: v }); H.toast('Name saved'); } else name.value = acct.profile().name; });
    body.querySelector('#acct-pic').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { const pic = await acct.pictureFromFile(f); acct.updateProfile({ picture: pic }); body.querySelector('.acct-pic .ex-avatar').outerHTML = avatarHTML(acct.profile(), 'xl'); H.toast('Photo updated'); } catch { H.toast('That photo couldn\'t be used'); } });
    const showQR = () => {
      const url = acct.linkURL();
      const lb = body.querySelector('#acct-link-body');
      lb.innerHTML = `<div class="acct-qr"><canvas id="acct-qr"></canvas></div>
        <p class="tip" style="margin:10px 0">On the new device, open EXHIBIT and choose <b>Sign in with QR code</b>, or scan this with its camera. <b>Only show it to devices you own:</b> anyone who scans it can open your account.</p>
        <div class="btn-row"><button class="btn btn-ghost" data-acct="copy">Copy link</button><button class="btn btn-ghost" data-acct="code">Get a code</button></div>
        <div class="acct-code" id="acct-code" hidden></div>`;
      H.loadQR().then(({ qrToCanvas }) => { const c = qrToCanvas(url, { scale: 6, margin: 3, level: 'M' }); const cv = lb.querySelector('#acct-qr'); if (cv) { cv.replaceWith(c); c.id = 'acct-qr'; } }).catch(e => console.warn(e));
      acct.syncNow({ force: true });
    };
    if (showLink) showQR();
    body.addEventListener('click', async e => {
      const rm = e.target.closest('[data-acct-remove]');
      if (rm) { if (confirm('Remove this device? It will be signed out the next time it opens EXHIBIT.')) { acct.removeDevice(rm.dataset.acctRemove); rm.closest('li').remove(); } return; }
      const b = e.target.closest('[data-acct]'); if (!b) return;
      const a = b.dataset.acct;
      if (a === 'sync') { await acct.syncNow({ force: true }); }
      if (a === 'show-qr') showQR();
      if (a === 'copy') { try { await navigator.clipboard.writeText(acct.linkURL()); H.toast('Sign-in link copied. Only send it to yourself.'); } catch { prompt('Copy this link', acct.linkURL()); } }
      if (a === 'code') {
        const box = body.querySelector('#acct-code'); box.hidden = false; box.textContent = 'Making a code…';
        try {
          const { code, expires } = await acct.makeCode();
          clearInterval(codeTimer);
          const paint = () => { const left = Math.max(0, expires - Date.now()); box.innerHTML = left ? `<b>${acct.prettyCode(code)}</b><small>Type this on the new device · ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')} left</small>` : '<small>That code expired. Tap <b>Get a code</b> for a new one.</small>'; if (!left) clearInterval(codeTimer); };
          paint(); codeTimer = setInterval(paint, 1000);
        } catch (err) { box.textContent = err.message; }
      }
      if (a === 'backup') H.openBackup();
      if (a === 'signout') openSignOut();
      if (a === 'install') { H.closeSheet(); setTimeout(() => H.installApp(), 280); }
      if (a === 'delete') {
        if (!confirm('Delete your EXHIBIT account from all devices? Every signed-in device will be signed out and its posters removed. Download a backup first if you want to keep them.')) return;
        H.closeSheet(); await acct.deleteEverywhere(); location.reload();
      }
    });
    return () => { clearInterval(codeTimer); offStatus(); };
  });
}

// ================================================================ sign out = lock this device
// 1. a password (only asked if this device hasn't got one yet)
// 2. face recognition: required on the main device (it's how a forgotten password is recovered),
//    optional on linked devices (they can also be approved from the main device)
// 3. seal the account into the vault and remove the readable copy
export async function openSignOut() {
  const main = acct.isMain(), face = lock.faceLabel();
  const [hasPw, hasFace, canFace] = await Promise.all([lock.passwordSet(), lock.faceSet(), lock.faceAvailable()]);
  const steps = [];
  if (!hasPw) steps.push('pw');
  if (!hasFace && canFace) steps.push(main ? 'face' : 'face-opt');
  if (!hasFace && !canFace && main) steps.push('noface');
  steps.push('confirm');
  let i = 0;
  const html = `<div class="create-head"><div class="eyebrow">Sign out</div><h2 id="sheet-title">Lock this device</h2>
      <p>Signing out locks your account here instead of erasing it. Come back any time with your password${main ? ` or ${H.esc(face)}` : ''}.</p></div>
    <ol class="lock-steps" aria-hidden="true">${steps.map((s, k) => `<li data-step="${k}"><span class="ed-num">${k + 1}</span></li>`).join('')}</ol>
    <div id="lock-body"></div>`;
  H.openSheet(html, body => {
    const lb = body.querySelector('#lock-body');
    const mark = () => body.querySelectorAll('.lock-steps li').forEach((li, k) => { li.classList.toggle('on', k === i); li.classList.toggle('done', k < i); });
    const next = () => { i++; show(); };
    function show() {
      mark();
      const step = steps[i];
      if (step === 'pw') {
        lb.innerHTML = `<form class="stack" id="so-pw" autocomplete="on">
            <div class="panel-head"><span class="seal">${LOCKI}</span>Set a password</div>
            <p class="help" style="margin:0">You'll use it to unlock EXHIBIT on this device. At least 6 characters.</p>
            <input type="text" name="username" value="${H.esc(acct.profile()?.name || '')}" autocomplete="username" hidden>
            <div class="field"><label for="so1">Password</label><input type="password" id="so1" autocomplete="new-password" minlength="6" required></div>
            <div class="field"><label for="so2">Repeat it</label><input type="password" id="so2" autocomplete="new-password" minlength="6" required></div>
            <button class="btn btn-gold btn-lg btn-block" type="submit">Continue</button>
            <p class="err" id="so-err"></p>
          </form>`;
        setTimeout(() => lb.querySelector('#so1')?.focus(), 250);
        lb.querySelector('#so-pw').addEventListener('submit', async e => {
          e.preventDefault();
          const a = lb.querySelector('#so1').value, b = lb.querySelector('#so2').value, err = lb.querySelector('#so-err');
          if (a !== b) { err.textContent = 'The passwords don\'t match.'; return; }
          try { await lock.setPassword(a); next(); } catch (ex) { err.textContent = ex.message; }
        });
      }
      if (step === 'face' || step === 'face-opt') {
        const req = step === 'face';
        lb.innerHTML = `<div class="stack">
            <div class="face-hero">${FACE}</div>
            <div class="panel-head" style="justify-content:center">${req ? `Set up ${H.esc(face)}` : `Add ${H.esc(face)}? (optional)`}</div>
            <p class="help" style="margin:0;text-align:center">${req
              ? `This is your <b>main device</b>, the one your account was created on. If you ever forget your password, ${H.esc(face)} opens your account from this device's own storage. It's required before this device can lock.`
              : `If you forget your password you can unlock with ${H.esc(face)}, or approve this device from your main device instead.`}</p>
            <button class="btn btn-gold btn-lg btn-block" data-so="face">${FACE}Set up ${H.esc(face)}</button>
            ${req ? '' : '<button class="btn btn-ghost btn-lg btn-block" data-so="skip">Skip</button>'}
            <p class="err" id="so-err"></p>
            <p class="help tiny">Your face never leaves your phone. EXHIBIT only gets a yes or no from your device.</p>
          </div>`;
      }
      if (step === 'noface') {
        lb.innerHTML = `<div class="stack">
            <div class="face-hero off">${FACE}</div>
            <div class="panel-head" style="justify-content:center">Face recognition isn't available here</div>
            <p class="help" style="margin:0;text-align:center">This is your main device, but this browser can't use ${H.esc(face)}. Keep your password safe, and save a backup so you can always get your posters back.</p>
            <button class="btn btn-ghost btn-lg btn-block" data-so="backup">${H.svgIcon('save')}Save a backup first</button>
            <button class="btn btn-gold btn-lg btn-block" data-so="skip">I understand, continue</button>
          </div>`;
      }
      if (step === 'confirm') {
        lb.innerHTML = `<div class="stack">
            <div class="face-hero">${LOCKI}</div>
            <div class="panel-head" style="justify-content:center">Ready to lock</div>
            <p class="help" style="margin:0;text-align:center">Your posters, likes and details are sealed on this device and hidden until you unlock it. ${main ? `Unlock with your password or ${H.esc(face)}.` : 'Unlock with your password' + ' or approve it from your main device.'}</p>
            <button class="btn btn-gold btn-lg btn-block" data-so="lock">${LOCKI}Sign out and lock</button>
            <button class="btn btn-ghost btn-lg btn-block" data-so="cancel">Cancel</button>
            <p class="err" id="so-err"></p>
          </div>`;
      }
    }
    lb.addEventListener('click', async e => {
      const b = e.target.closest('[data-so]'); if (!b) return;
      const err = lb.querySelector('#so-err'); if (err) err.textContent = '';
      const a = b.dataset.so;
      if (a === 'skip') next();
      if (a === 'cancel') H.closeSheet();
      if (a === 'backup') H.openBackup();
      if (a === 'face') {
        b.disabled = true;
        try { await lock.setupFace({ name: acct.profile()?.name }); H.toast(`${face} is set up ✦`); next(); }
        catch (ex) { b.disabled = false; if (err) err.textContent = ex.message + (steps[i] === 'face' ? ' It\'s needed to lock your main device.' : ''); }
      }
      if (a === 'lock') {
        lb.querySelectorAll('button').forEach(x => { x.disabled = true; });
        try {
          const p = acct.profile();
          const state = await acct.exportState();
          await lock.lock(state, { name: p?.name || '', picture: p?.picture || '', main, topicId: await acct.topicId() });
          await acct.lockOut();
          H.closeSheet();
          location.reload();
        } catch (ex) { lb.querySelectorAll('button').forEach(x => { x.disabled = false; }); if (err) err.textContent = ex.message || 'Couldn\'t lock this device.'; }
      }
    });
    show();
  });
}

// ================================================================ main device: approve a locked device
function openApproval(req) {
  const face = lock.faceLabel();
  H.openSheet(`<div class="create-head"><div class="eyebrow">Sign-in request</div><h2 id="sheet-title">Let ${H.esc(req.name || 'a device')} back in?</h2>
      <p>A locked device of yours is asking to sign in. Only approve it if you see this code on that device.</p></div>
    <div class="match-code">${req.code.slice(0, 3)}<i></i>${req.code.slice(3)}</div>
    <div class="stack" id="ap-body">
      <button class="btn btn-gold btn-lg btn-block" data-ap="yes">${FACE}Approve with ${H.esc(face)}</button>
      <button class="btn btn-ghost btn-lg btn-block" data-ap="no">Decline</button>
      <p class="err" id="ap-err"></p>
    </div>`, body => {
    body.addEventListener('click', async e => {
      const b = e.target.closest('[data-ap]'); if (!b) return;
      const err = body.querySelector('#ap-err'); err.textContent = '';
      body.querySelectorAll('[data-ap]').forEach(x => { x.disabled = true; });
      try {
        if (b.dataset.ap === 'no') { await acct.answerApproval(req, false); H.closeSheet(); H.toast('Sign-in declined'); return; }
        // the face check: use this device's passkey, or set one up now (it's required on the main device anyway)
        if (await lock.faceSet()) await lock.assertFace();
        else if (await lock.faceAvailable()) await lock.setupFace({ name: acct.profile()?.name });
        else if (!confirm(`This browser can't use ${face}. Approve ${req.name || 'this device'} anyway?`)) throw new Error('Not approved.');
        await acct.answerApproval(req, true);
        H.closeSheet(); H.toast(`${H.esc(req.name || 'Your device')} is signing in ✦`);
      } catch (ex) { body.querySelectorAll('[data-ap]').forEach(x => { x.disabled = false; }); err.textContent = ex.message; }
    });
  });
}
