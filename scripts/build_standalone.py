from pathlib import Path
r=Path(__file__).resolve().parents[1]
s=(r/'game/index.template.html').read_text(encoding='utf-8')
for key,name in [('STYLE','style.css'),('ENGINE','engine.js'),('LEVELS','levels.js'),('APP','app.js')]:
    s=s.replace('{{'+key+'}}',(r/'game'/name).read_text(encoding='utf-8'),1)
(r/'index.html').write_bytes(s.encode('utf-8'))
