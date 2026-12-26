// Menu mobile : montre l'onglet courant et signale qu'il y a une suite à droite.
(function () {
  var nav = document.querySelector('.topnav');
  if (!nav) return;
  function update() {
    var more = nav.scrollWidth > nav.clientWidth + 4 && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4;
    nav.classList.toggle('more', more);
  }
  nav.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  var cur = nav.querySelector('a[aria-current="page"]');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2);
  update();
})();
