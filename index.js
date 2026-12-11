// ============================================================
//   HASHIRAMA ULTRA FAST GC LOCK v3 — Unlimited Fast Reset + Custom Name
// ============================================================

process.on("uncaughtException", (err) => {
  console.error("💥 UNCAUGHT:", err && err.stack ? err.stack : err);
});
process.on("unhandledRejection", (err) => {
  console.error("💥 UNHANDLED:", err && err.stack ? err.stack : err);
});

const express = require("express");
const app = express();
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

let login;
try {
  login = require("@dongdev/fca-unofficial");
  console.log("✅ FCA loaded");
} catch (e) {
  console.error("❌ FCA LOAD FAILED:", e.message);
  login = null;
}

// ================= STATE =================
const runtime = {
  running: false,
  api: null,
  groupUid: "",
  botUid: "",
  startTime: 0,
  resets: 0,
  logs: [],
  fastTimer: null,
  inFlightName: 0,
  lastNameResetAt: 0,
};

const lockState = {
  gcName: "",
  nickMap: {}, // uid -> locked nickname
};

function addLog(msg, type = "info") {
  runtime.logs.push({ time: new Date().toLocaleTimeString(), msg, type });
  if (runtime.logs.length > 120) runtime.logs.shift();
  console.log(`[${type}] ${msg}`);
}

// ================= ULTRA FAST UNLIMITED RESET =================
function fireNameReset(api, reason = "auto") {
  if (!runtime.running || !lockState.gcName || !runtime.groupUid) return;
  const now = Date.now();
  // Avoid duplicate burst within 120ms while allowing unlimited continuous resets
  if (runtime.inFlightName >= 4) return;
  if (now - runtime.lastNameResetAt < 120 && reason.startsWith("scan")) return;

  runtime.lastNameResetAt = now;
  runtime.inFlightName++;

  api.setTitle(lockState.gcName, runtime.groupUid, (err) => {
    runtime.inFlightName = Math.max(0, runtime.inFlightName - 1);
    if (!err) {
      runtime.resets++;
      addLog(`⚡ [${reason}] GC Name locked back: "${lockState.gcName}"`, "warn");
    } else {
      addLog(`⚠️ setTitle err (${err.message || err})`, "err");
    }
  });
}

function forceResetNick(api, uid, expectedNick) {
  if (!runtime.running || !uid || !runtime.groupUid) return;
  api.changeNickname(expectedNick, runtime.groupUid, uid, (err) => {
    if (!err) {
      runtime.resets++;
      addLog(`🔒 Nick reset [${uid}] -> "${expectedNick || "(blank)"}"`, "warn");
    } else {
      addLog(`⚠️ Nick fail [${uid}]: ${err.message || err}`, "err");
    }
  });
}

function verifyAndEnforceAll(api) {
  if (!runtime.running || !runtime.groupUid) return;

  api.getThreadInfo(runtime.groupUid, (err, info) => {
    if (err || !info) return;

    // 1. Check & Force Group Name
    if (lockState.gcName && info.threadName !== lockState.gcName) {
      fireNameReset(api, "scan-fast");
    }

    // 2. Check & Force All Nicknames
    if (Array.isArray(info.userInfo)) {
      let delay = 0;
      info.userInfo.forEach((u) => {
        if (!u || !u.id) return;
        const uid = String(u.id);
        const currentNick = u.nickname || "";
        if (lockState.nickMap[uid] === undefined) {
          lockState.nickMap[uid] = currentNick;
        } else if (currentNick !== lockState.nickMap[uid]) {
          const targetNick = lockState.nickMap[uid];
          setTimeout(() => {
            forceResetNick(api, uid, targetNick);
          }, delay);
          delay += 750;
        }
      });
    }
  });
}

// ================= INSTANT MQTT EVENT LISTENER =================
function handleEvent(api, event) {
  if (!runtime.running || !event) return;
  if (String(event.threadID) !== String(runtime.groupUid)) return;

  const actor = String(event.author || "");
  if (runtime.botUid && actor === String(runtime.botUid)) return;

  // Instant GC Name Counter (Triple-tap: 0ms + 400ms + 900ms)
  if (event.logMessageType === "log:thread-name") {
    const changedTo = (event.logMessageData && event.logMessageData.name) || "";
    if (lockState.gcName && changedTo !== lockState.gcName) {
      addLog(`🚨 Name changed to "${changedTo}" by ${actor || "user"}`, "err");
      fireNameReset(api, "instant-1");
      setTimeout(() => fireNameReset(api, "instant-2"), 400);
      setTimeout(() => fireNameReset(api, "instant-3"), 900);
    }
  }

  // Instant Nickname Counter (Double-tap: 0ms + 850ms)
  if (event.logMessageType === "log:user-nickname" && event.logMessageData) {
    const targetId = String(event.logMessageData.participant_id || "");
    const changedNick = event.logMessageData.nickname || "";
    if (targetId && lockState.nickMap[targetId] !== undefined) {
      const lockedNick = lockState.nickMap[targetId];
      if (changedNick !== lockedNick) {
        addLog(`🚨 Nick changed for ${targetId} by ${actor || "user"}`, "err");
        forceResetNick(api, targetId, lockedNick);
        setTimeout(() => forceResetNick(api, targetId, lockedNick), 850);
      }
    }
  }
}

// ================= API ROUTES =================
app.post("/api/lock", (req, res) => {
  if (!login) return res.json({ ok: false, msg: "FCA module load nahi hua" });
  if (runtime.running) return res.json({ ok: false, msg: "Lock pehle se active hai! Pehle Stop karo." });

  const { groupUid, gcName, appstate } = req.body;
  if (!groupUid || !appstate) {
    return res.json({ ok: false, msg: "Group UID aur AppState dono bharo!" });
  }

  let parsedState;
  try {
    parsedState = JSON.parse(appstate);
    if (!Array.isArray(parsedState) || parsedState.length === 0) {
      throw new Error("Empty array");
    }
  } catch (e) {
    return res.json({ ok: false, msg: "❌ Invalid AppState JSON array!" });
  }

  const cUser = parsedState.find((c) => c && c.key === "c_user");
  runtime.botUid = cUser ? String(cUser.value) : "";
  runtime.groupUid = String(groupUid).trim();
  runtime.logs = [];
  runtime.resets = 0;
  runtime.inFlightName = 0;
  runtime.lastNameResetAt = 0;
  lockState.gcName = String(gcName || "").trim();
  lockState.nickMap = {};

  addLog("🚀 FB Login start ho raha hai...", "info");

  let replied = false;
  const sendOnce = (data) => {
    if (!replied) {
      replied = true;
      res.json(data);
    }
  };

  login({ appState: parsedState }, (err, api) => {
    if (err || !api) {
      const m = (err && err.message) || "Login failed";
      addLog("❌ Login error: " + m, "err");
      return sendOnce({ ok: false, msg: "Login failed: " + m });
    }

    if (typeof api.getCurrentUserID === "function") {
      runtime.botUid = String(api.getCurrentUserID() || runtime.botUid);
    }

    api.setOptions({ listenEvents: true, selfListen: false });
    runtime.api = api;
    runtime.running = true;
    runtime.startTime = Date.now();
    addLog(`✅ Connected (Bot UID: ${runtime.botUid || "OK"})`, "ok");

    api.getThreadInfo(runtime.groupUid, (infoErr, info) => {
      if (infoErr || !info) {
        addLog("❌ Group nahi mila — Group UID check karo!", "err");
        return;
      }

      if (lockState.gcName) {
        if (info.threadName !== lockState.gcName) {
          fireNameReset(api, "initial-set");
        }
        addLog(`🔒 Custom GC Name Locked: "${lockState.gcName}"`, "ok");
      } else {
        lockState.gcName = info.threadName || "";
        addLog(`🔒 Current GC Name Locked: "${lockState.gcName}"`, "ok");
      }

      lockState.nickMap = {};
      (info.userInfo || []).forEach((u) => {
        if (u && u.id) {
          lockState.nickMap[String(u.id)] = u.nickname || "";
        }
      });

      addLog(`🔒 ${Object.keys(lockState.nickMap).length} Members ke Nicknames Locked`, "ok");
      addLog("⚡ ULTRA-FAST UNLIMITED LOCK ACTIVE!", "ok");
    });

    api.listenMqtt((listenErr, event) => {
      if (listenErr || !event) return;
      if (event.type === "event") {
        handleEvent(api, event);
      }
    });

    // Fast 1.5-second continuous scan loop
    if (runtime.fastTimer) clearInterval(runtime.fastTimer);
    runtime.fastTimer = setInterval(() => {
      verifyAndEnforceAll(api);
    }, 1500);

    sendOnce({ ok: true });
  });
});

app.post("/api/updatename", (req, res) => {
  if (!runtime.running || !runtime.api) {
    return res.json({ ok: false, msg: "Bot abhi offline hai!" });
  }
  const newName = String((req.body && req.body.gcName) || "").trim();
  if (!newName) return res.json({ ok: false, msg: "Naya GC Name likho!" });

  lockState.gcName = newName;
  fireNameReset(runtime.api, "live-update");
  addLog(`✏️ Locked GC Name updated to: "${newName}"`, "ok");
  res.json({ ok: true });
});

app.post("/api/stop", (req, res) => {
  if (!runtime.running) return res.json({ ok: false, msg: "Bot already offline hai" });
  if (runtime.fastTimer) clearInterval(runtime.fastTimer);
  runtime.fastTimer = null;
  try {
    if (runtime.api && typeof runtime.api.logout === "function") {
      runtime.api.logout(() => {});
    }
  } catch (e) {}
  runtime.running = false;
  runtime.api = null;
  addLog("⏹ Lock Stopped", "warn");
  res.json({ ok: true });
});

app.get("/api/status", (req, res) => {
  const uptime = runtime.running && runtime.startTime
    ? Math.floor((Date.now() - runtime.startTime) / 1000)
    : 0;
  res.json({
    running: runtime.running,
    gcName: lockState.gcName,
    nickCount: Object.keys(lockState.nickMap).length,
    resets: runtime.resets,
    uptime,
    logs: runtime.logs,
  });
});

app.get("/health", (req, res) => res.send("OK"));

// ================= PANEL HTML =================
const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>HASH1R4M4 ULTRA FAST GC LOCK 🔒</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box;font-family:'Segoe UI',system-ui,sans-serif}
  body{min-height:100vh;background:#070714;color:#fff;display:flex;align-items:center;justify-content:center;padding:18px;
    background-image:radial-gradient(circle at 20% 20%,rgba(139,92,246,.28),transparent 45%),
    radial-gradient(circle at 80% 80%,rgba(236,72,153,.22),transparent 45%)}
  .box{width:100%;max-width:560px;background:rgba(255,255,255,.05);backdrop-filter:blur(16px);
    border:1px solid rgba(255,255,255,.12);border-radius:22px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.5)}
  h1{text-align:center;font-size:25px;font-weight:900;letter-spacing:1px;
    background:linear-gradient(90deg,#c084fc,#f472b6,#38bdf8);-webkit-background-clip:text;color:transparent}
  .sub{text-align:center;color:#94a3b8;font-size:12.5px;margin:6px 0 18px}
  label{display:block;font-size:11.5px;color:#cbd5e1;margin-bottom:6px;text-transform:uppercase;font-weight:700;letter-spacing:.5px}
  input,textarea{width:100%;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.14);
    background:rgba(0,0,0,.45);color:#fff;font-size:14px;outline:none;margin-bottom:13px}
  input:focus,textarea:focus{border-color:#a855f7;box-shadow:0 0 0 3px rgba(168,85,247,.25)}
  textarea{min-height:105px;resize:vertical;font-family:'Consolas',monospace;font-size:12px}
  .row{display:flex;gap:10px}
  button{flex:1;padding:13px;border:none;border-radius:13px;font-weight:800;font-size:13.5px;cursor:pointer;text-transform:uppercase;letter-spacing:.6px;transition:.2s}
  .start{background:linear-gradient(135deg,#22c55e,#15803d);color:#fff}
  .stop{background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff}
  .upd{background:linear-gradient(135deg,#8b5cf6,#6d28d9);color:#fff;flex:0 0 auto;padding:0 16px;height:44px}
  button:disabled{opacity:.4;cursor:not-allowed}
  .status{display:flex;align-items:center;justify-content:space-between;margin-top:15px;padding:12px 14px;border-radius:12px;background:rgba(0,0,0,.4);border:1px solid rgba(255,255,255,.08);font-size:13px}
  .badge{display:flex;align-items:center;gap:8px;font-weight:700}
  .dot{width:10px;height:10px;border-radius:50%;background:#ef4444}
  .dot.on{background:#22c55e;box-shadow:0 0 10px #22c55e}
  .meta{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px;text-align:center}
  .card{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px}
  .card b{display:block;font-size:18px;color:#e879f9}
  .card span{font-size:10.5px;color:#94a3b8;text-transform:uppercase}
  .logs{margin-top:14px;height:190px;overflow-y:auto;background:rgba(0,0,0,.55);border-radius:12px;padding:10px;font-family:'Consolas',monospace;font-size:12px;line-height:1.65;border:1px solid rgba(255,255,255,.08)}
  .ok{color:#4ade80}.warn{color:#fbbf24}.err{color:#f87171}.info{color:#38bdf8}.t{color:#64748b;margin-right:6px}
</style>
</head>
<body>
<div class="box">
  <h1>⚡ H4SH1R4M4 FAST GC LOCK</h1>
  <p class="sub">GC Name likho + Group UID & AppState dalo — Unlimited Fast Lock</p>

  <label>🆔 Group UID</label>
  <input id="groupUid" placeholder="1234567890123456">

  <label>✏️ GC Name to Lock (Khali chhodo to current name lock hoga)</label>
  <div class="row">
    <input id="gcName" placeholder="MADE BY PETER ❤️" style="flex:1">
    <button class="upd" id="btnUpd" onclick="updateLiveName()" disabled>Update</button>
  </div>

  <label>🔑 AppState JSON (C3C)</label>
  <textarea id="appstate" placeholder='[{"key":"c_user","value":"..."}]'></textarea>

  <div class="row">
    <button class="start" id="btnStart" onclick="startLock()">🔒 Lock GC</button>
    <button class="stop" id="btnStop" onclick="stopLock()" disabled>⏹ Stop</button>
  </div>

  <div class="status">
    <div class="badge"><span class="dot" id="dot"></span><span id="st">Offline</span></div>
    <div id="lockedTitle" style="color:#c084fc;font-size:12px;max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>
  </div>

  <div class="meta">
    <div class="card"><b id="mNicks">0</b><span>Nicks Locked</span></div>
    <div class="card"><b id="mResets">0</b><span>Resets Done</span></div>
    <div class="card"><b id="mUp">00:00</b><span>Uptime</span></div>
  </div>

  <div class="logs" id="logs"></div>
</div>

<script>
const $ = id => document.getElementById(id);

async function startLock(){
  const groupUid = $('groupUid').value.trim();
  const gcName = $('gcName').value.trim();
  const appstate = $('appstate').value.trim();
  if(!groupUid || !appstate) return alert('Group UID aur AppState dono dalo!');
  $('btnStart').disabled = true;
  $('btnStart').textContent = '⏳ Locking...';
  try{
    const r = await fetch('/api/lock',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({groupUid, gcName, appstate})
    });
    const d = await r.json();
    if(!d.ok){
      alert(d.msg);
      $('btnStart').disabled = false;
      $('btnStart').textContent = '🔒 Lock GC';
      return;
    }
    $('btnStart').textContent = '🔒 Lock GC';
    poll();
  }catch(e){
    alert('Error: ' + e.message);
    $('btnStart').disabled = false;
    $('btnStart').textContent = '🔒 Lock GC';
  }
}

async function updateLiveName(){
  const gcName = $('gcName').value.trim();
  if(!gcName) return alert('Naya GC Name likho!');
  $('btnUpd').disabled = true;
  try{
    const r = await fetch('/api/updatename',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({gcName})
    });
    const d = await r.json();
    if(!d.ok) alert(d.msg);
    poll();
  }catch(e){}
  $('btnUpd').disabled = false;
}

async function stopLock(){
  $('btnStop').disabled = true;
  await fetch('/api/stop',{method:'POST'});
  poll();
}

function fmt(s){
  return String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
}

async function poll(){
  try{
    const r = await fetch('/api/status');
    const d = await r.json();
    $('mNicks').textContent = d.nickCount || 0;
    $('mResets').textContent = d.resets || 0;
    $('mUp').textContent = fmt(d.uptime || 0);
    $('lockedTitle').textContent = d.gcName ? '🔒 ' + d.gcName : '';
    const el = $('logs');
    el.innerHTML = (d.logs || []).map(l => '<div><span class="t">['+l.time+']</span><span class="'+l.type+'">'+l.msg+'</span></div>').join('');
    el.scrollTop = el.scrollHeight;
    if(d.running){
      $('dot').classList.add('on');
      $('st').textContent = 'LOCKED & ACTIVE';
      $('btnStart').disabled = true;
      $('btnStop').disabled = false;
      $('btnUpd').disabled = false;
    }else{
      $('dot').classList.remove('on');
      $('st').textContent = 'Offline';
      $('btnStart').disabled = false;
      $('btnStop').disabled = true;
      $('btnUpd').disabled = true;
    }
  }catch(e){}
}
poll();
setInterval(poll, 2000);
</script>
</body>
</html>`;

app.get("/", (req, res) => res.type("html").send(HTML));

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🔥 Ultra Fast GC Lock Server v3 running on ${PORT}`);
});
