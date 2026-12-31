
const app = document.getElementById('app');

const API_URL = 'http://127.0.0.1:5000/api/detect';

const ls = {
  get(k, d) {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch (e) {
      return false;
    }
  }
};

const esc = s => String(s).replace(/[&<>"]/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;'
}[c]));

const me = () => ls.get('sa_session', null);
const hist = () => ls.get('sa_h_' + me().email, []);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

let cur = null;
let pending = null;

const PUBLIC = ['home', 'about', 'contact', 'login', 'register'];

/* ---------- routing ---------- */

function route() {
  const r = location.hash.slice(1) || 'home';
  const v = views[r] ? r : 'home';

  if (!PUBLIC.includes(v) && !me()) {
    location.hash = 'login';
    return;
  }

  const links = [['home', 'Home'], ['about', 'About']]
    .concat(me() ? [
      ['dashboard', 'Dashboard'],
      ['upload', 'Upload'],
      ['history', 'History']
    ] : [])
    .concat([['contact', 'Contact']]);

  document.getElementById('nav').innerHTML =
    '<b>SonarAI</b>' +
    links.map(l =>
      `<a href="#${l[0]}" class="${l[0] == v ? 'on' : ''}">${l[1]}</a>`
    ).join('') +
    (me()
      ? `<a href="#" onclick="logout();return false">Log out (${esc(me().name)})</a>`
      : `<a href="#login">Log in</a><a class="btn p" href="#register">Register</a>`);

  app.innerHTML = views[v]();
  document.title = 'SonarAI | ' + v[0].toUpperCase() + v.slice(1);
  window.scrollTo(0, 0);

  if (views_after[v]) views_after[v]();
}

addEventListener('hashchange', route);

/* ---------- authentication ---------- */

const hash = s => btoa(unescape(encodeURIComponent(s + '|sonar')));

function register() {
  const n = f('name').trim();
  const e = f('email').trim().toLowerCase();
  const p = f('pw');
  const c = f('pw2');
  const users = ls.get('sa_users', {});

  const m =
    n.length < 2 ? 'Name needs at least 2 characters.' :
    !EMAIL.test(e) ? 'Enter a valid email address.' :
    (p.length < 8 || !/\d/.test(p) || !/[A-Za-z]/.test(p))
      ? 'Password needs 8+ characters with letters and numbers.' :
    p !== c ? 'Passwords do not match.' :
    users[e] ? 'That email is already registered.' : '';

  if (m) return msg(m);

  users[e] = { name: n, pw: hash(p) };
  ls.set('sa_users', users);
  location.hash = 'login';
}

function login() {
  const e = f('email').trim().toLowerCase();
  const u = ls.get('sa_users', {})[e];

  if (!EMAIL.test(e) || !u || u.pw !== hash(f('pw'))) {
    return msg('Incorrect email or password.');
  }

  ls.set('sa_session', { email: e, name: u.name });
  location.hash = 'dashboard';
}

function logout() {
  localStorage.removeItem('sa_session');
  location.hash = 'home';
}

const f = id => document.getElementById(id).value;

const msg = (t, ok) => {
  const m = document.getElementById('msg');
  if (!m) return;
  m.className = ok ? 'ok' : 'err';
  m.textContent = t;
};

/* ---------- image preview ---------- */

function sampleImage() {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 360;

  const x = c.getContext('2d');
  const im = x.createImageData(640, 360);

  for (let i = 0; i < 640 * 360; i++) {
    const v = Math.max(
      0,
      Math.min(255, 60 + Math.random() * 50 + (i % 640) / 30)
    );
    im.data.set([v, v, v, 255], 4 * i);
  }

  x.putImageData(im, 0, 0);

  for (let k = 0; k < 5; k++) {
    const px = 60 + Math.random() * 480;
    const py = 50 + Math.random() * 250;
    const w = 14 + Math.random() * 26;
    const h = 10 + Math.random() * 18;

    x.fillStyle = '#ebebeb';
    x.beginPath();
    x.ellipse(px, py, w, h, Math.random() * 3, 0, 6.3);
    x.fill();
  }

  c.toBlob(blob => {
    const file = new File([blob], 'sample_sonar.png', {
      type: 'image/png'
    });

    const im = new Image();
    im.onload = () => show(im, file.name, file);
    im.src = URL.createObjectURL(blob);
  }, 'image/png');
}

function pick(e) {
  const fl = e.target.files[0];

  const m = document.getElementById('msg');
  m.textContent = '';

  pending = null;
  document.getElementById('prev').innerHTML = '';
  document.getElementById('go').disabled = true;

  if (!fl) return;

  if (!/\.(jpe?g|png)$/i.test(fl.name)) {
    return msg('Only JPG, JPEG or PNG files are allowed.');
  }

  if (fl.size > 8 * 1024 * 1024) {
    return msg('File is larger than 8 MB.');
  }

  const im = new Image();

  im.onload = () => show(im, fl.name, fl);
  im.onerror = () => msg('That file is not a valid image.');

  im.src = URL.createObjectURL(fl);
}

function show(im, name, file) {
  pending = {
    img: im,
    name: name,
    file: file
  };

  const p = document.getElementById('prev');
  p.innerHTML = '';

  im.style.maxWidth = '100%';
  im.alt = 'Selected sonar image preview';

  p.appendChild(im);

  document.getElementById('go').disabled = false;
  msg('Ready: ' + name + '. Press Process image.', true);
}

/* ---------- backend detection ---------- */

function createPreview(img, detections) {
  const W = Math.min(640, img.naturalWidth);
  const H = Math.round(img.naturalHeight * W / img.naturalWidth);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);

  const orig = canvas.toDataURL('image/jpeg', 0.7);

  detections.forEach(o => {
    const sx = W / img.naturalWidth;
    const sy = H / img.naturalHeight;

    const x = o.x * sx;
    const y = o.y * sy;
    const w = o.width * sx;
    const h = o.height * sy;

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('Potential object', x, Math.max(13, y - 4));
  });

  const proc = canvas.toDataURL('image/jpeg', 0.7);

  const objs = detections.map(o => ({
    category: o.category || 'Potential object',
    kind: 'unclassified',
    confidence: null,
    x: o.x,
    y: o.y,
    w: o.width,
    h: o.height,
    area: o.area
  }));

  return { orig, proc, objs };
}

async function process() {
  if (!pending || !pending.file) {
    return msg('Please select an image first.');
  }

  const button = document.getElementById('go');
  button.disabled = true;
  button.textContent = 'Processing...';

  try {
    const formData = new FormData();
    formData.append('image', pending.file);

    const response = await fetch(API_URL, {
      method: 'POST',
      body: formData
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Detection failed.');
    }

    const r = createPreview(pending.img, data.detections || []);

    const h = hist();
    const id = Date.now();

    h.unshift({
      id,
      name: pending.name,
      date: id,
      orig: r.orig,
      proc: r.proc,
      objs: r.objs
    });

    while (h.length > 0 && !ls.set('sa_h_' + me().email, h)) {
      h.pop();
    }

    cur = id;
    pending = null;

    location.hash = 'result';

  } catch (error) {
    msg(
      'Error: ' + error.message +
      '. Check whether Flask backend is running.',
      false
    );
  } finally {
    button.disabled = false;
    button.textContent = 'Process image';
  }
}

/* ---------- results ---------- */

const item = () => hist().find(h => h.id === cur) || hist()[0];

const when = t => new Date(t).toLocaleString([], {
  dateStyle: 'medium',
  timeStyle: 'short'
});

const objTable = o => o.length
  ? `<div class="tab"><table>
      <tr>
        <th>Category</th>
        <th>Type</th>
        <th>Area</th>
      </tr>
      ${o.map(x => `
        <tr>
          <td>${esc(x.category)}</td>
          <td>Unclassified</td>
          <td>${x.area ?? '-'}</td>
        </tr>
      `).join('')}
    </table></div>`
  : '<p class="muted">No potential objects were detected in this image.</p>';

function openItem(id, v) {
  cur = id;
  location.hash = v;
}

/* ---------- contact ---------- */

function sendContact() {
  const n = f('cn').trim();
  const e = f('ce').trim();
  const m = f('cm').trim();

  if (n.length < 2 || !EMAIL.test(e) || m.length < 10) {
    return msg('Enter your name, a valid email and a message of at least 10 characters.');
  }

  const a = ls.get('sa_msgs', []);
  a.push({ n, e, m, t: Date.now() });

  ls.set('sa_msgs', a);

  ['cn', 'ce', 'cm'].forEach(i => {
    document.getElementById(i).value = '';
  });

  msg('Message sent. Thank you!', true);
}

/* ---------- views ---------- */

const form = (title, fields, btn, fn, alt) =>
  `<div style="max-width:440px;margin:0 auto" class="panel">
    <h1>${title}</h1>
    ${fields}
    <div id="msg" class="err" role="alert"></div>
    <button class="btn p" style="width:100%" onclick="${fn}()">${btn}</button>
    <p class="muted">${alt}</p>
  </div>`;

const views = {

  home: () => `
    <section class="hero">
      <div>
        <h1>Find debris on the seabed before it becomes a hazard.</h1>
        <p class="muted" style="font-size:1.15rem">
          Upload a side-scan sonar image. The system processes the image
          and highlights potential objects for further inspection.
        </p>
        <a class="btn p" href="#${me() ? 'upload' : 'register'}">Get started</a>
        <a class="btn" href="#about">How it works</a>
      </div>
      <div class="radar" role="img" aria-label="Sonar illustration">
        <span class="blip deb" style="left:58%;top:24%">Object</span>
        <span class="blip an" style="left:18%;top:62%">Object</span>
      </div>
    </section>

    <h2>About the project</h2>

    <div class="grid g3">
      <div class="panel">
        <h3>Upload</h3>
        <p class="muted">Add JPG or PNG sonar images and preview them first.</p>
      </div>
      <div class="panel">
        <h3>Detect</h3>
        <p class="muted">OpenCV image processing identifies potential bright regions.</p>
      </div>
      <div class="panel">
        <h3>Report</h3>
        <p class="muted">Review the processed image and detection results.</p>
      </div>
    </div>
  `,

  about: () => `
    <h1>About the project</h1>
    <div class="grid g2">
      ${[
        ['What is side-scan sonar?',
          'A sonar system that sends sound pulses sideways and records echoes to create images of the seabed.'],
        ['What is marine debris?',
          'Human-made waste on the seabed, including plastics, fishing nets, tires and metal objects.'],
        ['Why use image processing?',
          'Image processing can help identify unusual regions in sonar images for further inspection.'],
        ['Objectives',
          'Process sonar images, highlight potential objects and maintain detection history.'],
        ['Advantages',
          'Supports image review and helps organize potential object detections.'],
        ['Applications',
          'Environmental monitoring, seabed surveys and marine clean-up planning.']
      ].map(a => `
        <div class="panel">
          <h2 style="font-size:1.2rem">${a[0]}</h2>
          <p class="muted" style="margin:0">${a[1]}</p>
        </div>
      `).join('')}
    </div>
  `,

  contact: () => `
    <div style="max-width:560px;margin:0 auto" class="panel">
      <h1>Contact us</h1>
      <label for="cn">Name</label>
      <input id="cn">
      <label for="ce">Email</label>
      <input id="ce" type="email">
      <label for="cm">Message</label>
      <textarea id="cm" rows="5"></textarea>
      <div id="msg" class="err" role="alert"></div>
      <button class="btn p" onclick="sendContact()">Send message</button>
    </div>
  `,

  login: () => form(
    'Log in',
    `<label for="email">Email</label>
     <input id="email" type="email" autocomplete="email">
     <label for="pw">Password</label>
     <input id="pw" type="password" autocomplete="current-password">`,
    'Log in',
    'login',
    'New here? <a href="#register">Create an account</a>'
  ),

  register: () => form(
    'Create your account',
    `<label for="name">Full name</label>
     <input id="name">
     <label for="email">Email</label>
     <input id="email" type="email">
     <label for="pw">Password</label>
     <input id="pw" type="password">
     <div class="muted" style="font-size:.9rem">
       At least 8 characters, with letters and numbers.
     </div>
     <label for="pw2">Confirm password</label>
     <input id="pw2" type="password">`,
    'Create account',
    'register',
    'Already registered? <a href="#login">Log in</a>'
  ),

  dashboard: () => {
    const h = hist();
    const all = h.flatMap(x => x.objs);

    const bars = o => {
      const m = Math.max(1, ...Object.values(o));

      return Object.keys(o).length
        ? Object.entries(o).map(([k, v]) => `
            <div class="bar">
              <span>${esc(k)}</span>
              <i style="width:${v / m * 55}%"></i>
              <span>${v}</span>
            </div>
          `).join('')
        : '<p class="muted">Nothing to show yet. Process an image first.</p>';
    };

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.6rem">
        <h1>Welcome, ${esc(me().name)}</h1>
        <a class="btn p" href="#upload">Upload sonar image</a>
      </div>

      <div class="grid g4" style="margin:1rem 0">
        <div class="panel stat"><b>${h.length}</b>Images uploaded</div>
        <div class="panel stat"><b>${h.length}</b>Images processed</div>
        <div class="panel stat"><b>${all.length}</b>Potential objects</div>
        <div class="panel stat"><b>OpenCV</b>Processing method</div>
      </div>

      <div class="grid g2">
        <div class="panel">
          <h2 style="font-size:1.2rem">Potential object detections</h2>
          ${bars({ 'Potential objects': all.length })}
        </div>
        <div class="panel">
          <h2 style="font-size:1.2rem">Recent uploads</h2>
          ${bars({ 'Processed images': h.length })}
        </div>
      </div>

      <div class="panel" style="margin-top:1rem">
        <h2 style="font-size:1.2rem">Recent detection activity</h2>
        ${h.length
          ? `<div class="tab"><table>
              <tr><th>Image</th><th>Objects</th><th>Date</th><th></th></tr>
              ${h.slice(0, 5).map(x => `
                <tr>
                  <td>${esc(x.name)}</td>
                  <td>${x.objs.length}</td>
                  <td>${when(x.date)}</td>
                  <td><a class="btn" href="#" onclick="openItem(${x.id},'result');return false">Open</a></td>
                </tr>
              `).join('')}
            </table></div>`
          : '<p class="muted">No activity yet. <a href="#upload">Upload your first image</a>.</p>'}
      </div>
    `;
  },

  upload: () => `
    <h1>Sonar image upload</h1>
    <div class="panel">
      <label for="file">Choose a side-scan sonar image (JPG, JPEG or PNG, up to 8 MB)</label>
      <input id="file" type="file" accept=".jpg,.jpeg,.png" onchange="pick(event)">
      <div id="msg" class="err" role="alert"></div>
      <div id="prev" style="margin:.5rem 0"></div>
      <button id="go" class="btn p" disabled onclick="process()">Process image</button>
      <button class="btn" onclick="sampleImage()">Use a sample sonar image</button>
    </div>
  `,

  result: () => {
    const x = item();

    if (!x) {
      return '<h1>No results yet</h1><p><a href="#upload">Upload an image</a> to see detections.</p>';
    }

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:.6rem">
        <h1>Detection results</h1>
        <a class="btn p" href="#report">Open report</a>
      </div>

      <div class="warn">
        OpenCV image-processing result. Highlighted regions are potential objects,
        not confirmed marine debris classifications or trained AI predictions.
      </div>

      <div class="grid g2">
        <div class="panel">
          <h3>Original</h3>
          <img src="${x.orig}" alt="Original sonar image">
        </div>
        <div class="panel">
          <h3>Processed</h3>
          <img src="${x.proc}" alt="Sonar image with highlighted regions">
        </div>
      </div>

      <div class="panel" style="margin-top:1rem">
        <p class="muted">
          ${esc(x.name)} |
          Status: <b class="ok">Processed</b> |
          Method: <span class="pill demo">OpenCV</span> |
          ${when(x.date)}
        </p>
        ${objTable(x.objs)}
      </div>
    `;
  },

  report: () => {
    const x = item();

    if (!x) return '<h1>No report yet</h1>';

    return `
      <div class="noprint panel" style="margin-bottom:1rem">
        <b>To save a PDF:</b> use your browser's Print option and choose Save as PDF.
        <a href="#result">Back to results</a>
      </div>

      <h1>Sonar Detection Report</h1>

      <p>
        File: ${esc(x.name)}<br>
        Date: ${when(x.date)}<br>
        Method: OpenCV image processing
      </p>

      <div class="grid g2">
        <div>
          <h3>Original</h3>
          <img src="${x.orig}" alt="Original sonar image">
        </div>
        <div>
          <h3>Processed</h3>
          <img src="${x.proc}" alt="Processed sonar image">
        </div>
      </div>

      <h3>Potential objects</h3>
      ${objTable(x.objs)}

      <p><b>Summary:</b> ${x.objs.length} potential object(s) identified.</p>
    `;
  },

  history: () => `
    <h1>Detection history</h1>

    <div class="grid g3" style="margin-bottom:1rem">
      <div>
        <label class="muted" for="hq" style="margin:0 0 .25rem">Search by file name</label>
        <input id="hq" oninput="hrender()">
      </div>
    </div>

    <div class="panel" id="hl"></div>
  `
};

const views_after = {
  history: () => hrender()
};

function hrender() {
  const q = f('hq').toLowerCase();

  const rows = hist().filter(x =>
    x.name.toLowerCase().includes(q)
  );

  document.getElementById('hl').innerHTML = rows.length
    ? `<div class="tab"><table>
        <tr><th>Image</th><th>Objects</th><th>Date</th><th></th></tr>
        ${rows.map(x => `
          <tr>
            <td>${esc(x.name)}</td>
            <td>${x.objs.length}</td>
            <td>${when(x.date)}</td>
            <td style="white-space:nowrap">
              <a class="btn" href="#" onclick="openItem(${x.id},'result');return false">View</a>
              <a class="btn p" href="#" onclick="openItem(${x.id},'report');return false">Report</a>
            </td>
          </tr>
        `).join('')}
      </table></div>`
    : '<p class="muted">No images match. Clear the search or <a href="#upload">upload an image</a>.</p>';
}

route();
