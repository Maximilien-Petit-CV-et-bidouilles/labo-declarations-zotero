// Longues listes d’auteurs (Suivi, Admin) : la suite s’affiche avec un bouton, au clavier comme au doigt.
function moreAuthors(noms) {   // noms : déjà échappés
  if (!noms.length) return '';
  var label = '+' + noms.length + (noms.length > 1 ? ' auteurs' : ' auteur');
  return '<span hidden>, ' + noms.join(', ') + '</span> <button type="button" class="more-auth" aria-expanded="false" data-more="' + label + '">' + label + '</button>';
}
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('button.more-auth');
  if (!b) return;
  var rest = b.previousElementSibling, open = rest.hidden;
  rest.hidden = !open;
  b.setAttribute('aria-expanded', String(open));
  b.textContent = open ? 'Réduire' : b.getAttribute('data-more');
});
