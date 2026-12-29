"""Read-only source audit of the approved Aurora pages (no backend requests)."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from collections import Counter
import unittest

ROOT=Path(__file__).resolve().parents[1]
PAGES=(
 "admin.html","ao-vivo.html","area.html","chat-demo.html","chat.html","connect.html",
 "conta.html","documentos.html","equipe.html","explorar.html","gifts.html","index.html",
 "live.html","minhas-publicacoes.html","moderacao.html","penalidades.html","perfil.html",
 "privacidade-admin.html","privacidade.html","publicar.html","ranking.html","recuperar.html",
 "recursos.html","regras.html","seguranca.html","termos-moedas.html","termos.html",
 "verificacao-admin.html","verificacao.html","wallet.html",
)
class Page(HTMLParser):
 def __init__(self):
  super().__init__(convert_charrefs=True)
  self.ids=Counter(); self.refs=[];self.titles=0;self.viewport=0;self.languages=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if a.get("id"):self.ids[a["id"]]+=1
  if tag=="title":self.titles+=1
  if tag=="meta" and a.get("name","").lower()=="viewport":self.viewport+=1
  if tag=="html":self.languages.append(a.get("lang",""))
  if tag in {"script","img","source","video","audio"}: v=a.get("src")
  elif tag in {"link","a"}:v=a.get("href")
  else:v=None
  if v:self.refs.append(v)
  if tag=="meta" and a.get("http-equiv","").lower()=="refresh":
   target=a.get("content","").split("url=",1)
   if len(target)==2:self.refs.append(target[1].strip())
 def handle_startendtag(self,tag,attrs):self.handle_starttag(tag,attrs)

def local(ref,page):
 try:u=urlsplit(ref)
 except ValueError:return None
 if u.scheme or u.netloc or not u.path or u.path.startswith("//"):return None
 path=unquote(u.path)
 if path=="/":return ROOT/"index.html"
 return (ROOT/path.lstrip("/") if path.startswith("/") else page.parent/path).resolve()

class Aurora(unittest.TestCase):
 def test_exact_approved_pages(self):self.assertEqual(len(PAGES),30);self.assertEqual(len(set(PAGES)),30)
 def test_routes_and_static_assets(self):
  for name in PAGES:
   with self.subTest(page=name):
    path=ROOT/name;self.assertTrue(path.is_file(),name)
    page=Page();page.feed(path.read_text(encoding="utf-8"))
    self.assertEqual(page.titles,1,"one title required")
    self.assertEqual(page.viewport,1,"one responsive viewport required")
    self.assertEqual([x for x,n in page.ids.items() if n>1],[],"duplicate element IDs")
    self.assertTrue(all(lang.lower().startswith("pt") for lang in page.languages),"page must retain Portuguese language")
    for ref in page.refs:
     target=local(ref,path)
     if target is None:continue
     self.assertTrue(target.is_relative_to(ROOT),f"path escapes root: {ref}")
     ok=target.is_file() or (target/"index.html").is_file() or (not target.suffix and target.with_suffix(".html").is_file())
     self.assertTrue(ok,f"missing local link or asset: {ref}")
if __name__=="__main__":unittest.main(verbosity=2)
