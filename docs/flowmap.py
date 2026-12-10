import re,sys,glob,os,html
d=sys.argv[1]
for f in sorted(glob.glob(d+'/project/*.dc.html')):
    s=open(f).read()
    name=os.path.basename(f).replace('.dc.html','')
    body=s.split('<x-dc>')[1].split('</x-dc>')[0] if '<x-dc>' in s else s
    body=re.sub(r'<helmet>.*?</helmet>','',body,flags=re.S)
    body=re.sub(r'<svg.*?</svg>','',body,flags=re.S)
    links=re.findall(r'href="([A-Za-z]+)\.dc\.html"',body)
    handlers=re.findall(r'on[A-Z]\w*="\{\{\s*(\w+)\s*\}\}"',body)
    conds=re.findall(r'<sc-if value="\{\{\s*(\w+)',body)
    inputs=re.findall(r'<(input|textarea|select)[^>]*?(?:placeholder|value|type)="([^"]*)"',body)
    t=re.sub(r'<a [^>]*href="([A-Za-z]+)\.dc\.html"[^>]*>',r' [→\1: ',body)
    t=re.sub(r'</a>',' ] ',t)
    t=re.sub(r'<button[^>]*onClick="\{\{\s*(\w+)\s*\}\}"[^>]*>',r' [btn:\1: ',t)
    t=re.sub(r'<button[^>]*>',' [btn: ',t); t=re.sub(r'</button>',' ] ',t)
    t=re.sub(r'<sc-if value="\{\{\s*(\w+)[^>]*>',r' {if \1: ',t); t=re.sub(r'</sc-if>',' } ',t)
    t=re.sub(r'<(div|h\d|label|li|p)[^>]*>',' | ',t)
    t=re.sub(r'<[^>]+>',' ',t); t=html.unescape(t); t=re.sub(r'\s+',' ',t); t=re.sub(r'(\|\s*)+','| ',t)
    m=re.search(r'class Component.*?</script>',s,flags=re.S)
    logic=m.group(0) if m else ''
    has_logic='setState' in logic or 'state' in logic
    print(f"### {name}  links={sorted(set(links))} handlers={handlers}")
    print(t.strip()[:1800])
    if has_logic: print("LOGIC:", re.sub(r'\s+',' ',logic)[:900])
    print()
