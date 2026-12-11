// arcane-target overlay. Receives "theme", "state" and "menu" from the client script; sends "ready", "select", "close".
(function () {
  var root = document.getElementById("root");
  var list = document.getElementById("options");
  var menu = false;
  var focusIndex = -1;
  var items = [];
  var releaseKey = null;

  function send(name, payload) { callEvent(name, payload == null ? null : JSON.stringify(payload)); }

  function isImage(icon) { return /^(fw|https?):\/\//i.test(icon) || /\.(png|svg|jpe?g|webp|gif)$/i.test(icon); }

  function render(options) {
    items = options || [];
    focusIndex = -1;
    var nodes = items.map(function (o, i) {
      var li = document.createElement("li");
      var icon = document.createElement("span");
      icon.className = "icon";
      if (o.icon) {
        if (isImage(o.icon)) { var img = document.createElement("img"); img.src = o.icon; icon.appendChild(img); }
        else icon.textContent = o.icon;
      } else icon.textContent = "•";
      var label = document.createElement("span");
      label.className = "label";
      label.textContent = o.label;
      li.appendChild(icon);
      li.appendChild(label);
      li.addEventListener("mouseenter", function () { setFocus(i); });
      li.addEventListener("mousedown", function (e) {
        if (!menu || e.button !== 0) return;
        e.stopPropagation();
        send("select", { key: o.key });
      });
      return li;
    });
    list.replaceChildren.apply(list, nodes);
    root.classList.toggle("has-target", items.length > 0);
  }

  function setFocus(i) {
    focusIndex = i;
    Array.prototype.forEach.call(list.children, function (li, j) { li.classList.toggle("focus", j === i); });
  }

  window.addEventListener("theme", function (e) {
    var t = e.detail || {};
    var s = document.documentElement.style;
    if (t.eye) s.setProperty("--eye", t.eye);
    if (t.active) s.setProperty("--active", t.active);
    if (t.text) s.setProperty("--text", t.text);
    if (t.background) s.setProperty("--bg", t.background);
    if (t.accent) s.setProperty("--accent", t.accent);
  });

  window.addEventListener("state", function (e) {
    if (menu) return;
    var d = e.detail || {};
    root.classList.toggle("hidden", !d.active);
    render(d.active ? d.options : []);
  });

  window.addEventListener("menu", function (e) {
    var d = e.detail || {};
    menu = !!d.open;
    releaseKey = d.releaseKey || null;
    root.classList.toggle("menu", menu);
    if (menu) { root.classList.remove("hidden"); render(d.options); if (items.length) setFocus(0); }
  });

  // While the menu has focus the game gets no input, so the page owns closing it.
  window.addEventListener("mousedown", function (e) { if (menu && (e.button === 2 || e.target === document.body || e.target === root)) send("close"); });
  window.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  window.addEventListener("keyup", function (e) { if (menu && releaseKey && e.key === releaseKey) send("close"); });
  window.addEventListener("keydown", function (e) {
    if (!menu) return;
    if (e.key === "Escape" || e.key === "Backspace") { send("close"); return; }
    if (e.key === "ArrowDown" || e.key === "s") { setFocus(Math.min(items.length - 1, focusIndex + 1)); e.preventDefault(); }
    else if (e.key === "ArrowUp" || e.key === "w") { setFocus(Math.max(0, focusIndex - 1)); e.preventDefault(); }
    else if (e.key === "Enter" || e.key === "e" || e.key === " ") { if (items[focusIndex]) send("select", { key: items[focusIndex].key }); }
    else if (/^[1-9]$/.test(e.key) && items[Number(e.key) - 1]) send("select", { key: items[Number(e.key) - 1].key });
  });

  send("ready");
})();
