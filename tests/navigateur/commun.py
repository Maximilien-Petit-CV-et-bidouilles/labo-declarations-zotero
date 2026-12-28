# Outils communs aux vérifications dans le navigateur (voir ../LISEZMOI.md). Aucune ne touche Zotero, HAL ou un autre service : tout est simulé.
import os, re, subprocess, sys, tempfile
ICI = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(ICI))
OUT = os.path.join(os.environ.get('SORTIE', os.path.join(tempfile.gettempdir(), 'labo-captures')), '')          # captures d'écran et fichiers fabriqués, hors du dépôt
os.makedirs(OUT, exist_ok=True)


def _axe():
    """axe-core (contrôle d'accessibilité), installé une fois hors du dépôt."""
    d = os.path.join(tempfile.gettempdir(), 'labo-axe'); f = os.path.join(d, 'node_modules', 'axe-core', 'axe.min.js')
    if not os.path.exists(f):
        os.makedirs(d, exist_ok=True); subprocess.run(['npm', 'i', '--silent', '--no-save', '--prefix', d, 'axe-core@4'], check=True)
    return open(f, encoding='utf-8').read()


AXE = _axe()


def word(source, forme):
    """Fabrique un CV Word à partir de donnees/<source>.txt. forme : simple | puces | deux_colonnes. → chemin du fichier"""
    import docx
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    d = docx.Document()
    if forme == 'deux_colonnes':
        d.sections[0]._sectPr.xpath('./w:cols')[0].set(qn('w:num'), '2')
    for ligne in open(os.path.join(ICI, 'donnees', source + '.txt'), encoding='utf-8').read().split('\n'):
        ligne = ligne.strip()
        if not ligne: continue
        p = d.add_paragraph(style='List Bullet' if forme == 'puces' and re.search(r'\(\d{4}\)', ligne) else None); p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        m = re.search(r'https?://\S+$', ligne)
        if m:                                            # l'adresse est cachée derrière « [lien] »
            p.add_run(ligne[:m.start()]); h = OxmlElement('w:hyperlink'); r = OxmlElement('w:r'); t = OxmlElement('w:t'); t.text = '[lien]'; r.append(t); h.append(r)
            h.set(qn('r:id'), p.part.relate_to(m[0], 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True)); p._p.append(h)
        else:
            p.add_run(ligne[:len(ligne) // 2]); p.add_run(ligne[len(ligne) // 2:]).italic = True
    f = os.path.join(OUT, f'{source}_{forme}.docx'); d.save(f); return f
