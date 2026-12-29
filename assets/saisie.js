/* Formulaires Publication et Conférence : le navigateur demande confirmation avant de quitter une saisie commencée.
   SaisieGarde(formulaire) → { propre } ; propre() : rien à perdre (formulaire envoyé ou remis à zéro).
   Le type, le déclarant et la liste d'ajout rapide ne comptent pas : ils ne sont pas une saisie. */
window.SaisieGarde = (form) => {
  'use strict';
  const LIBRES = new Set(['pubType', 'declarant', 'lab-author']);
  const lu = () => [...form.elements].filter((e) => e.matches('input, select, textarea') && !LIBRES.has(e.name || e.id))
    .map((e) => (e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? e.name + '=oui' : '') : e.value.trim() && e.name + '=' + e.value.trim())).filter(Boolean).join('\n');
  const garde = (e) => { if (!form.hidden && lu() !== depart) { e.preventDefault(); e.returnValue = ''; } };
  let depart = lu();
  // posée seulement une fois la saisie commencée : la page reste sinon gardée en mémoire par le navigateur
  const pose = () => window.addEventListener('beforeunload', garde);
  form.addEventListener('input', pose); form.addEventListener('change', pose);
  return { propre() { depart = lu(); window.removeEventListener('beforeunload', garde); } };
};
