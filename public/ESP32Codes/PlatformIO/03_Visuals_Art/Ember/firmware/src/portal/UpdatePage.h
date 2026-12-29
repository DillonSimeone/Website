#pragma once

#ifdef EMBER_AUDIO
#define EMBER_OTA_TITLE "Ember-Audio OTA Update"
#else
#define EMBER_OTA_TITLE "Ember OTA Update"
#endif

static const char UPDATE_HTML[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>)rawliteral" EMBER_OTA_TITLE R"rawliteral(</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">)rawliteral" R"rawliteral(
  <style>
    body { background: #0b0d12; color: #e6e9f2; font-family: -apple-system, "Segoe UI", system-ui, sans-serif; padding: 24px; display: flex; justify-content: center; }
    .box { width: 100%; max-width: 420px; background: #141821; border: 1px solid #232938; border-radius: 12px; padding: 24px; }
    h2 { margin: 0 0 12px; background: linear-gradient(135deg, #7c9cff, #ff6d9c); -webkit-background-clip: text; background-clip: text; color: transparent; }
    input[type=file] { margin: 16px 0; width: 100%; color: #8893a8; }
    button { background: linear-gradient(135deg, #7c9cff, #ff6d9c); color: #fff; font-weight: 600; border: none; padding: 12px; width: 100%; border-radius: 8px; cursor: pointer; font-size: 14px; }
    #prg { width: 100%; height: 14px; background: #1a1f2b; border-radius: 7px; overflow: hidden; margin-top: 16px; display: none; border: 1px solid #232938; }
    #bar { width: 0%; height: 100%; background: linear-gradient(90deg, #7c9cff, #46d39a); transition: width 0.1s; }
    a { color: #7c9cff; text-decoration: none; font-size: 13px; display: inline-block; margin-bottom: 12px; }
  </style>
</head>
<body>
  <div class="box">
    <a href="/">&larr; Back to Ember Studio</a>
    <h2>OTA Firmware Update</h2>
    <p style="font-size:0.9em; color:#8893a8;">Select a compiled <code>firmware.bin</code> file to flash over Wi-Fi.</p>
    <form method='POST' action='/update' enctype='multipart/form-data' id='uploadForm'>
      <input type='file' name='update' id='fileInput' accept='.bin' required>
      <button type='submit' id='subBtn'>Flash Firmware</button>
    </form>
    <div id="prg"><div id="bar"></div></div>
    <p id="msg" style="margin-top:12px; font-size:0.85em; text-align:center; color:#8893a8;"></p>
  </div>
  <script>
    const form = document.getElementById('uploadForm');
    form.onsubmit = e => {
      e.preventDefault();
      const file = document.getElementById('fileInput').files[0];
      if (!file) return;
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/update', true);
      document.getElementById('prg').style.display = 'block';
      document.getElementById('subBtn').disabled = true;
      document.getElementById('msg').innerText = 'Uploading and flashing...';
      xhr.upload.onprogress = ev => {
        if (ev.lengthComputable) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          document.getElementById('bar').style.width = pct + '%';
        }
      };
      xhr.onload = () => {
        if (xhr.status == 200) {
          document.getElementById('msg').innerText = 'Update successful! Rebooting ESP32...';
          setTimeout(() => location.href = '/', 6000);
        } else {
          document.getElementById('msg').innerText = 'Update Failed: ' + xhr.responseText;
          document.getElementById('subBtn').disabled = false;
        }
      };
      const fd = new FormData();
      fd.append('update', file);
      xhr.send(fd);
    };
  </script>
</body>
</html>)rawliteral";
