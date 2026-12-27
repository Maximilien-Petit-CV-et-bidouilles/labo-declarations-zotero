/* Alternative textuelle des graphiques : le <canvas> reçoit un nom accessible, et ses valeurs sont données
   dans un tableau repliable placé juste dessous (utile à tous, indispensable avec un lecteur d'écran).
   ChartAlt.set(canvas, 'Titre', ['Année', 'Publications'], [['2025', 12], …]) */
(function (root) {
  function set(canvas, title, headers, rows) {
    var wrap = canvas.parentElement, box = wrap.nextElementSibling;
    if (!box || !box.classList.contains('chart-data')) {
      box = document.createElement('details');
      box.className = 'chart-data';
      wrap.after(box);
    }
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', title + '. Les valeurs figurent dans le tableau qui suit le graphique.');
    var sum = document.createElement('summary'), table = document.createElement('table');
    sum.textContent = 'Voir les valeurs';
    var hid = document.createElement('span');
    hid.className = 'visually-hidden'; hid.textContent = ' du graphique « ' + title + ' »';
    sum.append(hid);
    var cap = document.createElement('caption');
    cap.className = 'visually-hidden'; cap.textContent = title;
    var hr = document.createElement('tr');
    headers.forEach(function (h) { var th = document.createElement('th'); th.scope = 'col'; th.textContent = h; hr.append(th); });
    var thead = document.createElement('thead'), tbody = document.createElement('tbody');
    thead.append(hr);
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      r.forEach(function (v, i) { var c = document.createElement(i ? 'td' : 'th'); if (!i) c.scope = 'row'; c.textContent = v; tr.append(c); });
      tbody.append(tr);
    });
    table.append(cap, thead, tbody);
    var scroll = document.createElement('div');
    scroll.className = 'chart-data-scroll'; scroll.tabIndex = 0;   // défilable au clavier
    scroll.setAttribute('role', 'group'); scroll.setAttribute('aria-label', title + ' : valeurs');
    scroll.append(table);
    box.replaceChildren(sum, scroll);          // l'état ouvert / fermé du bloc est conservé
  }
  root.ChartAlt = { set: set };
})(window);
